import { NextResponse } from 'next/server';
import { readStore, readStoresBatch, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';
import { computeArtStockCatalog, getStockKeyFromArtNo, normalizeLot, resolveBarcodeScan } from '@/lib/lotUtils';

const CUST_KEY = 'mfg:customers';
const CUST_FILE = 'customers.json';
const SALES_KEY = 'mfg:sales';
const SALES_FILE = 'sales.json';
const CPAY_KEY = 'mfg:customer_payments';
const CPAY_FILE = 'customer_payments.json';
const SRET_KEY = 'mfg:sales_returns';
const SRET_FILE = 'sales_returns.json';

function computeDueDate(dateStr: string, creditDays: number) {
  const d = new Date(dateStr || new Date().toISOString().slice(0, 10));
  d.setDate(d.getDate() + Math.max(0, creditDays));
  return d.toISOString().slice(0, 10);
}

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'add_customer') {
      const customers = await readStore<any[]>(CUST_KEY, CUST_FILE, []);
      const name = String(body.name || '').trim();
      if (!name) return NextResponse.json({ success: false, error: 'Customer name is required' }, { status: 400 });
      if (customers.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
        return NextResponse.json({ success: false, error: `Customer "${name}" already exists` }, { status: 400 });
      }
      const nextNo = customers.reduce((m, c) => Math.max(m, Number(c.serial_no) || 0), 0) + 1;
      const customer = {
        id: `CUST-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        name,
        phone: String(body.phone || '').trim(),
        city: String(body.city || '').trim(),
        gstin: String(body.gstin || '').trim().toUpperCase(),
        credit_days: Math.max(0, Number(body.credit_days ?? 15) || 0),
      };
      customers.push(customer);
      await writeStore(CUST_KEY, CUST_FILE, customers);
      await logAudit(req, { action: 'CREATE', entity_type: 'customer', entity_id: customer.id, label: customer.name, details: customer.city });
      return NextResponse.json({ success: true, customer });
    }

    if (action === 'create_invoice') {
      const storeMap = await readStoresBatch([
        { key: CUST_KEY, fileName: CUST_FILE, defaultVal: [] },
        { key: SALES_KEY, fileName: SALES_FILE, defaultVal: [] },
        { key: 'mfg:articles', fileName: 'articles.json', defaultVal: [] },
        { key: 'mfg:lots', fileName: 'lots.json', defaultVal: [] },
        { key: 'mfg:warehouse_entries', fileName: 'warehouse_entries.json', defaultVal: [] },
        { key: SRET_KEY, fileName: SRET_FILE, defaultVal: [] },
      ]);
      const customers: any[] = storeMap[CUST_KEY] || [];
      const sales: any[] = storeMap[SALES_KEY] || [];
      const legacyArticles: any[] = storeMap['mfg:articles'] || [];
      const lots: any[] = (storeMap['mfg:lots'] || []).map(normalizeLot);
      const warehouseEntries: any[] = storeMap['mfg:warehouse_entries'] || [];
      const salesReturns: any[] = storeMap[SRET_KEY] || [];

      const customer = customers.find((c) => c.id === body.customer_id);
      if (!customer) return NextResponse.json({ success: false, error: 'Please select a Customer' }, { status: 400 });

      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0) return NextResponse.json({ success: false, error: 'Scan or select at least 1 item' }, { status: 400 });

      const stockCatalog = computeArtStockCatalog({
        lots,
        warehouseEntries,
        sales,
        salesReturns,
        legacyArticles,
      });

      // Track running requested qty per Art No. key so multiple size lines from the same Art No. can't oversell stock
      const requestedByArt = new Map<string, number>();
      const items: any[] = [];
      for (const it of rawItems) {
        const lookupKey = String(it.barcode || it.art_no || it.article_id || '').trim();
        const resolved =
          resolveBarcodeScan(lookupKey, lots, stockCatalog, legacyArticles) ||
          (it.article_id
            ? (() => {
                const match = stockCatalog.find((s) => s.id === getStockKeyFromArtNo(it.article_id) || s.id === it.article_id);
                return match
                  ? {
                      stockKey: match.id,
                      art_no: match.art_no,
                      code: match.code,
                      name: match.name,
                      barcode: match.barcode,
                      size: undefined as string | undefined,
                      lot_id: undefined as string | undefined,
                      lot_code: undefined as string | undefined,
                      wholesale_rate: match.wholesale_rate,
                      ready_stock: match.ready_stock,
                    }
                  : null;
              })()
            : null);

        if (!resolved) {
          return NextResponse.json({ success: false, error: `Item not found for "${lookupKey}"` }, { status: 400 });
        }

        const qty = Math.max(1, Number(it.qty) || 0);
        const rate = Math.max(0, Number(it.rate ?? resolved.wholesale_rate) || 0);
        const totalReqForArt = (requestedByArt.get(resolved.stockKey) || 0) + qty;
        if (totalReqForArt > resolved.ready_stock) {
          return NextResponse.json(
            {
              success: false,
              error: `Insufficient Ready Stock for ${resolved.code}: only ${resolved.ready_stock} pcs available`,
            },
            { status: 400 }
          );
        }
        requestedByArt.set(resolved.stockKey, totalReqForArt);

        items.push({
          article_id: resolved.stockKey,
          article_code: resolved.code,
          article_name: resolved.name,
          art_no: resolved.art_no || resolved.code,
          size: String(it.size || resolved.size || '').trim(),
          lot_id: String(it.lot_id || resolved.lot_id || '').trim(),
          lot_code: String(it.lot_code || resolved.lot_code || '').trim(),
          barcode: String(it.barcode || resolved.barcode || '').trim(),
          qty,
          rate,
          amount: Number((qty * rate).toFixed(2)),
        });
      }

      const date = body.date || new Date().toISOString().slice(0, 10);
      const dueDate = computeDueDate(date, Number(body.credit_days ?? customer.credit_days ?? 15) || 0);
      const subtotal = items.reduce((s, i) => s + i.amount, 0);
      const discount = Math.max(0, Number(body.discount) || 0);
      const tax = Math.max(0, Number(body.tax) || 0);
      const netAmount = Math.max(0, subtotal - discount + tax);
      const paidAmount = Math.min(netAmount, Math.max(0, Number(body.paid_amount) || 0));
      const balanceDue = Math.max(0, netAmount - paidAmount);

      const nextNo = sales.reduce((m, s) => Math.max(m, Number(s.serial_no) || 0), 0) + 1;
      const invoice = {
        id: `INV-${String(nextNo).padStart(3, '0')}`,
        invoice_no: `INV-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        date,
        due_date: dueDate,
        customer_id: customer.id,
        customer_name: customer.name,
        items,
        total_qty: items.reduce((s, i) => s + i.qty, 0),
        subtotal,
        discount,
        tax,
        net_amount: netAmount,
        paid_amount: paidAmount,
        balance_due: balanceDue,
        payment_mode: body.payment_mode || (paidAmount >= netAmount ? 'Cash' : 'Credit'),
        status: balanceDue <= 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Pending',
        notes: String(body.notes || '').trim(),
      };

      sales.unshift(invoice);
      await writeStore(SALES_KEY, SALES_FILE, sales);
      await logAudit(req, {
        action: 'SALE',
        entity_type: 'invoice',
        entity_id: invoice.id,
        label: `${invoice.invoice_no} → ${customer.name}`,
        details: `${invoice.total_qty} pcs · Net ₹${netAmount} · Paid ₹${paidAmount} · Due ₹${balanceDue}`,
      });
      return NextResponse.json({ success: true, invoice });
    }

    if (action === 'receive_payment') {
      const [customers, payments] = await Promise.all([
        readStore<any[]>(CUST_KEY, CUST_FILE, []),
        readStore<any[]>(CPAY_KEY, CPAY_FILE, []),
      ]);
      const customer = customers.find((c) => c.id === body.customer_id);
      const amount = Number(body.amount) || 0;
      if (!customer || amount <= 0) {
        return NextResponse.json({ success: false, error: 'Select customer and enter amount > 0' }, { status: 400 });
      }
      const nextNo = payments.reduce((m, p) => Math.max(m, Number(p.serial_no) || 0), 0) + 1;
      const receipt = {
        id: `RCP-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        date: body.date || new Date().toISOString().slice(0, 10),
        customer_id: customer.id,
        customer_name: customer.name,
        invoice_id: body.invoice_id || '',
        amount,
        mode: body.mode || 'Bank / UPI',
        notes: String(body.notes || 'Customer payment received').trim(),
      };
      payments.unshift(receipt);
      await writeStore(CPAY_KEY, CPAY_FILE, payments);
      await logAudit(req, {
        action: 'PAYMENT',
        entity_type: 'customer_payment',
        entity_id: receipt.id,
        label: `${receipt.id} ← ${customer.name}`,
        details: `₹${amount} (${receipt.mode})`,
      });
      return NextResponse.json({ success: true, receipt });
    }

    if (action === 'create_sales_return') {
      const storeMap = await readStoresBatch([
        { key: CUST_KEY, fileName: CUST_FILE, defaultVal: [] },
        { key: SALES_KEY, fileName: SALES_FILE, defaultVal: [] },
        { key: 'mfg:articles', fileName: 'articles.json', defaultVal: [] },
        { key: 'mfg:lots', fileName: 'lots.json', defaultVal: [] },
        { key: 'mfg:warehouse_entries', fileName: 'warehouse_entries.json', defaultVal: [] },
        { key: SRET_KEY, fileName: SRET_FILE, defaultVal: [] },
      ]);
      const customers: any[] = storeMap[CUST_KEY] || [];
      const sales: any[] = storeMap[SALES_KEY] || [];
      const legacyArticles: any[] = storeMap['mfg:articles'] || [];
      const lots: any[] = (storeMap['mfg:lots'] || []).map(normalizeLot);
      const warehouseEntries: any[] = storeMap['mfg:warehouse_entries'] || [];
      const returns: any[] = storeMap[SRET_KEY] || [];

      const customer = customers.find((c) => c.id === body.customer_id);
      if (!customer) return NextResponse.json({ success: false, error: 'Select a customer' }, { status: 400 });

      const stockCatalog = computeArtStockCatalog({
        lots,
        warehouseEntries,
        sales,
        salesReturns: returns,
        legacyArticles,
      });

      const rawItems = Array.isArray(body.items) ? body.items : [];
      const items = rawItems
        .map((it: any) => {
          const match = stockCatalog.find(
            (s) => s.id === it.article_id || s.id === getStockKeyFromArtNo(it.art_no || it.article_id)
          );
          const legacy = legacyArticles.find((a) => a.id === it.article_id);
          const artNo = String(match?.art_no || match?.code || legacy?.code || it.art_no || it.article_id || '').trim();
          const name = String(match?.name || legacy?.name || artNo).trim();
          const qty = Number(it.qty) || 0;
          const rate = Number(it.rate ?? match?.wholesale_rate ?? legacy?.wholesale_rate) || 0;
          if (!artNo || qty <= 0) return null;
          return {
            article_id: getStockKeyFromArtNo(artNo),
            article_code: artNo,
            art_no: artNo,
            article_name: name,
            qty,
            rate,
            amount: Number((qty * rate).toFixed(2)),
          };
        })
        .filter(Boolean);

      if (items.length === 0) {
        return NextResponse.json({ success: false, error: 'Enter at least 1 returned item with qty > 0' }, { status: 400 });
      }

      const invoice = body.invoice_id ? sales.find((s) => s.id === body.invoice_id) : null;
      const nextNo = returns.reduce((m, r) => Math.max(m, Number(r.serial_no) || 0), 0) + 1;
      const totalQty = items.reduce((s: number, i: any) => s + i.qty, 0);
      const totalAmount = items.reduce((s: number, i: any) => s + i.amount, 0);

      const ret = {
        id: `SR-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        date: body.date || new Date().toISOString().slice(0, 10),
        customer_id: customer.id,
        customer_name: customer.name,
        invoice_id: invoice?.id || '',
        invoice_no: invoice?.invoice_no || '',
        items,
        total_qty: totalQty,
        total_amount: totalAmount,
        notes: String(body.notes || 'Sales return / credit note').trim(),
      };
      returns.unshift(ret);
      await writeStore(SRET_KEY, SRET_FILE, returns);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'sales_return',
        entity_id: ret.id,
        label: `${ret.id} ← ${customer.name} (+${totalQty} pcs)`,
        details: `Credit ₹${totalAmount}${ret.invoice_no ? ` against ${ret.invoice_no}` : ''}`,
      });
      return NextResponse.json({ success: true, salesReturn: ret });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    if (body.type === 'customer') {
      const customers = await readStore<any[]>(CUST_KEY, CUST_FILE, []);
      const idx = customers.findIndex((c) => c.id === body.id);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });
      customers[idx] = {
        ...customers[idx],
        name: body.name !== undefined ? String(body.name).trim() : customers[idx].name,
        phone: body.phone !== undefined ? String(body.phone).trim() : customers[idx].phone,
        city: body.city !== undefined ? String(body.city).trim() : customers[idx].city,
        gstin: body.gstin !== undefined ? String(body.gstin).trim() : customers[idx].gstin,
        credit_days: body.credit_days !== undefined ? Math.max(0, Number(body.credit_days) || 0) : customers[idx].credit_days,
      };
      await writeStore(CUST_KEY, CUST_FILE, customers);
      await logAudit(req, { action: 'EDIT', entity_type: 'customer', entity_id: customers[idx].id, label: `Edited ${customers[idx].name}`, details: `${customers[idx].city || ''} · ${customers[idx].phone || ''}` });
      return NextResponse.json({ success: true, customer: customers[idx] });
    }

    if (body.type === 'invoice') {
      const storeMap = await readStoresBatch([
        { key: SALES_KEY, fileName: SALES_FILE, defaultVal: [] },
        { key: CUST_KEY, fileName: CUST_FILE, defaultVal: [] },
        { key: 'mfg:articles', fileName: 'articles.json', defaultVal: [] },
        { key: 'mfg:lots', fileName: 'lots.json', defaultVal: [] },
        { key: 'mfg:warehouse_entries', fileName: 'warehouse_entries.json', defaultVal: [] },
        { key: SRET_KEY, fileName: SRET_FILE, defaultVal: [] },
      ]);
      const sales: any[] = storeMap[SALES_KEY] || [];
      const customers: any[] = storeMap[CUST_KEY] || [];
      const legacyArticles: any[] = storeMap['mfg:articles'] || [];
      const lots: any[] = (storeMap['mfg:lots'] || []).map(normalizeLot);
      const warehouseEntries: any[] = storeMap['mfg:warehouse_entries'] || [];
      const salesReturns: any[] = storeMap[SRET_KEY] || [];

      const idx = sales.findIndex((s) => s.id === body.id);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Invoice not found' }, { status: 404 });

      const stockCatalog = computeArtStockCatalog({
        lots,
        warehouseEntries,
        sales,
        salesReturns,
        legacyArticles,
      });

      const existing = sales[idx];
      let nextCustomerId = existing.customer_id;
      let nextCustomerName = existing.customer_name;
      if (body.customer_id) {
        const cust = customers.find((c) => c.id === body.customer_id);
        if (cust) {
          nextCustomerId = cust.id;
          nextCustomerName = cust.name;
        }
      }

      let nextItems = existing.items || [];
      if (Array.isArray(body.items)) {
        const rebuilt: any[] = [];
        for (const reqItem of body.items) {
          const match = stockCatalog.find(
            (s) => s.id === reqItem.article_id || s.id === getStockKeyFromArtNo(reqItem.art_no || reqItem.article_id)
          );
          const legacy = legacyArticles.find((a) => a.id === reqItem.article_id);
          const q = Math.max(0, Number(reqItem.qty) || 0);
          if ((!match && !legacy) || q <= 0) continue;
          const artNo = String(match?.art_no || match?.code || legacy?.code || '').trim();
          const name = String(match?.name || legacy?.name || artNo).trim();
          const rate = Number(reqItem.rate ?? match?.wholesale_rate ?? legacy?.wholesale_rate ?? 0) || 0;
          rebuilt.push({
            article_id: match?.id || legacy?.id || getStockKeyFromArtNo(artNo),
            article_code: artNo,
            art_no: artNo,
            article_name: name,
            size: reqItem.size || '',
            barcode: reqItem.barcode || match?.barcode || legacy?.barcode || artNo,
            qty: q,
            rate,
            amount: Number((q * rate).toFixed(2)),
          });
        }
        if (rebuilt.length === 0) {
          return NextResponse.json({ success: false, error: 'Invoice must have at least 1 product with qty > 0' }, { status: 400 });
        }
        nextItems = rebuilt;
      }

      const subtotal = nextItems.reduce((s: number, i: any) => s + (Number(i.amount) || 0), 0);
      const totalQty = nextItems.reduce((s: number, i: any) => s + (Number(i.qty) || 0), 0);
      const discount = body.discount !== undefined ? Math.max(0, Number(body.discount) || 0) : Number(existing.discount) || 0;
      const tax = body.tax !== undefined ? Math.max(0, Number(body.tax) || 0) : Number(existing.tax) || 0;
      const net = Math.max(0, subtotal - discount + tax);
      const paidAmount =
        body.paid_amount !== undefined
          ? Math.min(net, Math.max(0, Number(body.paid_amount) || 0))
          : Math.min(net, Math.max(0, Number(existing.paid_amount) || 0));
      const balanceDue = Math.max(0, net - paidAmount);

      sales[idx] = {
        ...existing,
        customer_id: nextCustomerId,
        customer_name: nextCustomerName,
        date: body.date || existing.date,
        due_date: body.due_date || existing.due_date,
        items: nextItems,
        total_qty: totalQty,
        subtotal,
        discount,
        tax,
        net_amount: net,
        paid_amount: paidAmount,
        balance_due: balanceDue,
        payment_mode: body.payment_mode ?? existing.payment_mode,
        status: balanceDue <= 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Pending',
        notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
      };
      await writeStore(SALES_KEY, SALES_FILE, sales);
      await logAudit(req, { action: 'EDIT', entity_type: 'invoice', entity_id: sales[idx].id, label: `Edited ${sales[idx].invoice_no}`, details: `${nextCustomerName} · Net ₹${net} · Due ${sales[idx].due_date}` });
      return NextResponse.json({ success: true, invoice: sales[idx] });
    }

    return NextResponse.json({ success: false, error: 'Invalid edit type' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, { requireDelete: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type');
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'Missing id' }, { status: 400 });

    const map: Record<string, { key: string; file: string; entity: string; labelFn: (x: any) => string }> = {
      invoice: { key: SALES_KEY, file: SALES_FILE, entity: 'invoice', labelFn: (x) => `${x.invoice_no} · ₹${x.net_amount} (${x.customer_name})` },
      customer: { key: CUST_KEY, file: CUST_FILE, entity: 'customer', labelFn: (x) => `${x.id} · ${x.name}` },
      customer_payment: { key: CPAY_KEY, file: CPAY_FILE, entity: 'customer_payment', labelFn: (x) => `${x.id} · ₹${x.amount} (${x.customer_name})` },
      sales_return: { key: SRET_KEY, file: SRET_FILE, entity: 'sales_return', labelFn: (x) => `${x.id} · ₹${x.total_amount} (${x.customer_name})` },
    };
    const cfg = map[String(type || '')];
    if (!cfg) return NextResponse.json({ success: false, error: 'Invalid delete type' }, { status: 400 });

    const all = await readStore<any[]>(cfg.key, cfg.file, []);
    const target = all.find((x) => x.id === id);
    if (target) {
      await moveToTrash(req, {
        entity_type: cfg.entity,
        entity_id: target.id,
        label: cfg.labelFn(target),
        store_key: cfg.key,
        store_file: cfg.file,
        data: target,
      });
    }
    await writeStore(cfg.key, cfg.file, all.filter((x) => x.id !== id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
