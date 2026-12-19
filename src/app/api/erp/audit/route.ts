import { NextResponse } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
import { AUDIT_KEY, AUDIT_FILE, TRASH_KEY, TRASH_FILE, logAudit } from '@/lib/audit';
import { requireAuth } from '@/lib/session';

export async function GET(req: Request) {
  const auth = requireAuth(req, { ownerOnly: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const [logs, trash] = await Promise.all([
      readStore<any[]>(AUDIT_KEY, AUDIT_FILE, []),
      readStore<any[]>(TRASH_KEY, TRASH_FILE, []),
    ]);
    return NextResponse.json({ success: true, logs, trash });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'undo_last') {
      const auth = requireAuth(req, { requireDelete: true });
      if (auth.errorResponse) return auth.errorResponse;
      const trash = await readStore<any[]>(TRASH_KEY, TRASH_FILE, []);
      if (trash.length === 0) return NextResponse.json({ success: false, error: 'Nothing to undo' }, { status: 404 });
      const item = trash[0];
      const existing = await readStore<any[]>(item.store_key, item.store_file, []);
      const dup = existing.some((x) => (x.id && item.data?.id && x.id === item.data.id) || (item.entity_type === 'lot' && x.lot_no === item.data?.lot_no));
      if (!dup) {
        existing.unshift(item.data);
        await writeStore(item.store_key, item.store_file, existing);
      }
      trash.splice(0, 1);
      await writeStore(TRASH_KEY, TRASH_FILE, trash);
      await logAudit(req, {
        action: 'RESTORE',
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        label: item.label,
        details: 'Undo last delete',
      });
      return NextResponse.json({ success: true, label: item.label });
    }

    const auth = requireAuth(req, { ownerOnly: true });
    if (auth.errorResponse) return auth.errorResponse;

    if (action === 'restore_trash') {
      const trashId = String(body.trash_id || '');
      const trash = await readStore<any[]>(TRASH_KEY, TRASH_FILE, []);
      const idx = trash.findIndex((t) => t.trash_id === trashId);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Trash item not found' }, { status: 404 });

      const item = trash[idx];
      const existing = await readStore<any[]>(item.store_key, item.store_file, []);
      const dup = existing.some((x) => (x.id && item.data?.id && x.id === item.data.id) || (item.entity_type === 'lot' && x.lot_no === item.data?.lot_no));
      if (dup) {
        return NextResponse.json({ success: false, error: `${item.label} already exists in active records` }, { status: 400 });
      }
      existing.unshift(item.data);
      await writeStore(item.store_key, item.store_file, existing);
      trash.splice(idx, 1);
      await writeStore(TRASH_KEY, TRASH_FILE, trash);

      await logAudit(req, {
        action: 'RESTORE',
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        label: item.label,
        details: `Restored from Trash (deleted by ${item.deleted_by_name})`,
      });
      return NextResponse.json({ success: true });
    }

    if (action === 'permanent_delete') {
      const trashId = String(body.trash_id || '');
      const trash = await readStore<any[]>(TRASH_KEY, TRASH_FILE, []);
      const item = trash.find((t) => t.trash_id === trashId);
      if (!item) return NextResponse.json({ success: false, error: 'Trash item not found' }, { status: 404 });
      await writeStore(TRASH_KEY, TRASH_FILE, trash.filter((t) => t.trash_id !== trashId));
      await logAudit(req, {
        action: 'PERMANENT_DELETE',
        entity_type: item.entity_type,
        entity_id: item.entity_id,
        label: item.label,
        details: 'Permanently deleted from Trash',
      });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
