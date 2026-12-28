import { NextResponse } from 'next/server';
import { readStoresBatch } from '@/lib/storage';
import { requireAuth } from '@/lib/session';
import { computeArtStockCatalog, normalizeFabricUsage, normalizeLot } from '@/lib/lotUtils';

export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const storeMap = await readStoresBatch([
      { key: 'mfg:vendors', fileName: 'vendors.json', defaultVal: [] },
      { key: 'mfg:fabrics', fileName: 'fabrics.json', defaultVal: [] },
      { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
      { key: 'mfg:articles', fileName: 'articles.json', defaultVal: [] },
      { key: 'mfg:workers', fileName: 'workers.json', defaultVal: [] },
      { key: 'mfg:lots', fileName: 'lots.json', defaultVal: [] },
      { key: 'mfg:vendor_payments', fileName: 'vendor_payments.json', defaultVal: [] },
      { key: 'mfg:worker_payments', fileName: 'worker_payments.json', defaultVal: [] },
      { key: 'mfg:customers', fileName: 'customers.json', defaultVal: [] },
      { key: 'mfg:sales', fileName: 'sales.json', defaultVal: [] },
      { key: 'mfg:customer_payments', fileName: 'customer_payments.json', defaultVal: [] },
      { key: 'mfg:users', fileName: 'users.json', defaultVal: [] },
      { key: 'mfg:warehouse_entries', fileName: 'warehouse_entries.json', defaultVal: [] },
      { key: 'mfg:fabric_gr', fileName: 'fabric_gr.json', defaultVal: [] },
      { key: 'mfg:sales_returns', fileName: 'sales_returns.json', defaultVal: [] },
    ]);

    const vendors: any[] = storeMap['mfg:vendors'] || [];
    const fabrics: any[] = storeMap['mfg:fabrics'] || [];
    const materials: any[] = storeMap['mfg:materials'] || [];
    const legacyArticles: any[] = storeMap['mfg:articles'] || [];
    const workers: any[] = storeMap['mfg:workers'] || [];
    const rawLots: any[] = storeMap['mfg:lots'] || [];
    const vendorPayments: any[] = storeMap['mfg:vendor_payments'] || [];
    const workerPayments: any[] = storeMap['mfg:worker_payments'] || [];
    const customers: any[] = storeMap['mfg:customers'] || [];
    const sales: any[] = storeMap['mfg:sales'] || [];
    const customerPayments: any[] = storeMap['mfg:customer_payments'] || [];
    const users: any[] = storeMap['mfg:users'] || [];
    const warehouseEntries: any[] = storeMap['mfg:warehouse_entries'] || [];
    const fabricGr: any[] = storeMap['mfg:fabric_gr'] || [];
    const salesReturns: any[] = storeMap['mfg:sales_returns'] || [];

    // Non-destructively normalize every lot (supports legacy + new series/ledger rows/returns/barcodes)
    const lots = rawLots.map((l) => normalizeLot(l));

    const fabConsumedMap = new Map<string, number>();
    const matConsumedMap = new Map<string, number>();
    const workerStatsMap = new Map<string, { lots: Set<string>; pcs: number; shortage: number; earned: number }>();

    for (const lot of lots) {
      for (const rawF of lot.fabrics_used || []) {
        const f = normalizeFabricUsage(rawF);
        // Consumed = Issued - Returned (so master returns automatically go back into stock!)
        fabConsumedMap.set(f.fabric_id, (fabConsumedMap.get(f.fabric_id) || 0) + f.consumed_qty);
      }
      for (const m of lot.materials_used || []) {
        matConsumedMap.set(m.material_id, (matConsumedMap.get(m.material_id) || 0) + (Number(m.qty) || 0));
      }
      for (const st of lot.stages || []) {
        if (st.status === 'completed') {
          if (Array.isArray(st.workers) && st.workers.length > 0) {
            for (const wa of st.workers) {
              if (!wa.worker_id) continue;
              const cur = workerStatsMap.get(wa.worker_id) || { lots: new Set(), pcs: 0, shortage: 0, earned: 0 };
              cur.lots.add(String(lot.id)); // unique across L-1 & M-1 series!
              cur.pcs += Number(wa.output_qty) || 0;
              cur.shortage += Number(wa.shortage_qty) || 0;
              cur.earned += Number(wa.wage_amount) || 0;
              workerStatsMap.set(wa.worker_id, cur);
            }
          } else if (st.worker_id) {
            const cur = workerStatsMap.get(st.worker_id) || { lots: new Set(), pcs: 0, shortage: 0, earned: 0 };
            cur.lots.add(String(lot.id));
            cur.pcs += Number(st.output_qty) || 0;
            cur.shortage += Number(st.shortage_qty) || 0;
            cur.earned += Number(st.wage_amount) || 0;
            workerStatsMap.set(st.worker_id, cur);
          }
        }
      }
    }

    const fabGrQtyMap = new Map<string, number>();
    for (const g of fabricGr) {
      fabGrQtyMap.set(g.fabric_id, (fabGrQtyMap.get(g.fabric_id) || 0) + (Number(g.qty) || 0));
    }

    // ALLOW NEGATIVE FABRIC STOCK (no Math.max(0, ...) clamp!)
    const enrichedFabrics = fabrics.map((f) => {
      const consumed = fabConsumedMap.get(f.id) || 0;
      const grQty = fabGrQtyMap.get(f.id) || 0;
      const qty = Number(f.qty) || 0;
      return {
        ...f,
        consumed_qty: Number(consumed.toFixed(2)),
        gr_qty: Number(grQty.toFixed(2)),
        remaining_qty: Number((qty - consumed - grQty).toFixed(2)),
      };
    });

    const enrichedMaterials = materials.map((m) => {
      const consumed = matConsumedMap.get(m.id) || 0;
      const qty = Number(m.qty) || 0;
      return {
        ...m,
        consumed_qty: Number(consumed.toFixed(2)),
        remaining_qty: Number((qty - consumed).toFixed(2)),
      };
    });

    // Art-Number-based Warehouse & Sales Ready Stock Catalog (replaces mandatory Product Master!)
    const stockCatalog = computeArtStockCatalog({
      lots,
      warehouseEntries,
      sales,
      salesReturns,
      legacyArticles,
    });

    const enrichedVendors = vendors.map((v) => {
      const fabBilled = fabrics.filter((f) => f.vendor_id === v.id).reduce((s, f) => s + (Number(f.total_amount) || 0), 0);
      const matBilled = materials.filter((m) => m.vendor_id === v.id).reduce((s, m) => s + (Number(m.total_amount) || 0), 0);
      const fabGrAmt = fabricGr.filter((g) => g.vendor_id === v.id).reduce((s, g) => s + (Number(g.amount) || 0), 0);
      const totalBilled = Math.max(0, fabBilled + matBilled - fabGrAmt);
      const totalPaid = vendorPayments.filter((p) => p.vendor_id === v.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
      return {
        ...v,
        total_billed: totalBilled,
        total_paid: totalPaid,
        balance_due: totalBilled - totalPaid,
      };
    });

    const enrichedWorkers = workers.map((w) => {
      const st = workerStatsMap.get(w.id);
      const totalEarned = st ? Number(st.earned.toFixed(2)) : 0;
      const totalPaid = workerPayments.filter((p) => p.worker_id === w.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
      return {
        ...w,
        lots_count: st ? st.lots.size : 0,
        pcs_completed: st ? st.pcs : 0,
        shortage_pcs: st ? st.shortage : 0,
        total_earned: totalEarned,
        total_paid: totalPaid,
        balance_due: Number((totalEarned - totalPaid).toFixed(2)),
      };
    });

    const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const enrichedSales = sales.map((inv) => {
      const paidOnInv =
        (Number(inv.paid_amount) || 0) +
        customerPayments.filter((cp) => cp.invoice_id === inv.id).reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
      const net = Number(inv.net_amount) || 0;
      const bal = Math.max(0, net - paidOnInv);
      const dueMs = inv.due_date ? new Date(inv.due_date).getTime() : todayMs;
      const daysOverdue = bal > 0 ? Math.max(0, Math.floor((todayMs - dueMs) / 86400000)) : 0;
      return {
        ...inv,
        paid_amount: paidOnInv,
        balance_due: bal,
        status: bal <= 0 ? 'Paid' : paidOnInv > 0 ? 'Partial' : 'Pending',
        days_overdue: daysOverdue,
      };
    });

    const enrichedCustomers = customers.map((c) => {
      const custSales = enrichedSales.filter((s) => s.customer_id === c.id);
      const grossSales = custSales.reduce((s, i) => s + (Number(i.net_amount) || 0), 0);
      const custReturns = salesReturns
        .filter((sr) => sr.customer_id === c.id)
        .reduce((s, sr) => s + (Number(sr.total_amount) || 0), 0);
      const totalSales = Math.max(0, grossSales - custReturns);
      const totalDirectPaid = custSales.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
      const unlinkedReceipts = customerPayments
        .filter((cp) => cp.customer_id === c.id && !cp.invoice_id)
        .reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
      const totalReceived = totalDirectPaid + unlinkedReceipts;
      const balanceDue = Math.max(0, totalSales - totalReceived);
      const overdueInvoices = custSales.filter((s) => s.balance_due > 0 && (s.days_overdue || 0) > 0);
      const overdueAmount = overdueInvoices.reduce((s, i) => s + i.balance_due, 0);
      const maxDaysOverdue = overdueInvoices.reduce((m, i) => Math.max(m, i.days_overdue || 0), 0);
      return {
        ...c,
        total_sales: totalSales,
        total_received: totalReceived,
        balance_due: balanceDue,
        overdue_amount: overdueAmount,
        max_days_overdue: maxDaysOverdue,
      };
    });

    const safeUsers =
      auth.user.role === 'owner'
        ? users.map(({ passwordHash, password, pin, ...u }: any) => ({
            ...u,
            hasPassword: Boolean(passwordHash || password),
            hasPin: Boolean(pin),
          }))
        : [];

    const bySerialDesc = (a: any, b: any) =>
      (Number(b.serial_no) || Number(b.lot_seq) || Number(b.lot_no) || 0) -
      (Number(a.serial_no) || Number(a.lot_seq) || Number(a.lot_no) || 0);
    const byDateThenSeqDesc = (a: any, b: any) => {
      const d = String(b.date || '').localeCompare(String(a.date || ''));
      if (d !== 0) return d;
      return (Number(b.lot_seq ?? b.lot_no) || 0) - (Number(a.lot_seq ?? a.lot_no) || 0);
    };

    return NextResponse.json({
      success: true,
      vendors: [...enrichedVendors].sort(bySerialDesc),
      fabrics: [...enrichedFabrics].sort(bySerialDesc),
      materials: [...enrichedMaterials].sort(bySerialDesc),
      articles: stockCatalog, // Art-Number catalog replaces Product Master everywhere seamlessly
      stockCatalog,
      legacyArticles,
      workers: [...enrichedWorkers].sort(bySerialDesc),
      lots: [...lots].sort(byDateThenSeqDesc),
      vendorPayments: [...vendorPayments].sort(bySerialDesc),
      workerPayments: [...workerPayments].sort(bySerialDesc),
      customers: [...enrichedCustomers].sort(bySerialDesc),
      sales: [...enrichedSales].sort(bySerialDesc),
      customerPayments: [...customerPayments].sort(bySerialDesc),
      users: safeUsers,
      warehouseEntries: [...warehouseEntries].sort(bySerialDesc),
      fabricGr: [...fabricGr].sort(bySerialDesc),
      salesReturns: [...salesReturns].sort(bySerialDesc),
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
