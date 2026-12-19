import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { readStore, writeStore } from '@/lib/storage';

const KEY = 'mfg:users';
const FILE = 'users.json';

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
      if (!candidate) return NextResponse.json({ success: false, error: 'Invalid email or password.' }, { status: 401 });
      const ok =
        (candidate.passwordHash && candidate.passwordHash === hashPassword(cleanPassword)) ||
        (candidate.password && String(candidate.password) === cleanPassword);
      if (!ok) return NextResponse.json({ success: false, error: 'Invalid email or password.' }, { status: 401 });
      matched = candidate;
    } else {
      matched = cleanPin ? users.find((u) => u.pin && String(u.pin) === cleanPin) : null;
    }

    if (!matched) {
      return NextResponse.json({ success: false, error: 'Invalid PIN or credentials.' }, { status: 401 });
    }
    if (matched.active === false) {
      return NextResponse.json({ success: false, error: 'Account disabled by Owner.' }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      user: {
        id: matched.id,
        name: matched.name,
        email: matched.email || undefined,
        role: matched.role,
        canEdit: matched.role === 'owner' ? true : Boolean(matched.canEdit),
        canDelete: matched.role === 'owner' ? true : Boolean(matched.canDelete),
        canPay: matched.role === 'owner' ? true : Boolean(matched.canPay),
        allowedSections: matched.role === 'owner' ? undefined : Array.isArray(matched.allowedSections) ? matched.allowedSections : undefined,
        loginTime: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
