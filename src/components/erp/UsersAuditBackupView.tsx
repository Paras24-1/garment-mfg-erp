'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, RefreshCw, X, ShieldCheck, KeyRound, Edit3, Lock, Unlock, Database } from 'lucide-react';

const ALL_TABS = [
  { id: 'overview', label: 'Command Center' },
  { id: 'purchases', label: 'Fabric & Raw Materials' },
  { id: 'lots', label: 'Production Lots' },
  { id: 'stageboard', label: 'Stage Board' },
  { id: 'warehouse', label: 'Warehouse Stock' },
  { id: 'articles', label: 'Product Master' },
  { id: 'workers', label: 'Stage Worker Accounts' },
  { id: 'sales', label: 'Barcode POS' },
  { id: 'invoices', label: 'Sales Invoices' },
  { id: 'customers', label: 'Customer Accounts' },
  { id: 'daybook', label: 'Day Book' },
  { id: 'analytics', label: 'Analytics' },
];

export default function UsersAuditBackupView({
  users,
  initialSubTab = 'users',
  onRefresh,
  onToast,
}: {
  users: any[];
  initialSubTab?: 'users' | 'audit' | 'trash' | 'backup';
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'users' | 'audit' | 'trash' | 'backup'>(initialSubTab);
  const [logs, setLogs] = useState<any[]>([]);
  const [trash, setTrash] = useState<any[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('ALL');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetting, setResetting] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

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

  // Edit User Modal
  const [editUser, setEditUser] = useState<any | null>(null);
  const [eName, setEName] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [ePass, setEPass] = useState('');
  const [ePin, setEPin] = useState('');
  const [eRole, setERole] = useState<'owner' | 'manager' | 'staff'>('manager');
  const [eTabs, setETabs] = useState<string[]>([]);
  const [eCanEdit, setECanEdit] = useState(true);
  const [eCanDelete, setECanDelete] = useState(false);
  const [eCanPay, setECanPay] = useState(true);

  const openEditUser = (u: any) => {
    setEditUser(u);
    setEName(u.name || '');
    setEEmail(u.email || '');
    setEPass('');
    setEPin('');
    setERole(u.role || 'manager');
    setETabs(Array.isArray(u.allowedSections) && u.allowedSections.length > 0 ? u.allowedSections : ALL_TABS.map((t) => t.id));
    setECanEdit(Boolean(u.canEdit));
    setECanDelete(Boolean(u.canDelete));
    setECanPay(Boolean(u.canPay));
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    const payload: any = {
      id: editUser.id,
      name: eName,
      email: eEmail,
      role: eRole,
      canEdit: eCanEdit,
      canDelete: eCanDelete,
      canPay: eCanPay,
      allowedSections: eRole === 'owner' ? undefined : eTabs,
    };
    if (ePass.trim()) payload.password = ePass.trim();
    if (ePin.trim()) payload.pin = ePin.trim();
    const res = await fetch('/api/erp/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Updated access for ${json.user.name}`);
      setEditUser(null);
      await onRefresh();
    } else {
      onToast(json.error || 'Failed to update user');
    }
  };

  const handleToggleActive = async (u: any) => {
    const res = await fetch('/api/erp/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, active: u.active === false }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`${u.name} ${json.user.active === false ? 'disabled' : 'enabled'}`);
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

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
    loadAudit();
  }, []);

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

  const handlePermanentDelete = async (trashId: string, label: string) => {
    if (!window.confirm(`Permanently delete "${label}"? This cannot be undone.`)) return;
    const res = await fetch('/api/erp/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'permanent_delete', trash_id: trashId }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Permanently deleted ${label}`);
      await loadAudit();
    } else {
      onToast(json.error || 'Delete failed');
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
      {/* Security & Data Protection Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="erp-card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-black text-slate-900">Signed Session Security</div>
            <div className="text-[11px] text-slate-500">HTTP-only HMAC cookies + server-enforced RBAC</div>
          </div>
        </div>
        <div className="erp-card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-black text-slate-900">{users.filter((u) => u.active !== false).length} Active Accounts</div>
            <div className="text-[11px] text-slate-500">PIN + Email/Password with per-section access</div>
          </div>
        </div>
        <div className="erp-card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-black text-slate-900">Cloud Snapshots &amp; Soft Trash</div>
            <div className="text-[11px] text-slate-500">1-click JSON export, snapshot restore &amp; audit trail</div>
          </div>
        </div>
      </div>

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
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-3 text-left">User</th>
                <th className="px-4 py-3 text-left">Role &amp; Status</th>
                <th className="px-4 py-3 text-left">Credentials</th>
                <th className="px-4 py-3 text-left">Permissions &amp; Sections</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isActive = u.active !== false;
                return (
                  <tr key={u.id} className={!isActive ? 'opacity-60 bg-slate-50/70' : ''}>
                    <td className="px-4 py-3 font-bold text-slate-900">{u.name}</td>
                    <td className="px-4 py-3 space-x-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 uppercase text-[10px] font-bold">{u.role}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                        {isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      {u.email || '—'} · PIN: {u.hasPin || u.pin ? '••••' : '—'}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-600">
                      {u.role === 'owner' ? (
                        <span className="font-bold text-emerald-700">Full Owner Access (All Sections)</span>
                      ) : (
                        <div>
                          <span className="font-semibold">
                            {[u.canEdit && 'Edit', u.canDelete && 'Delete', u.canPay && 'Pay'].filter(Boolean).join(' · ') || 'View Only'}
                          </span>
                          <span className="text-slate-400 ml-1.5">
                            ({Array.isArray(u.allowedSections) ? `${u.allowedSections.length} sections` : 'All sections'})
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => openEditUser(u)}
                        title="Edit Access & Credentials"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border bg-white hover:bg-slate-50 text-slate-700 font-bold"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                      {u.role !== 'owner' && (
                        <>
                          <button
                            onClick={() => handleToggleActive(u)}
                            title={isActive ? 'Disable User' : 'Enable User'}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold ${
                              isActive ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            }`}
                          >
                            {isActive ? <><Lock className="w-3 h-3" /> Disable</> : <><Unlock className="w-3 h-3" /> Enable</>}
                          </button>
                          <button
                            onClick={async () => {
                              if (!window.confirm(`Move user ${u.name} to Trash?`)) return;
                              const res = await fetch(`/api/erp/users?id=${encodeURIComponent(u.id)}`, { method: 'DELETE' });
                              const json = await res.json();
                              if (json.success) {
                                onToast(`Moved ${u.name} to Trash`);
                                await onRefresh();
                              } else {
                                onToast(json.error || 'Delete failed');
                              }
                            }}
                            title="Delete User"
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 inline-flex items-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {subTab === 'audit' && (() => {
        const q = auditSearch.trim().toLowerCase();
        const filteredLogs = logs.filter((l) => {
          if (auditFilter !== 'ALL' && l.action !== auditFilter) return false;
          if (!q) return true;
          return `${l.actor_name || ''} ${l.action || ''} ${l.label || ''} ${l.details || ''} ${l.entity_type || ''}`
            .toLowerCase()
            .includes(q);
        });
        const badgeCls = (action: string) => {
          if (action === 'DELETE') return 'bg-rose-100 text-rose-700';
          if (action === 'PERMANENT_DELETE') return 'bg-red-600 text-white';
          if (action === 'RESTORE') return 'bg-emerald-100 text-emerald-700';
          if (action === 'CREATE') return 'bg-blue-100 text-blue-700';
          if (action === 'PAYMENT' || action === 'SALE') return 'bg-amber-100 text-amber-800';
          return 'bg-indigo-50 text-indigo-700';
        };
        return (
          <div className="rounded-2xl border bg-white overflow-hidden">
            <div className="px-4 py-3 border-b bg-slate-50 space-y-2.5">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="text-xs font-bold">User Activity Audit Log ({filteredLogs.length})</span>
                <div className="flex items-center gap-2">
                  <input
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Search user, item, details…"
                    className="px-3 py-1.5 rounded-lg border bg-white text-xs outline-none w-48"
                  />
                  <button onClick={loadAudit} className="text-xs font-semibold text-indigo-600 flex items-center gap-1">
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['ALL', 'DELETE', 'RESTORE', 'PERMANENT_DELETE', 'CREATE', 'EDIT', 'STAGE', 'PAYMENT', 'SALE'].map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => setAuditFilter(act)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition ${
                      auditFilter === act ? 'bg-slate-900 text-white' : 'bg-white border text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {act.replace('_', ' ')}
                  </button>
                ))}
              </div>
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
                  {filteredLogs.slice(0, 200).map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{new Date(l.timestamp).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2 font-bold text-slate-900">{l.actor_name}</td>
                      <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${badgeCls(l.action)}`}>{l.action}</span></td>
                      <td className="px-4 py-2 font-bold">{l.label}</td>
                      <td className="px-4 py-2 text-slate-600">{l.details}</td>
                    </tr>
                  ))}
                  {filteredLogs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">No matching activity logged yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {subTab === 'trash' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="px-4 py-3 border-b bg-slate-50 flex flex-wrap justify-between items-center gap-2">
            <div>
              <span className="text-xs font-bold">Trash Can — Soft Deleted Records ({trash.length})</span>
              <span className="block text-[11px] text-slate-500">Everything deleted across the ERP lands here first so you can restore it anytime.</span>
            </div>
            <button onClick={loadAudit} className="text-xs font-semibold text-indigo-600 flex items-center gap-1">
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-3 text-left">Deleted At</th>
                <th className="px-4 py-3 text-left">Deleted By</th>
                <th className="px-4 py-3 text-left">Type</th>
                <th className="px-4 py-3 text-left">Item</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trash.map((t) => (
                <tr key={t.trash_id}>
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{new Date(t.deleted_at).toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3 font-bold">{t.deleted_by_name}</td>
                  <td className="px-4 py-3 uppercase text-[10px] font-bold">{t.entity_type}</td>
                  <td className="px-4 py-3 font-bold">{t.label}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                    <button onClick={() => handleRestoreTrash(t.trash_id, t.label)} className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                      Restore
                    </button>
                    <button onClick={() => handlePermanentDelete(t.trash_id, t.label)} className="px-3 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold">
                      Delete Forever
                    </button>
                  </td>
                </tr>
              ))}
              {trash.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">Trash is empty.</td></tr>}
            </tbody>
          </table>
          </div>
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
            <div className="overflow-x-auto">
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
            </div>
          )}

          <div className="pt-4 border-t border-rose-200/70">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-black text-rose-900">Reset All Test Data (Make Dashboard Brand New)</div>
                <div className="text-[11px] text-rose-700 mt-0.5">
                  Clears all Vendors, Fabrics, Raw Materials, Articles, Lots, Workers, Sales, Customers, Day Book, Trash &amp; Logs. Keeps your User logins and all features intact.
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  value={resetConfirm}
                  onChange={(e) => setResetConfirm(e.target.value)}
                  placeholder="Type RESET"
                  className="px-3 py-2 rounded-xl border border-rose-300 bg-white text-xs font-mono uppercase w-28 outline-none"
                />
                <button
                  type="button"
                  disabled={resetting || resetConfirm.trim().toUpperCase() !== 'RESET'}
                  onClick={async () => {
                    if (!window.confirm('Clear ALL ERP data and make the dashboard brand new? User accounts will be kept.')) return;
                    setResetting(true);
                    try {
                      const res = await fetch('/api/erp/backup', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'reset_all_data', confirm: 'RESET' }),
                      });
                      const json = await res.json();
                      if (json.success) {
                        setResetConfirm('');
                        onToast('All test data cleared! Dashboard is now brand new.');
                        await Promise.all([loadAudit(), onRefresh()]);
                      } else {
                        onToast(json.error || 'Reset failed');
                      }
                    } finally {
                      setResetting(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap"
                >
                  {resetting ? 'Clearing…' : 'Clear All Data'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editUser && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Edit Access — {editUser.name}</span>
              <button onClick={() => setEditUser(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleUpdateUser} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <input required value={eName} onChange={(e) => setEName(e.target.value)} placeholder="Name *" className="px-3 py-2 rounded-xl border" />
                <input value={ePin} onChange={(e) => setEPin(e.target.value)} placeholder="New PIN (leave blank to keep)" className="px-3 py-2 rounded-xl border font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="email" value={eEmail} onChange={(e) => setEEmail(e.target.value)} placeholder="Email (optional)" className="px-3 py-2 rounded-xl border" />
                <input type="password" value={ePass} onChange={(e) => setEPass(e.target.value)} placeholder="New Password (optional)" className="px-3 py-2 rounded-xl border" />
              </div>
              <select value={eRole} onChange={(e) => setERole(e.target.value as any)} className="w-full px-3 py-2 rounded-xl border bg-white font-bold">
                <option value="manager">Manager</option>
                <option value="staff">Staff</option>
                <option value="owner">Owner</option>
              </select>
              {eRole !== 'owner' && (
                <div className="p-3 rounded-xl bg-slate-50 border space-y-2">
                  <div className="flex gap-4 font-semibold">
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={eCanEdit} onChange={(e) => setECanEdit(e.target.checked)} /> Edit</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={eCanDelete} onChange={(e) => setECanDelete(e.target.checked)} /> Delete</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={eCanPay} onChange={(e) => setECanPay(e.target.checked)} /> Pay</label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {ALL_TABS.map((t) => (
                      <label key={t.id} className="flex items-center gap-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={eTabs.includes(t.id)}
                          onChange={(e) => setETabs((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))}
                        />
                        {t.label}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setEditUser(null)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold">Save Changes</button>
              </div>
            </form>
          </div>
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
