import crypto from 'crypto';
import { NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'erp_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionUser {
  id: string;
  name: string;
  email?: string;
  role: 'owner' | 'manager' | 'staff';
  canEdit: boolean;
  canDelete: boolean;
  canPay: boolean;
  allowedSections?: string[];
  exp: number;
}

function getSecret(): string {
  const raw =
    process.env.ERP_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'garment-mfg-erp-hmac-secret-2026-v1';
  return crypto.createHash('sha256').update(`erp-session-key:${raw}`).digest('hex');
}

function sign(payloadB64: string): string {
  return crypto.createHmac('sha256', getSecret()).update(payloadB64).digest('base64url');
}

export function createSessionToken(user: Omit<SessionUser, 'exp'>): string {
  const payload: SessionUser = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = sign(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;
  const expected = sign(payloadB64);
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionUser;
    if (!decoded?.id || !decoded?.role || !decoded?.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function getSessionUser(req: Request): SessionUser | null {
  const cookies = parseCookies(req.headers.get('cookie'));
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

export function attachSessionCookie(res: NextResponse, user: Omit<SessionUser, 'exp'>) {
  const token = createSessionToken(user);
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export function requireAuth(
  req: Request,
  opts?: { ownerOnly?: boolean; requireEdit?: boolean; requireDelete?: boolean; requirePay?: boolean }
): { user: SessionUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse } {
  const user = getSessionUser(req);
  if (!user) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Authentication required. Please sign in.' }, { status: 401 }),
    };
  }
  if (opts?.ownerOnly && user.role !== 'owner') {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Owner access required.' }, { status: 403 }),
    };
  }
  if (opts?.requireEdit && user.role !== 'owner' && !user.canEdit) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Create/Edit permission required.' }, { status: 403 }),
    };
  }
  if (opts?.requireDelete && user.role !== 'owner' && !user.canDelete) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Delete permission required.' }, { status: 403 }),
    };
  }
  if (opts?.requirePay && user.role !== 'owner' && !user.canPay) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Payment permission required.' }, { status: 403 }),
    };
  }
  return { user };
}
