import { NextResponse } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';

const KEY = 'mfg:articles';
const FILE = 'articles.json';

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const articles = await readStore<any[]>(KEY, FILE, []);
    const code = String(body.code || '').trim().toUpperCase();
    const name = String(body.name || '').trim();
    if (!code || !name) {
      return NextResponse.json({ success: false, error: 'Article Code and Name are required' }, { status: 400 });
    }
    if (articles.some((a) => a.code === code)) {
      return NextResponse.json({ success: false, error: `Article Code "${code}" already exists` }, { status: 400 });
    }

    const nextNo = articles.reduce((m, a) => Math.max(m, Number(a.serial_no) || 0), 0) + 1;
    const barcode = String(body.barcode || '').trim() || `890100${String(nextNo).padStart(4, '0')}`;
    if (articles.some((a) => a.barcode === barcode)) {
      return NextResponse.json({ success: false, error: `Barcode "${barcode}" is already in use` }, { status: 400 });
    }

    const article = {
      id: `ART-${String(nextNo).padStart(3, '0')}`,
      serial_no: nextNo,
      code,
      name,
      category: String(body.category || 'Topwear'),
      sizes: String(body.sizes || 'M / L / XL'),
      barcode,
      std_fabric_per_pc: Math.max(0, Number(body.std_fabric_per_pc) || 0),
      mrp: Math.max(0, Number(body.mrp) || 0),
      wholesale_rate: Math.max(0, Number(body.wholesale_rate) || 0),
      image: body.image ? String(body.image) : undefined,
      operations: Array.isArray(body.operations) && body.operations.length > 0 ? body.operations : undefined,
      stage_rates: body.stage_rates || {},
    };
    articles.unshift(article);
    await writeStore(KEY, FILE, articles);
    await logAudit(req, {
      action: 'CREATE',
      entity_type: 'article',
      entity_id: article.id,
      label: `${article.code} — ${article.name}`,
      details: `Barcode ${article.barcode} · Wholesale ₹${article.wholesale_rate}`,
    });
    return NextResponse.json({ success: true, article });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const articles = await readStore<any[]>(KEY, FILE, []);
    const idx = articles.findIndex((a) => a.id === body.id);
    if (idx === -1) return NextResponse.json({ success: false, error: 'Article not found' }, { status: 404 });

    articles[idx] = {
      ...articles[idx],
      name: body.name !== undefined ? String(body.name).trim() : articles[idx].name,
      category: body.category ?? articles[idx].category,
      sizes: body.sizes ?? articles[idx].sizes,
      std_fabric_per_pc: body.std_fabric_per_pc !== undefined ? Number(body.std_fabric_per_pc) || 0 : articles[idx].std_fabric_per_pc,
      mrp: body.mrp !== undefined ? Number(body.mrp) || 0 : articles[idx].mrp,
      wholesale_rate: body.wholesale_rate !== undefined ? Number(body.wholesale_rate) || 0 : articles[idx].wholesale_rate,
      image: body.image !== undefined ? (body.image ? String(body.image) : undefined) : articles[idx].image,
      operations: Array.isArray(body.operations) && body.operations.length > 0 ? body.operations : articles[idx].operations,
      stage_rates: body.stage_rates ?? articles[idx].stage_rates,
    };
    await writeStore(KEY, FILE, articles);
    await logAudit(req, {
      action: 'EDIT',
      entity_type: 'article',
      entity_id: articles[idx].id,
      label: `${articles[idx].code} — ${articles[idx].name}`,
      details: `Updated article rates/details`,
    });
    return NextResponse.json({ success: true, article: articles[idx] });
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
    const all = await readStore<any[]>(KEY, FILE, []);
    const target = all.find((a) => a.id === id);
    if (target) {
      await moveToTrash(req, {
        entity_type: 'article',
        entity_id: target.id,
        label: `Article: ${target.code} — ${target.name} (${target.barcode})`,
        store_key: KEY,
        store_file: FILE,
        data: target,
      });
    }
    await writeStore(KEY, FILE, all.filter((a) => a.id !== id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
