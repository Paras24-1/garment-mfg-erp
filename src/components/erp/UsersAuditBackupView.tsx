'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, RefreshCw, X } from 'lucide-react';

const ALL_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'purchases', label: 'Purchases (Fabric & Trims)' },
  { id: 'lots', label: 'Production Lots (8 Stages)' },
  { id: 'articles', label: 'Articles & Barcodes' },
  { id: 'workers', label: 'Worker Accounts' },
  { id: 'sales', label: 'Barcode POS' },
  { id: 'invoices', label: 'Sales Invoices' },
  { id: 'customers', label: 'Customer Accounts' },
];

export default function UsersAuditBackupView({
  users,
  onRefresh,
  onToast,
}: {
  users: any[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'users' | 'audit' | 'trash' | 'backup'>('users');
  const [logs, setLogs] = useState<any[]>([]);
  const [trash, setTrash] = useState<any[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // Add User Modal
  const [showAdd, setShowAdd] = useState(false);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uPin, setUPin] = useState('');
  const [uRole, setURole] = useState<'owner' | 'manager' | 'staff'>('manager');
  const [uTabs, setUTabs] = useState<string[]>(ALL_TABS.map((t) => t.id));
  const [uCanEdit, setUCanEdit] = useState(true);
  const [uCanDelete, setUCanDelete] = useState(false);
  const [uCanPay, setUCanPay] = useState(true);

  const loadAudit = async () => {
    setLoadingAudit(true);
    try {
      const res = await fetch('/api/erp/audit');
      const json = await res.json();
      if (json.success) {
        setLogs(json.logs || []);
        setTrash(json.trash || []);
      }
    } finally {
      setLoadingAudit(false);
    }
  };

  const loadBackups = async () => {
    const res = await fetch('/api/erp/backup');
    const json = await res.json();
    if (json.success) setSnapshots(json.snapshots || []);
  };

  useEffect(() => {
    if (subTab === 'audit' || subTab === 'trash') loadAudit();
    if (subTab === 'backup') loadBackups();
  }, [subTab]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/erp/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: uName,
        email: uEmail,
        password: uPass,
        pin: uPin,
        role: uRole,
        canEdit: uCanEdit,
        canDelete: uCanDelete,
        canPay: uCanPay,
        allowedSections: uRole === 'owner' ? undefined : uTabs,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Created user ${json.user.name}`);
      setShowAdd(false);
      setUName(''); setUEmail(''); setUPass(''); setUPin('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

  const handleRestoreTrash = async (trashId: string, label: string) => {
    const res = await fetch('/api/erp/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore_trash', trash_id: trashId }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Restored ${label}`);
      await Promise.all([loadAudit(), onRefresh()]);
    } else {
      onToast(json.error || 'Restore failed');
    }
  };

  const handleBackupNow = async () => {
    const res = await fetch('/api/erp/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create_backup' }),
    });
    const json = await res.json();
    if (json.success && json.snapshot) {
      const blob = new Blob([JSON.stringify(json.snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `factory-erp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Cloud backup saved & JSON downloaded');
      await loadBackups();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {([
            ['users', `Users & Access (${users.length})`],
            ['audit', 'Activity Log'],
            ['trash', `Trash / Restore (${trash.length})`],
            ['backup', 'Cloud Backup'],
          ] as const).map(([k, lbl]) => (
            <button
              key={k}
              onClick={() => setSubTab(k)}
              className={`px-4 py-2 rounded-xl text-xs font-bold ${
                subTab === k ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        {subTab === 'users' && (
          <button onClick={() => setShowAdd(true)} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1">
            <Plus className="w-4 h-4" /> Add User
          </button>
        )}
      </div>

      {subTab === 'users' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-3 text-left">User</th>
                <th className="px-4 py-3 text-left">Role</th>
                <th className="px-4 py-3 text-left">Email / PIN</th>
                <th className="px-4 py-3 text-left">Access</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-bold text-slate-900">{u.name}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold text-indigo-700">{u.role}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{u.email || '—'} · PIN: {u.pin ? '••••' : '—'}</td>
                  <td className="px-4 py-3 text-[11px] text-slate-600">
                    {u.role === 'owner' ? 'Full Access' : `${u.canEdit ? 'Edit ' : ''}${u.canDelete ? 'Delete ' : ''}${u.canPay ? 'Pay' : ''}`}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.role !== 'owner' && (
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Move user ${u.name} to Trash?`)) return;
                          await fetch(`/api/erp/users?id=${encodeURIComponent(u.id)}`, { method: 'DELETE' });
                          await onRefresh();
                        }}
                        className="p-1.5 text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="px-4 py-3 border-b bg-slate-50 flex justify-between items-center">
            <span className="text-xs font-bold">User Activity Audit Log</span>
            <button onClick={loadAudit} className="text-xs font-semibold text-indigo-600 flex items-center gap-1">
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-4 py-2.5 text-left">Time</th>
                  <th className="px-4 py-2.5 text-left">User</th>
                  <th className="px-4 py-2.5 text-left">Action</th>
                  <th className="px-4 py-2.5 text-left">Item</th>
                  <th className="px-4 py-2.5 text-left">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.slice(0, 150).map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{new Date(l.timestamp).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2 font-bold text-slate-900">{l.actor_name}</td>
                    <td className="px-4 py-2"><span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[10px]">{l.action}</span></td>
                    <td className="px-4 py-2 font-bold">{l.label}</td>
                    <td className="px-4 py-2 text-slate-600">{l.details}</td>
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">No activity logged yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'trash' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-3 text-left">Deleted At</th>
                <th className="px-4 py-3 text-left">Deleted By</th>
                <th className="px-4 py-3 text-left">Type</th>
                <th className="px-4 py-3 text-left">Item</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trash.map((t) => (
                <tr key={t.trash_id}>
                  <td className="px-4 py-3 text-slate-500">{new Date(t.deleted_at).toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3 font-bold">{t.deleted_by_name}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold">{t.entity_type}</td>
                  <td className="px-4 py-3 font-bold">{t.label}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => handleRestoreTrash(t.trash_id, t.label)} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">
                      Restore
                    </button>
                  </td>
                </tr>
              ))}
              {trash.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">Trash is empty.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'backup' && (
        <div className="rounded-2xl border bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-black">Cloud Backup &amp; Recovery</div>
              <div className="text-xs text-slate-500">Automatic daily rolling snapshots + manual JSON download &amp; restore</div>
            </div>
            <div className="flex gap-2">
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const r = new FileReader();
                  r.onload = async () => {
                    const payload = JSON.parse(r.result as string);
                    const res = await fetch('/api/erp/backup', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ action: 'restore_json', payload }),
                    });
                    if ((await res.json()).success) {
                      onToast('Restored from JSON file');
                      await onRefresh();
                    }
                  };
                  r.readAsText(file);
                }}
              />
              <button onClick={() => restoreInputRef.current?.click()} className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-xs font-bold">
                Restore JSON
              </button>
              <button onClick={handleBackupNow} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                Backup Now (Cloud + JSON)
              </button>
            </div>
          </div>
          {snapshots.length > 0 && (
            <table className="w-full text-xs border rounded-xl overflow-hidden">
              <tbody>
                {snapshots.slice(0, 20).map((s) => (
                  <tr key={s.key} className="border-b">
                    <td className="px-3 py-2 font-mono font-bold">{s.key.replace('backup:', '')}</td>
                    <td className="px-3 py-2">{s.type}</td>
                    <td className="px-3 py-2 text-slate-500">{s.summary}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={async () => {
                          if (!window.confirm('Restore this snapshot?')) return;
                          await fetch('/api/erp/backup', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'restore_snapshot', key: s.key }),
                          });
                          onToast('Snapshot restored');
                          await onRefresh();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-bold"
                      >
                        Restore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ADD USER MODAL */}
      {showAdd && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Create Staff / Manager Account</span>
              <button onClick={() => setShowAdd(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreateUser} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <input required value={uName} onChange={(e) => setUName(e.target.value)} placeholder="Name *" className="px-3 py-2 rounded-xl border" />
                <input value={uPin} onChange={(e) => setUPin(e.target.value)} placeholder="4-Digit PIN" className="px-3 py-2 rounded-xl border font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} placeholder="Email (optional)" className="px-3 py-2 rounded-xl border" />
                <input type="password" value={uPass} onChange={(e) => setUPass(e.target.value)} placeholder="Password" className="px-3 py-2 rounded-xl border" />
              </div>
              <select value={uRole} onChange={(e) => setURole(e.target.value as any)} className="w-full px-3 py-2 rounded-xl border bg-white font-bold">
                <option value="manager">Manager</option>
                <option value="staff">Staff</option>
                <option value="owner">Owner</option>
              </select>
              {uRole !== 'owner' && (
                <div className="p-3 rounded-xl bg-slate-50 border space-y-2">
                  <div className="flex gap-4 font-semibold">
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={uCanEdit} onChange={(e) => setUCanEdit(e.target.checked)} /> Edit</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={uCanDelete} onChange={(e) => setUCanDelete(e.target.checked)} /> Delete</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={uCanPay} onChange={(e) => setUCanPay(e.target.checked)} /> Pay</label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {ALL_TABS.map((t) => (
                      <label key={t.id} className="flex items-center gap-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={uTabs.includes(t.id)}
                          onChange={(e) => setUTabs((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))}
                        />
                        {t.label}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold">Create User</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
