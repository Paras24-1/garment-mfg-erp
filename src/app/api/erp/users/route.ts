import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { readStore, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';

const KEY = 'mfg:users';
const FILE = 'users.json';

function hashPassword(pw: string) {
  return crypto.createHash('sha256').update(`garment-mfg-erp:${pw}`).digest('hex');
}

const DEFAULT_OWNER = [
  { id: 'USR-OWNER', name: 'Owner', role: 'owner', pin: '1984', canEdit: true, canDelete: true, canPay: true, active: true },
];

function sanitize(u: any) {
  const { passwordHash, password, pin, ...rest } = u;
  return { ...rest, email: u.email || '', hasPassword: Boolean(passwordHash || password), hasPin: Boolean(pin) };
}

export async function POST(req: Request) {
  const auth = requireAuth(req, { ownerOnly: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const users = await readStore<any[]>(KEY, FILE, DEFAULT_OWNER);
    const cleanPin = String(body.pin || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanPassword = String(body.password || '').trim();

    if (!cleanPin && (!cleanEmail || !cleanPassword)) {
      return NextResponse.json({ success: false, error: 'Provide either a 4+ digit PIN or Email + Password' }, { status: 400 });
    }
    if (cleanPin && cleanPin.length < 4) return NextResponse.json({ success: false, error: 'PIN must be at least 4 digits' }, { status: 400 });
    if (cleanPin && users.some((u) => u.pin && String(u.pin) === cleanPin)) {
      return NextResponse.json({ success: false, error: 'PIN already used by another user' }, { status: 400 });
    }
    if (cleanEmail && users.some((u) => u.email && String(u.email).toLowerCase() === cleanEmail)) {
      return NextResponse.json({ success: false, error: 'Email already used by another user' }, { status: 400 });
    }

    const role = body.role === 'owner' ? 'owner' : body.role === 'staff' ? 'staff' : 'manager';
    const nextNo = users.reduce((m, u) => Math.max(m, Number(u.serial_no) || 0), 0) + 1;
    const user = {
      id: `USR-${String(nextNo).padStart(3, '0')}`,
      serial_no: nextNo,
      name: String(body.name || 'Staff User').trim(),
      email: cleanEmail || undefined,
      passwordHash: cleanPassword ? hashPassword(cleanPassword) : undefined,
      role,
      pin: cleanPin || undefined,
      canEdit: role === 'owner' ? true : Boolean(body.canEdit),
      canDelete: role === 'owner' ? true : Boolean(body.canDelete),
      canPay: role === 'owner' ? true : Boolean(body.canPay),
      allowedSections: role === 'owner' ? undefined : Array.isArray(body.allowedSections) ? body.allowedSections : undefined,
      active: true,
    };
    users.push(user);
    await writeStore(KEY, FILE, users);
    await logAudit(req, { action: 'CREATE', entity_type: 'user', entity_id: user.id, label: `${user.name} (${role})`, details: cleanEmail || 'PIN user' });
    return NextResponse.json({ success: true, user: sanitize(user) });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = requireAuth(req, { ownerOnly: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const users = await readStore<any[]>(KEY, FILE, DEFAULT_OWNER);
    const idx = users.findIndex((u) => u.id === body.id);
    if (idx === -1) return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });

    const nextRole = body.role ?? users[idx].role;
    const nextActive = body.active !== undefined ? Boolean(body.active) : users[idx].active;
    if (users[idx].role === 'owner' && (!nextActive || nextRole !== 'owner')) {
      const others = users.filter((u) => u.id !== body.id && u.role === 'owner' && u.active !== false);
      if (others.length === 0) return NextResponse.json({ success: false, error: 'Cannot disable or demote the last active Owner' }, { status: 400 });
    }

    const nextPin = body.pin !== undefined ? String(body.pin).trim() || undefined : users[idx].pin;
    if (nextPin && nextPin.length < 4) {
      return NextResponse.json({ success: false, error: 'PIN must be at least 4 digits' }, { status: 400 });
    }
    if (nextPin && users.some((u) => u.id !== body.id && u.pin && String(u.pin) === nextPin)) {
      return NextResponse.json({ success: false, error: 'PIN already used by another user' }, { status: 400 });
    }
    const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase() || undefined : users[idx].email;
    if (nextEmail && users.some((u) => u.id !== body.id && u.email && String(u.email).toLowerCase() === nextEmail)) {
      return NextResponse.json({ success: false, error: 'Email already used by another user' }, { status: 400 });
    }
    const nextPw = body.password && String(body.password).trim() ? hashPassword(String(body.password).trim()) : users[idx].passwordHash;

    users[idx] = {
      ...users[idx],
      name: body.name !== undefined ? String(body.name).trim() : users[idx].name,
      email: nextEmail,
      passwordHash: nextPw,
      role: nextRole,
      pin: nextPin,
      canEdit: nextRole === 'owner' ? true : body.canEdit !== undefined ? Boolean(body.canEdit) : users[idx].canEdit,
      canDelete: nextRole === 'owner' ? true : body.canDelete !== undefined ? Boolean(body.canDelete) : users[idx].canDelete,
      canPay: nextRole === 'owner' ? true : body.canPay !== undefined ? Boolean(body.canPay) : users[idx].canPay,
      allowedSections: nextRole === 'owner' ? undefined : body.allowedSections !== undefined ? body.allowedSections : users[idx].allowedSections,
      active: nextActive,
    };
    await writeStore(KEY, FILE, users);
    await logAudit(req, { action: 'EDIT', entity_type: 'user', entity_id: users[idx].id, label: users[idx].name, details: `Role: ${nextRole} · Active: ${nextActive}` });
    return NextResponse.json({ success: true, user: sanitize(users[idx]) });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, { ownerOnly: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const users = await readStore<any[]>(KEY, FILE, DEFAULT_OWNER);
    const target = users.find((u) => u.id === id);
    if (!target) return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    if (target.role === 'owner') {
      const others = users.filter((u) => u.id !== id && u.role === 'owner' && u.active !== false);
      if (others.length === 0) return NextResponse.json({ success: false, error: 'Cannot delete last active Owner' }, { status: 400 });
    }
    await moveToTrash(req, { entity_type: 'user', entity_id: target.id, label: `User: ${target.name}`, store_key: KEY, store_file: FILE, data: target });
    await writeStore(KEY, FILE, users.filter((u) => u.id !== id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
