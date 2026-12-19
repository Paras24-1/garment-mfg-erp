import { NextResponse } from 'next/server';
import { readStore, writeStore, listSupabaseBackupKeys } from '@/lib/storage';

const CORE_STORES = [
  { field: 'vendors', key: 'mfg:vendors', file: 'vendors.json', def: [] },
  { field: 'fabrics', key: 'mfg:fabrics', file: 'fabrics.json', def: [] },
  { field: 'materials', key: 'mfg:materials', file: 'materials.json', def: [] },
  { field: 'articles', key: 'mfg:articles', file: 'articles.json', def: [] },
  { field: 'workers', key: 'mfg:workers', file: 'workers.json', def: [] },
  { field: 'lots', key: 'mfg:lots', file: 'lots.json', def: [] },
  { field: 'vendor_payments', key: 'mfg:vendor_payments', file: 'vendor_payments.json', def: [] },
  { field: 'worker_payments', key: 'mfg:worker_payments', file: 'worker_payments.json', def: [] },
  { field: 'customers', key: 'mfg:customers', file: 'customers.json', def: [] },
  { field: 'sales', key: 'mfg:sales', file: 'sales.json', def: [] },
  { field: 'customer_payments', key: 'mfg:customer_payments', file: 'customer_payments.json', def: [] },
  { field: 'users', key: 'mfg:users', file: 'users.json', def: [] },
];

export async function GET() {
  try {
    const rows = await listSupabaseBackupKeys();
    const snapshots = rows.map((r) => ({
      key: r.key,
      updated_at: r.updated_at,
      type: r.key.startsWith('backup:manual:') ? 'Full Manual Backup' : 'Daily Auto Snapshot',
      summary: Array.isArray(r.data) ? `${r.data.length} records` : r.data?.lots ? `${r.data.lots.length} lots` : 'Snapshot',
    }));
    return NextResponse.json({ success: true, snapshots });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (body.action === 'create_backup') {
      const snapshot: Record<string, any> = { exported_at: new Date().toISOString() };
      for (const s of CORE_STORES) {
        snapshot[s.field] = await readStore(s.key, s.file, s.def).catch(() => s.def);
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const backupKey = `backup:manual:${stamp}`;
      await writeStore(backupKey, `backup_${stamp}.json`, snapshot);
      return NextResponse.json({ success: true, backupKey, snapshot });
    }

    if (body.action === 'restore_snapshot') {
      const rows = await listSupabaseBackupKeys();
      const match = rows.find((r) => r.key === body.key);
      if (!match || !match.data) return NextResponse.json({ success: false, error: 'Snapshot not found' }, { status: 404 });
      if (String(body.key).startsWith('backup:manual:')) {
        for (const s of CORE_STORES) {
          if (match.data[s.field] !== undefined) await writeStore(s.key, s.file, match.data[s.field]);
        }
        return NextResponse.json({ success: true });
      }
      const origKey = String(body.key).split(':').slice(2).join(':');
      const def = CORE_STORES.find((s) => s.key === origKey);
      if (!def) return NextResponse.json({ success: false, error: 'Unknown snapshot store' }, { status: 400 });
      await writeStore(def.key, def.file, match.data);
      return NextResponse.json({ success: true });
    }

    if (body.action === 'restore_json') {
      const payload = body.payload;
      if (!payload || typeof payload !== 'object') return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
      for (const s of CORE_STORES) {
        if (payload[s.field] !== undefined) await writeStore(s.key, s.file, payload[s.field]);
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
