import { NextResponse } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';
import { STAGE_DEFINITIONS } from '@/types/erp';

const WORKERS_KEY = 'mfg:workers';
const WORKERS_FILE = 'workers.json';
const WPAY_KEY = 'mfg:worker_payments';
const WPAY_FILE = 'worker_payments.json';

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'add_worker') {
      const workers = await readStore<any[]>(WORKERS_KEY, WORKERS_FILE, []);
      const name = String(body.name || '').trim();
      const stage = String(body.stage || '').trim();
      if (!name) return NextResponse.json({ success: false, error: 'Worker name is required' }, { status: 400 });
      if (!STAGE_DEFINITIONS.some((s) => s.key === stage)) {
        return NextResponse.json({ success: false, error: 'Worker Operation / Stage is compulsory' }, { status: 400 });
      }
      const nextNo = workers.reduce((m, w) => Math.max(m, Number(w.serial_no) || 0), 0) + 1;
      const worker = {
        id: `WRK-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        name,
        stage,
        phone: String(body.phone || '').trim(),
        city: String(body.city || '').trim(),
        default_rate: Math.max(0, Number(body.default_rate) || 0),
      };
      workers.push(worker);
      await writeStore(WORKERS_KEY, WORKERS_FILE, workers);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'worker',
        entity_id: worker.id,
        label: `${worker.name} (${stage})`,
        details: `Default rate ₹${worker.default_rate}/pc`,
      });
      return NextResponse.json({ success: true, worker });
    }

    if (action === 'pay_worker') {
      const payments = await readStore<any[]>(WPAY_KEY, WPAY_FILE, []);
      const workers = await readStore<any[]>(WORKERS_KEY, WORKERS_FILE, []);
      const worker = workers.find((w) => w.id === body.worker_id);
      const amount = Number(body.amount) || 0;
      if (!worker || amount <= 0) {
        return NextResponse.json({ success: false, error: 'Select worker and enter amount > 0' }, { status: 400 });
      }
      const nextNo = payments.reduce((m, p) => Math.max(m, Number(p.serial_no) || 0), 0) + 1;
      const payment = {
        id: `PAY-${String(nextNo).padStart(3, '0')}`,
        serial_no: nextNo,
        date: body.date || new Date().toISOString().slice(0, 10),
        worker_id: worker.id,
        worker_name: worker.name,
        stage: worker.stage,
        amount,
        mode: body.mode || 'Cash',
        notes: String(body.notes || 'Stage labour payment').trim(),
      };
      payments.unshift(payment);
      await writeStore(WPAY_KEY, WPAY_FILE, payments);
      await logAudit(req, {
        action: 'PAYMENT',
        entity_type: 'worker_payment',
        entity_id: payment.id,
        label: `${payment.id} → ${worker.name}`,
        details: `₹${amount} (${payment.mode}) · ${worker.stage}`,
      });
      return NextResponse.json({ success: true, payment });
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
    const workers = await readStore<any[]>(WORKERS_KEY, WORKERS_FILE, []);
    const idx = workers.findIndex((w) => w.id === body.id);
    if (idx === -1) return NextResponse.json({ success: false, error: 'Worker not found' }, { status: 404 });

    if (body.stage !== undefined && !STAGE_DEFINITIONS.some((s) => s.key === body.stage)) {
      return NextResponse.json({ success: false, error: 'Worker Operation / Stage is compulsory' }, { status: 400 });
    }
    workers[idx] = {
      ...workers[idx],
      name: body.name !== undefined ? String(body.name).trim() : workers[idx].name,
      stage: body.stage ?? workers[idx].stage,
      phone: body.phone !== undefined ? String(body.phone).trim() : workers[idx].phone,
      city: body.city !== undefined ? String(body.city).trim() : workers[idx].city,
      default_rate: body.default_rate !== undefined ? Math.max(0, Number(body.default_rate) || 0) : workers[idx].default_rate,
    };
    await writeStore(WORKERS_KEY, WORKERS_FILE, workers);
    await logAudit(req, {
      action: 'EDIT',
      entity_type: 'worker',
      entity_id: workers[idx].id,
      label: `Edited Worker ${workers[idx].name}`,
      details: `${workers[idx].stage} · ₹${workers[idx].default_rate}/pc`,
    });
    return NextResponse.json({ success: true, worker: workers[idx] });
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

    if (type === 'worker_payment') {
      const all = await readStore<any[]>(WPAY_KEY, WPAY_FILE, []);
      const target = all.find((p) => p.id === id);
      if (target) {
        await moveToTrash(req, {
          entity_type: 'worker_payment',
          entity_id: target.id,
          label: `Payment ${target.id} · ₹${target.amount} → ${target.worker_name}`,
          store_key: WPAY_KEY,
          store_file: WPAY_FILE,
          data: target,
        });
      }
      await writeStore(WPAY_KEY, WPAY_FILE, all.filter((p) => p.id !== id));
      return NextResponse.json({ success: true });
    }

    const all = await readStore<any[]>(WORKERS_KEY, WORKERS_FILE, []);
    const target = all.find((w) => w.id === id);
    if (target) {
      await moveToTrash(req, {
        entity_type: 'worker',
        entity_id: target.id,
        label: `Worker: ${target.name} (${target.stage})`,
        store_key: WORKERS_KEY,
        store_file: WORKERS_FILE,
        data: target,
      });
    }
    await writeStore(WORKERS_KEY, WORKERS_FILE, all.filter((w) => w.id !== id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
