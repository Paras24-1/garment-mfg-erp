import { NextResponse } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';

const KEY = 'mfg:warehouse_entries';
const FILE = 'warehouse_entries.json';

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const articles = await readStore<any[]>('mfg:articles', 'articles.json', []);
    const article = articles.find((a) => a.id === body.article_id);
    if (!article) {
      return NextResponse.json({ success: false, error: 'Select a valid product from Product Master' }, { status: 400 });
    }
    const qty = Number(body.qty) || 0;
    if (qty <= 0) {
      return NextResponse.json({ success: false, error: 'Quantity must be greater than 0' }, { status: 400 });
    }

    const entries = await readStore<any[]>(KEY, FILE, []);
    const nextNo = entries.reduce((m, e) => Math.max(m, Number(e.serial_no) || 0), 0) + 1;
    const entry = {
      id: `WH-${String(nextNo).padStart(3, '0')}`,
      serial_no: nextNo,
      date: String(body.date || new Date().toISOString().slice(0, 10)),
      article_id: article.id,
      article_code: article.code,
      article_name: article.name,
      barcode: article.barcode,
      qty,
      entry_type: body.entry_type === 'opening' ? 'opening' : body.entry_type === 'adjustment' ? 'adjustment' : 'direct_in',
      notes: String(body.notes || '').trim(),
      created_at: new Date().toISOString(),
    };
    entries.unshift(entry);
    await writeStore(KEY, FILE, entries);

    await logAudit(req, {
      action: 'CREATE',
      entity_type: 'warehouse_stock',
      entity_id: entry.id,
      label: `Direct Stock: ${article.code} (+${qty} pcs)`,
      details: `${entry.entry_type}${entry.notes ? ` · ${entry.notes}` : ''}`,
    });

    return NextResponse.json({ success: true, entry });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const entries = await readStore<any[]>(KEY, FILE, []);
    const idx = entries.findIndex((e) => e.id === body.id);
    if (idx === -1) return NextResponse.json({ success: false, error: 'Entry not found' }, { status: 404 });
    const qty = body.qty !== undefined ? Number(body.qty) || 0 : entries[idx].qty;
    if (qty <= 0) return NextResponse.json({ success: false, error: 'Quantity must be > 0' }, { status: 400 });

    entries[idx] = {
      ...entries[idx],
      qty,
      date: body.date || entries[idx].date,
      entry_type: body.entry_type ?? entries[idx].entry_type,
      notes: body.notes !== undefined ? String(body.notes).trim() : entries[idx].notes,
    };
    await writeStore(KEY, FILE, entries);
    await logAudit(req, {
      action: 'EDIT',
      entity_type: 'warehouse_stock',
      entity_id: entries[idx].id,
      label: `Edited ${entries[idx].id} (${entries[idx].article_code})`,
      details: `Qty: ${qty} pcs · ${entries[idx].entry_type}`,
    });
    return NextResponse.json({ success: true, entry: entries[idx] });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, { requireDelete: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const entries = await readStore<any[]>(KEY, FILE, []);
    const target = entries.find((e) => e.id === id);
    if (!target) return NextResponse.json({ success: false, error: 'Entry not found' }, { status: 404 });

    await moveToTrash(req, {
      entity_type: 'warehouse_stock',
      entity_id: target.id,
      label: `Direct Stock ${target.article_code} (+${target.qty} pcs)`,
      store_key: KEY,
      store_file: FILE,
      data: target,
    });
    await writeStore(KEY, FILE, entries.filter((e) => e.id !== id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
