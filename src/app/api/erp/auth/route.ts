import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { readStore, writeStore } from '@/lib/storage';
import { attachSessionCookie, clearSessionCookie, getSessionUser } from '@/lib/session';

const KEY = 'mfg:users';
const FILE = 'users.json';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const failedAttempts = new Map<string, { count: number; lockedUntil: number; firstAttemptAt: number }>();

function getClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim() || 'unknown';
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (entry.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (now - entry.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    failedAttempts.delete(ip);
    return { allowed: true };
  }
  return { allowed: true };
}

function recordFailedAttempt(ip: string) {
  const now = Date.now();
  const existing = failedAttempts.get(ip);
  if (!existing || now - existing.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    failedAttempts.set(ip, { count: 1, lockedUntil: 0, firstAttemptAt: now });
    return;
  }
  existing.count += 1;
  if (existing.count >= MAX_FAILED_ATTEMPTS) {
    existing.lockedUntil = now + LOCKOUT_WINDOW_MS;
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPassword(pw: string) {
  return crypto.createHash('sha256').update(`garment-mfg-erp:${pw}`).digest('hex');
}

const DEFAULT_OWNER = [
  {
    id: 'USR-OWNER',
    name: 'Owner',
    role: 'owner',
    pin: '1984',
    canEdit: true,
    canDelete: true,
    canPay: true,
    active: true,
  },
];

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const limit = checkRateLimit(ip);
    if (!limit.allowed) {
      const mins = Math.max(1, Math.ceil((limit.retryAfterSec || 60) / 60));
      return NextResponse.json(
        { success: false, error: `Too many failed attempts. Please try again in ${mins} min.` },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec || 60) } }
      );
    }

    const { pin, email, password } = await req.json();
    const cleanPin = String(pin || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '').trim();

    let users = await readStore<any[]>(KEY, FILE, DEFAULT_OWNER);
    if (!Array.isArray(users) || users.length === 0) {
      users = DEFAULT_OWNER;
      await writeStore(KEY, FILE, DEFAULT_OWNER);
    }

    let matched: any = null;
    if (cleanEmail) {
      if (!cleanPassword) return NextResponse.json({ success: false, error: 'Please enter your password.' }, { status: 400 });
      const candidate = users.find((u) => u.email && String(u.email).toLowerCase() === cleanEmail);
      const pwHash = hashPassword(cleanPassword);
      const ok =
        candidate &&
        ((candidate.passwordHash && safeEqual(String(candidate.passwordHash), pwHash)) ||
          (candidate.password && safeEqual(String(candidate.password), cleanPassword)));
      if (!ok) {
        recordFailedAttempt(ip);
        return NextResponse.json({ success: false, error: 'Invalid email or password.' }, { status: 401 });
      }
      matched = candidate;
    } else if (cleanPin) {
      matched = users.find((u) => u.pin && safeEqual(String(u.pin), cleanPin)) || null;
    }

    if (!matched) {
      recordFailedAttempt(ip);
      return NextResponse.json({ success: false, error: 'Invalid PIN or credentials.' }, { status: 401 });
    }
    if (matched.active === false) {
      return NextResponse.json({ success: false, error: 'Account disabled by Owner.' }, { status: 403 });
    }

    failedAttempts.delete(ip);

    const sessionPayload = {
      id: matched.id,
      name: matched.name,
      email: matched.email || undefined,
      role: matched.role as 'owner' | 'manager' | 'staff',
      canEdit: matched.role === 'owner' ? true : Boolean(matched.canEdit),
      canDelete: matched.role === 'owner' ? true : Boolean(matched.canDelete),
      canPay: matched.role === 'owner' ? true : Boolean(matched.canPay),
      allowedSections: matched.role === 'owner' ? undefined : Array.isArray(matched.allowedSections) ? matched.allowedSections : undefined,
    };

    const res = NextResponse.json({
      success: true,
      user: {
        ...sessionPayload,
        loginTime: new Date().toISOString(),
      },
    });
    attachSessionCookie(res, sessionPayload);
    return res;
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const session = getSessionUser(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Not signed in' }, { status: 401 });
  }
  const users = await readStore<any[]>(KEY, FILE, DEFAULT_OWNER);
  const current = users.find((u) => u.id === session.id);
  if (!current || current.active === false) {
    const res = NextResponse.json({ success: false, error: 'Account disabled or removed' }, { status: 401 });
    clearSessionCookie(res);
    return res;
  }
  const fresh = {
    id: current.id,
    name: current.name,
    email: current.email || undefined,
    role: current.role as 'owner' | 'manager' | 'staff',
    canEdit: current.role === 'owner' ? true : Boolean(current.canEdit),
    canDelete: current.role === 'owner' ? true : Boolean(current.canDelete),
    canPay: current.role === 'owner' ? true : Boolean(current.canPay),
    allowedSections: current.role === 'owner' ? undefined : Array.isArray(current.allowedSections) ? current.allowedSections : undefined,
  };
  const res = NextResponse.json({
    success: true,
    user: { ...fresh, loginTime: new Date().toISOString() },
  });
  attachSessionCookie(res, fresh);
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ success: true });
  clearSessionCookie(res);
  return res;
}
