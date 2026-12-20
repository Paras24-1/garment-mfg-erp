import { NextResponse } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';

const VENDORS_KEY = 'mfg:vendors';
const VENDORS_FILE = 'vendors.json';
const FABRICS_KEY = 'mfg:fabrics';
const FABRICS_FILE = 'fabrics.json';
const MATERIALS_KEY = 'mfg:materials';
const MATERIALS_FILE = 'materials.json';
const VPAY_KEY = 'mfg:vendor_payments';
const VPAY_FILE = 'vendor_payments.json';
const FGR_KEY = 'mfg:fabric_gr';
const FGR_FILE = 'fabric_gr.json';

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

    if (action === 'add_vendor') {
      const vendors = await readStore<any[]>(VENDORS_KEY, VENDORS_FILE, []);
      const name = String(body.name || '').trim();
      if (!name) return NextResponse.json({ success: false, error: 'Vendor name is required' }, { status: 400 });
      if (vendors.some((v) => v.name.toLowerCase() === name.toLowerCase())) {
        return NextResponse.json({ success: false, error: `Vendor "${name}" already exists` }, { status: 400 });
      }
      const nextNo = vendors.reduce((m, v) => Math.max(m, Number(v.serial_no) || 0), 0) + 1;
      const vendor = {
        id: `VND-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        name,
        type: body.type || 'Both',
        phone: String(body.phone || '').trim(),
        city: String(body.city || '').trim(),
        gstin: String(body.gstin || '').trim().toUpperCase(),
        credit_days: Math.max(0, Number(body.credit_days ?? 30) || 0),
      };
      vendors.push(vendor);
      await writeStore(VENDORS_KEY, VENDORS_FILE, vendors);
      await logAudit(req, { action: 'CREATE', entity_type: 'vendor', entity_id: vendor.id, label: vendor.name, details: `${vendor.type} · ${vendor.city}` });
      return NextResponse.json({ success: true, vendor });
    }

    if (action === 'add_fabric') {
      const fabrics = await readStore<any[]>(FABRICS_KEY, FABRICS_FILE, []);
      const vendors = await readStore<any[]>(VENDORS_KEY, VENDORS_FILE, []);
      const vendor = vendors.find((v) => v.id === body.vendor_id);
      if (!vendor) return NextResponse.json({ success: false, error: 'Please select a Vendor' }, { status: 400 });

      const date = body.date || new Date().toISOString().slice(0, 10);
      const creditDays = Math.max(0, Number(body.credit_days ?? vendor.credit_days ?? 30) || 0);
      const dueDate = computeDueDate(date, creditDays);
      const status = body.status === 'upcoming' ? 'upcoming' : 'in_stock';
      const items = Array.isArray(body.items) ? body.items : [body];

      let nextNo = fabrics.reduce((m, f) => Math.max(m, Number(f.serial_no) || 0), 0);
      const created: any[] = [];
      for (const it of items) {
        const qty = Number(it.qty) || 0;
        const rate = Number(it.rate) || 0;
        const fabricName = String(it.fabric_name || '').trim();
        if (!fabricName || qty <= 0) continue;
        nextNo += 1;
        created.push({
          id: `FAB-${String(nextNo).padStart(3, '0')}`,
          serial_no: nextNo,
          bill_no: String(body.bill_no || '').trim(),
          date,
          due_date: dueDate,
          credit_days: creditDays,
          vendor_id: vendor.id,
          vendor_name: vendor.name,
          fabric_name: fabricName,
          gsm: String(it.gsm || '').trim(),
          color: String(it.color || '').trim(),
          unit: ['mtr', 'kg', 'yards'].includes(it.unit) ? it.unit : 'mtr',
          qty,
          rate,
          total_amount: qty * rate,
          status,
          received_date: status === 'in_stock' ? date : '',
          notes: String(body.notes || '').trim(),
        });
      }
      if (created.length === 0) {
        return NextResponse.json({ success: false, error: 'Enter at least 1 fabric item with qty > 0' }, { status: 400 });
      }
      fabrics.unshift(...created.reverse());
      await writeStore(FABRICS_KEY, FABRICS_FILE, fabrics);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'fabric',
        entity_id: created[0].id,
        label: `${created.length} Fabric Roll(s) · ${vendor.name}`,
        details: created.map((c) => `${c.fabric_name} (${c.qty} ${c.unit} @ ₹${c.rate})`).join(', '),
      });
      return NextResponse.json({ success: true, fabrics: created });
    }

    if (action === 'mark_fabric_received') {
      const fabrics = await readStore<any[]>(FABRICS_KEY, FABRICS_FILE, []);
      const idx = fabrics.findIndex((f) => f.id === body.id);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Fabric not found' }, { status: 404 });
      const qty = Number(body.qty ?? fabrics[idx].qty) || 0;
      const rate = Number(body.rate ?? fabrics[idx].rate) || 0;
      fabrics[idx] = {
        ...fabrics[idx],
        qty,
        rate,
        total_amount: qty * rate,
        status: 'in_stock',
        received_date: body.received_date || new Date().toISOString().slice(0, 10),
        notes: body.notes !== undefined ? String(body.notes).trim() : fabrics[idx].notes,
      };
      await writeStore(FABRICS_KEY, FABRICS_FILE, fabrics);
      await logAudit(req, {
        action: 'EDIT',
        entity_type: 'fabric',
        entity_id: fabrics[idx].id,
        label: `Received ${fabrics[idx].fabric_name}`,
        details: `${qty} ${fabrics[idx].unit} @ ₹${rate}`,
      });
      return NextResponse.json({ success: true, fabric: fabrics[idx] });
    }

    if (action === 'add_material') {
      const materials = await readStore<any[]>(MATERIALS_KEY, MATERIALS_FILE, []);
      const vendors = await readStore<any[]>(VENDORS_KEY, VENDORS_FILE, []);
      const vendor = vendors.find((v) => v.id === body.vendor_id);
      if (!vendor) return NextResponse.json({ success: false, error: 'Please select a Vendor' }, { status: 400 });

      const date = body.date || new Date().toISOString().slice(0, 10);
      const creditDays = Math.max(0, Number(body.credit_days ?? vendor.credit_days ?? 30) || 0);
      const dueDate = computeDueDate(date, creditDays);
      const items = Array.isArray(body.items) ? body.items : [body];

      let nextNo = materials.reduce((m, x) => Math.max(m, Number(x.serial_no) || 0), 0);
      const created: any[] = [];
      for (const it of items) {
        const qty = Number(it.qty) || 0;
        const rate = Number(it.rate) || 0;
        const itemName = String(it.item_name || '').trim();
        if (!itemName || qty <= 0) continue;
        nextNo += 1;
        created.push({
          id: `MAT-${String(nextNo).padStart(3, '0')}`,
          serial_no: nextNo,
          bill_no: String(body.bill_no || '').trim(),
          date,
          due_date: dueDate,
          credit_days: creditDays,
          vendor_id: vendor.id,
          vendor_name: vendor.name,
          category: String(it.category || 'Packing Box'),
          item_name: itemName,
          unit: ['pcs', 'box', 'roll', 'kg', 'pkt'].includes(it.unit) ? it.unit : 'pcs',
          qty,
          rate,
          total_amount: qty * rate,
          notes: String(body.notes || '').trim(),
        });
      }
      if (created.length === 0) {
        return NextResponse.json({ success: false, error: 'Enter at least 1 raw material item with qty > 0' }, { status: 400 });
      }
      materials.unshift(...created.reverse());
      await writeStore(MATERIALS_KEY, MATERIALS_FILE, materials);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'material',
        entity_id: created[0].id,
        label: `${created.length} Raw Material(s) · ${vendor.name}`,
        details: created.map((c) => `${c.category}: ${c.item_name} (${c.qty} ${c.unit} @ ₹${c.rate})`).join(', '),
      });
      return NextResponse.json({ success: true, materials: created });
    }

    if (action === 'pay_vendor') {
      const payments = await readStore<any[]>(VPAY_KEY, VPAY_FILE, []);
      const vendors = await readStore<any[]>(VENDORS_KEY, VENDORS_FILE, []);
      const vendor = vendors.find((v) => v.id === body.vendor_id);
      const amount = Number(body.amount) || 0;
      if (!vendor || amount <= 0) {
        return NextResponse.json({ success: false, error: 'Select vendor and enter amount > 0' }, { status: 400 });
      }
      const nextNo = payments.reduce((m, p) => Math.max(m, Number(p.serial_no) || 0), 0) + 1;
      const payment = {
        id: `VPAY-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        date: body.date || new Date().toISOString().slice(0, 10),
        vendor_id: vendor.id,
        vendor_name: vendor.name,
        amount,
        mode: body.mode || 'Bank Transfer',
        notes: String(body.notes || 'Vendor bill payment').trim(),
      };
      payments.unshift(payment);
      await writeStore(VPAY_KEY, VPAY_FILE, payments);
      await logAudit(req, {
        action: 'PAYMENT',
        entity_type: 'vendor_payment',
        entity_id: payment.id,
        label: `${payment.id} → ${vendor.name}`,
        details: `₹${amount} (${payment.mode})`,
      });
      return NextResponse.json({ success: true, payment });
    }

    if (action === 'add_fabric_gr') {
      const [fabrics, grList] = await Promise.all([
        readStore<any[]>(FABRICS_KEY, FABRICS_FILE, []),
        readStore<any[]>(FGR_KEY, FGR_FILE, []),
      ]);
      const fabric = fabrics.find((f) => f.id === body.fabric_id);
      if (!fabric) return NextResponse.json({ success: false, error: 'Fabric batch not found' }, { status: 404 });
      const qty = Number(body.qty) || 0;
      if (qty <= 0) return NextResponse.json({ success: false, error: 'GR qty must be > 0' }, { status: 400 });

      const rate = Number(body.rate ?? fabric.rate) || 0;
      const nextNo = grList.reduce((m, g) => Math.max(m, Number(g.serial_no) || 0), 0) + 1;
      const gr = {
        id: `FGR-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        date: body.date || new Date().toISOString().slice(0, 10),
        fabric_id: fabric.id,
        fabric_name: fabric.fabric_name,
        vendor_id: fabric.vendor_id,
        vendor_name: fabric.vendor_name,
        unit: fabric.unit || 'mtr',
        qty,
        rate,
        amount: Number((qty * rate).toFixed(2)),
        notes: String(body.notes || 'Fabric goods return').trim(),
      };
      grList.unshift(gr);
      await writeStore(FGR_KEY, FGR_FILE, grList);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'fabric_gr',
        entity_id: gr.id,
        label: `${gr.id} · ${fabric.fabric_name} (-${qty} ${gr.unit})`,
        details: `Returned to ${fabric.vendor_name} · ₹${gr.amount}`,
      });
      return NextResponse.json({ success: true, gr });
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
    const type = body.type;

    if (type === 'vendor') {
      const vendors = await readStore<any[]>(VENDORS_KEY, VENDORS_FILE, []);
      const idx = vendors.findIndex((v) => v.id === body.id);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
      vendors[idx] = {
        ...vendors[idx],
        name: body.name !== undefined ? String(body.name).trim() : vendors[idx].name,
        type: body.vendor_type ?? vendors[idx].type,
        phone: body.phone !== undefined ? String(body.phone).trim() : vendors[idx].phone,
        city: body.city !== undefined ? String(body.city).trim() : vendors[idx].city,
        gstin: body.gstin !== undefined ? String(body.gstin).trim() : vendors[idx].gstin,
        credit_days: body.credit_days !== undefined ? Math.max(0, Number(body.credit_days) || 0) : vendors[idx].credit_days,
      };
      await writeStore(VENDORS_KEY, VENDORS_FILE, vendors);
      await logAudit(req, { action: 'EDIT', entity_type: 'vendor', entity_id: vendors[idx].id, label: `Edited ${vendors[idx].name}`, details: `${vendors[idx].type} · ${vendors[idx].city || ''}` });
      return NextResponse.json({ success: true, vendor: vendors[idx] });
    }

    if (type === 'fabric') {
      const fabrics = await readStore<any[]>(FABRICS_KEY, FABRICS_FILE, []);
      const idx = fabrics.findIndex((f) => f.id === body.id);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Fabric not found' }, { status: 404 });
      const qty = body.qty !== undefined ? Math.max(0, Number(body.qty) || 0) : fabrics[idx].qty;
      const rate = body.rate !== undefined ? Math.max(0, Number(body.rate) || 0) : fabrics[idx].rate;
      fabrics[idx] = {
        ...fabrics[idx],
        bill_no: body.bill_no !== undefined ? String(body.bill_no).trim() : fabrics[idx].bill_no,
        date: body.date || fabrics[idx].date,
        fabric_name: body.fabric_name !== undefined ? String(body.fabric_name).trim() : fabrics[idx].fabric_name,
        gsm: body.gsm !== undefined ? String(body.gsm).trim() : fabrics[idx].gsm,
        color: body.color !== undefined ? String(body.color).trim() : fabrics[idx].color,
        unit: body.unit ?? fabrics[idx].unit,
        qty,
        rate,
        total_amount: Number((qty * rate).toFixed(2)),
        notes: body.notes !== undefined ? String(body.notes).trim() : fabrics[idx].notes,
      };
      await writeStore(FABRICS_KEY, FABRICS_FILE, fabrics);
      await logAudit(req, { action: 'EDIT', entity_type: 'fabric', entity_id: fabrics[idx].id, label: `Edited ${fabrics[idx].fabric_name}`, details: `${qty} ${fabrics[idx].unit} @ ₹${rate}` });
      return NextResponse.json({ success: true, fabric: fabrics[idx] });
    }

    if (type === 'material') {
      const materials = await readStore<any[]>(MATERIALS_KEY, MATERIALS_FILE, []);
      const idx = materials.findIndex((m) => m.id === body.id);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Material not found' }, { status: 404 });
      const qty = body.qty !== undefined ? Math.max(0, Number(body.qty) || 0) : materials[idx].qty;
      const rate = body.rate !== undefined ? Math.max(0, Number(body.rate) || 0) : materials[idx].rate;
      materials[idx] = {
        ...materials[idx],
        bill_no: body.bill_no !== undefined ? String(body.bill_no).trim() : materials[idx].bill_no,
        date: body.date || materials[idx].date,
        category: body.category ?? materials[idx].category,
        item_name: body.item_name !== undefined ? String(body.item_name).trim() : materials[idx].item_name,
        unit: body.unit ?? materials[idx].unit,
        qty,
        rate,
        total_amount: Number((qty * rate).toFixed(2)),
        notes: body.notes !== undefined ? String(body.notes).trim() : materials[idx].notes,
      };
      await writeStore(MATERIALS_KEY, MATERIALS_FILE, materials);
      await logAudit(req, { action: 'EDIT', entity_type: 'material', entity_id: materials[idx].id, label: `Edited ${materials[idx].item_name}`, details: `${qty} ${materials[idx].unit} @ ₹${rate}` });
      return NextResponse.json({ success: true, material: materials[idx] });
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
      fabric: { key: FABRICS_KEY, file: FABRICS_FILE, entity: 'fabric', labelFn: (x) => `${x.id} · ${x.fabric_name}` },
      material: { key: MATERIALS_KEY, file: MATERIALS_FILE, entity: 'material', labelFn: (x) => `${x.id} · ${x.item_name}` },
      vendor: { key: VENDORS_KEY, file: VENDORS_FILE, entity: 'vendor', labelFn: (x) => `${x.id} · ${x.name}` },
      vendor_payment: { key: VPAY_KEY, file: VPAY_FILE, entity: 'vendor_payment', labelFn: (x) => `${x.id} · ₹${x.amount} → ${x.vendor_name}` },
      fabric_gr: { key: FGR_KEY, file: FGR_FILE, entity: 'fabric_gr', labelFn: (x) => `${x.id} · ${x.fabric_name} (${x.qty} ${x.unit})` },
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
