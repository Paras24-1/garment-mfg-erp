import { NextResponse } from 'next/server';
import { readStore, writeStore, deleteStore } from '@/lib/storage';
import { requireAuth } from '@/lib/session';
import { logAudit } from '@/lib/audit';
import { LotImageItem } from '@/types/erp';

const LOTS_KEY = 'mfg:lots';
const LOTS_FILE = 'lots.json';
const MAX_IMAGES_PER_LOT = 12;
const MAX_IMAGE_DATA_CHARS = 380000; // ~280 KB binary max (compressed client-side to ~40-80 KB for Supabase Free Tier)
const ALLOWED_MIME_RE = /^data:image\/(jpeg|jpg|png|webp);base64,/;

function sanitizeIdForKey(raw: string): string {
  return String(raw || '').replace(/[^A-Za-z0-9_-]/g, '');
}

function getImagesStore(lotId: string) {
  const safe = sanitizeIdForKey(lotId);
  return {
    key: `mfg:lot_images:${safe}`,
    file: `lot_images_${safe}.json`,
  };
}

export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { searchParams } = new URL(req.url);
    const lotId = sanitizeIdForKey(searchParams.get('lot_id') || '');
    if (!lotId) {
      return NextResponse.json({ success: false, error: 'Missing lot_id' }, { status: 400 });
    }
    const store = getImagesStore(lotId);
    const images = await readStore<LotImageItem[]>(store.key, store.file, []);
    return NextResponse.json({ success: true, images: Array.isArray(images) ? images : [] });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const lotId = sanitizeIdForKey(body.lot_id || '');
    if (!lotId) {
      return NextResponse.json({ success: false, error: 'Missing lot_id' }, { status: 400 });
    }

    const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
    const lotIdx = lots.findIndex((l) => String(l.id) === lotId);
    if (lotIdx === -1) {
      return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });
    }

    const dataUrl = String(body.data || '');
    if (!ALLOWED_MIME_RE.test(dataUrl)) {
      return NextResponse.json(
        { success: false, error: 'Only compressed JPEG, PNG, or WebP images are allowed' },
        { status: 400 }
      );
    }
    if (dataUrl.length > MAX_IMAGE_DATA_CHARS) {
      return NextResponse.json(
        { success: false, error: 'Image too large after compression (limit ~280 KB per photo to keep Supabase free tier healthy)' },
        { status: 400 }
      );
    }

    const store = getImagesStore(lotId);
    const images = await readStore<LotImageItem[]>(store.key, store.file, []);
    if (images.length >= MAX_IMAGES_PER_LOT) {
      return NextResponse.json(
        { success: false, error: `Maximum ${MAX_IMAGES_PER_LOT} images allowed per lot` },
        { status: 400 }
      );
    }

    const approxKb = Math.round((dataUrl.length * 0.75) / 1024);
    const item: LotImageItem = {
      id: `IMG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      data: dataUrl,
      caption: String(body.caption || '').trim().slice(0, 120),
      uploaded_at: new Date().toISOString(),
      uploaded_by: auth.user.name,
      size_kb: approxKb,
    };

    const nextImages = [...images, item];
    await writeStore(store.key, store.file, nextImages);

    lots[lotIdx] = { ...lots[lotIdx], image_count: nextImages.length };
    await writeStore(LOTS_KEY, LOTS_FILE, lots);

    await logAudit(req, {
      action: 'EDIT',
      entity_type: 'lot_image',
      entity_id: lotId,
      label: `Added sample photo to ${lots[lotIdx].lot_code || lotId}`,
      details: `${approxKb} KB · Total ${nextImages.length}/${MAX_IMAGES_PER_LOT}`,
    });

    return NextResponse.json({ success: true, image: item, image_count: nextImages.length });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { searchParams } = new URL(req.url);
    const lotId = sanitizeIdForKey(searchParams.get('lot_id') || '');
    const imageId = String(searchParams.get('image_id') || '').trim();
    if (!lotId || !imageId) {
      return NextResponse.json({ success: false, error: 'Missing lot_id or image_id' }, { status: 400 });
    }

    const store = getImagesStore(lotId);
    const images = await readStore<LotImageItem[]>(store.key, store.file, []);
    const nextImages = images.filter((img) => img.id !== imageId);

    if (nextImages.length === 0) {
      await deleteStore(store.key, store.file);
    } else {
      await writeStore(store.key, store.file, nextImages);
    }

    const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
    const lotIdx = lots.findIndex((l) => String(l.id) === lotId);
    if (lotIdx !== -1) {
      lots[lotIdx] = { ...lots[lotIdx], image_count: nextImages.length };
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
    }

    return NextResponse.json({ success: true, image_count: nextImages.length });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
