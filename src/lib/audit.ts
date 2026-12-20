import { after } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
import { getSessionUser } from '@/lib/session';

export const AUDIT_KEY = 'mfg:audit_logs';
export const AUDIT_FILE = 'audit_logs.json';
export const TRASH_KEY = 'mfg:trash';
export const TRASH_FILE = 'trash.json';

export interface AuditActor {
  id: string;
  name: string;
  role: string;
}

export function getActorFromReq(req: Request): AuditActor {
  const session = getSessionUser(req);
  if (session) {
    return {
      id: session.id,
      name: session.name,
      role: session.role,
    };
  }
  try {
    const raw = req.headers.get('x-erp-user');
    if (raw) {
      const parsed = JSON.parse(decodeURIComponent(raw));
      if (parsed && parsed.name) {
        return {
          id: String(parsed.id || 'UNKNOWN'),
          name: String(parsed.name),
          role: String(parsed.role || 'staff'),
        };
      }
    }
  } catch {
    // fallback
  }
  return { id: 'USR-OWNER', name: 'Owner / System', role: 'owner' };
}

export async function logAudit(
  reqOrActor: Request | AuditActor,
  entry: {
    action: 'CREATE' | 'EDIT' | 'STAGE' | 'PAYMENT' | 'SALE' | 'DELETE' | 'RESTORE' | 'PERMANENT_DELETE';
    entity_type: string;
    entity_id: string | number;
    label: string;
    details?: string;
  }
): Promise<void> {
  const actor = 'headers' in reqOrActor ? getActorFromReq(reqOrActor) : reqOrActor;
  const run = async () => {
    try {
      const logs = await readStore<any[]>(AUDIT_KEY, AUDIT_FILE, []);
      logs.unshift({
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        actor_id: actor.id,
        actor_name: actor.name,
        actor_role: actor.role,
        action: entry.action,
        entity_type: entry.entity_type,
        entity_id: String(entry.entity_id),
        label: entry.label,
        details: entry.details || '',
      });
      if (logs.length > 500) logs.length = 500;
      await writeStore(AUDIT_KEY, AUDIT_FILE, logs);
    } catch (err) {
      console.error('logAudit error:', err);
    }
  };
  try {
    after(run);
  } catch {
    await run();
  }
}

export async function moveToTrash(
  reqOrActor: Request | AuditActor,
  item: {
    entity_type: string;
    entity_id: string | number;
    label: string;
    store_key: string;
    store_file: string;
    data: any;
  }
): Promise<void> {
  try {
    const actor = 'headers' in reqOrActor ? getActorFromReq(reqOrActor) : reqOrActor;
    const trash = await readStore<any[]>(TRASH_KEY, TRASH_FILE, []);
    trash.unshift({
      trash_id: `TRSH-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      deleted_at: new Date().toISOString(),
      deleted_by_id: actor.id,
      deleted_by_name: actor.name,
      deleted_by_role: actor.role,
      entity_type: item.entity_type,
      entity_id: String(item.entity_id),
      label: item.label,
      store_key: item.store_key,
      store_file: item.store_file,
      data: item.data,
    });
    if (trash.length > 500) trash.length = 500;
    await writeStore(TRASH_KEY, TRASH_FILE, trash);

    await logAudit(actor, {
      action: 'DELETE',
      entity_type: item.entity_type,
      entity_id: item.entity_id,
      label: item.label,
      details: 'Moved to Trash (Soft Delete)',
    });
  } catch (err) {
    console.error('moveToTrash error:', err);
  }
}
