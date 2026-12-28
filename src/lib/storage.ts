import fs from 'fs';
import path from 'path';

const prodDir = path.join(process.cwd(), 'src/data/erp');
const tmpDir = '/tmp/garment-mfg-erp-data';
const STORE_FETCH_TIMEOUT_MS = 15000;
const dailyBackupSet = new Set<string>();

function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = STORE_FETCH_TIMEOUT_MS) {
  const signal = init.signal ?? (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined);
  return fetch(url, { ...init, signal });
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    return { url: url.replace(/\/$/, ''), key };
  }
  return null;
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token };
  }
  return null;
}

function readLocalFile<T>(fileName: string, defaultVal: T): T {
  const tmpPath = path.join(tmpDir, fileName);
  if (process.env.VERCEL && fs.existsSync(tmpPath)) {
    try {
      return JSON.parse(fs.readFileSync(tmpPath, 'utf-8')) as T;
    } catch {}
  }
  const filePath = path.join(prodDir, fileName);
  if (!fs.existsSync(filePath)) return defaultVal;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return defaultVal;
  }
}

function writeLocalFile<T>(fileName: string, data: T): void {
  const targetDir = process.env.VERCEL ? tmpDir : prodDir;
  const filePath = path.join(targetDir, fileName);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

export async function readStore<T>(key: string, fileName: string, defaultVal: T): Promise<T> {
  // 1. Supabase PostgreSQL (REST API)
  const sb = getSupabaseConfig();
  if (sb) {
    const res = await fetchWithTimeout(
      `${sb.url}/rest/v1/erp_store?key=eq.${encodeURIComponent(key)}&select=data`,
      {
        headers: {
          apikey: sb.key,
          Authorization: `Bearer ${sb.key}`,
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase read failed for ${key} (${res.status}): ${errText}`);
    }
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0 && rows[0].data !== undefined) {
      return rows[0].data as T;
    }

    // Return local seed without blocking on a write round-trip
    return readLocalFile(fileName, defaultVal);
  }

  // 2. Upstash Redis
  const redis = getRedisConfig();
  if (redis) {
    const res = await fetchWithTimeout(`${redis.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${redis.token}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Redis read failed for ${key} (${res.status})`);
    }
    const json = await res.json();
    if (json.result !== null && json.result !== undefined) {
      return typeof json.result === 'string' ? JSON.parse(json.result) : json.result;
    }

    const seed = readLocalFile(fileName, defaultVal);
    await writeStore(key, fileName, seed);
    return seed;
  }

  // 3. Local JSON file fallback
  return readLocalFile(fileName, defaultVal);
}

export async function readStoresBatch(
  specs: Array<{ key: string; fileName: string; defaultVal: any }>
): Promise<Record<string, any>> {
  const result: Record<string, any> = {};
  const sb = getSupabaseConfig();
  if (sb && specs.length > 0) {
    const inList = specs.map((s) => `"${s.key}"`).join(',');
    const res = await fetchWithTimeout(
      `${sb.url}/rest/v1/erp_store?key=in.(${encodeURIComponent(inList)})&select=key,data`,
      {
        headers: {
          apikey: sb.key,
          Authorization: `Bearer ${sb.key}`,
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase batch read failed (${res.status}): ${errText}`);
    }
    const rows = (await res.json()) as Array<{ key: string; data: any }>;
    const map = new Map<string, any>();
    for (const r of rows || []) {
      if (r?.key && r.data !== undefined) map.set(r.key, r.data);
    }
    for (const s of specs) {
      result[s.key] = map.has(s.key) ? map.get(s.key) : readLocalFile(s.fileName, s.defaultVal);
    }
    return result;
  }

  await Promise.all(
    specs.map(async (s) => {
      result[s.key] = await readStore(s.key, s.fileName, s.defaultVal);
    })
  );
  return result;
}

const BACKUP_KEYS = new Set([
  'mfg:vendors',
  'mfg:fabrics',
  'mfg:materials',
  'mfg:articles',
  'mfg:workers',
  'mfg:lots',
  'mfg:worker_payments',
  'mfg:vendor_payments',
  'mfg:customers',
  'mfg:sales',
  'mfg:customer_payments',
  'mfg:users',
]);

function isNonEmptyData(data: any): boolean {
  if (Array.isArray(data)) return data.length > 0;
  if (data && typeof data === 'object') {
    return Object.values(data).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));
  }
  return Boolean(data);
}

export async function writeStore<T>(key: string, fileName: string, data: T): Promise<void> {
  // 1. Supabase PostgreSQL (REST API upsert)
  const sb = getSupabaseConfig();
  if (sb) {
    const res = await fetchWithTimeout(`${sb.url}/rest/v1/erp_store?on_conflict=key`, {
      method: 'POST',
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        key,
        data,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Supabase write failed for ${key}: ${errText}`);
    }

    // Automatic daily rolling backup on Free Tier (throttled to once per day per warm instance)
    if (BACKUP_KEYS.has(key) && isNonEmptyData(data)) {
      const today = new Date().toISOString().slice(0, 10);
      const backupKey = `backup:${today}:${key}`;
      if (!dailyBackupSet.has(backupKey)) {
        dailyBackupSet.add(backupKey);
        fetchWithTimeout(`${sb.url}/rest/v1/erp_store?on_conflict=key`, {
          method: 'POST',
          headers: {
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify({
            key: backupKey,
            data,
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => {
          dailyBackupSet.delete(backupKey);
        });
      }
    }
    return;
  }

  // 2. Upstash Redis
  const redis = getRedisConfig();
  if (redis) {
    await fetch(`${redis.url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redis.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(JSON.stringify(data)),
    });
    return;
  }

  // 3. Local JSON file fallback
  writeLocalFile(fileName, data);
}

export async function deleteStore(key: string, fileName: string): Promise<void> {
  const sb = getSupabaseConfig();
  if (sb) {
    const res = await fetchWithTimeout(`${sb.url}/rest/v1/erp_store?key=eq.${encodeURIComponent(key)}`, {
      method: 'DELETE',
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
      },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase delete failed for ${key}: ${errText}`);
    }
    return;
  }

  const redis = getRedisConfig();
  if (redis) {
    await fetchWithTimeout(`${redis.url}/del/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}` },
    });
    return;
  }

  const targetDir = process.env.VERCEL ? tmpDir : prodDir;
  const filePath = path.join(targetDir, fileName);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

export async function listSupabaseBackupKeys(): Promise<Array<{ key: string; updated_at: string; data: any }>> {
  const sb = getSupabaseConfig();
  if (!sb) return [];
  const res = await fetch(
    `${sb.url}/rest/v1/erp_store?key=like.${encodeURIComponent('backup:%')}&select=key,updated_at,data&order=updated_at.desc`,
    {
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
      },
      cache: 'no-store',
    }
  );
  if (!res.ok) return [];
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}
