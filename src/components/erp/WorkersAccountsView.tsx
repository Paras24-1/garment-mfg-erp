'use client';

import React, { useState } from 'react';
import { Plus, Trash2, IndianRupee, X, Edit3, BookOpen, Download, Printer, Users } from 'lucide-react';
import { STAGE_DEFINITIONS, StageKey, Worker } from '@/types/erp';
import BulkActionBar from '@/components/erp/BulkActionBar';
import { downloadCsv } from '@/lib/exportCsv';

export default function WorkersAccountsView({
  workers,
  workerPayments,
  lots = [],
  canDelete,
  canPay,
  onRefresh,
  onToast,
}: {
  workers: Worker[];
  workerPayments: any[];
  lots?: any[];
  canDelete: boolean;
  canPay: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [stageFilter, setStageFilter] = useState<'ALL' | StageKey>('ALL');
  const [showAdd, setShowAdd] = useState(false);
  const [wName, setWName] = useState('');
  const [wStage, setWStage] = useState<StageKey | ''>('');
  const [wPhone, setWPhone] = useState('');
  const [wCity, setWCity] = useState('');
  const [wRate, setWRate] = useState('');

  const [payTarget, setPayTarget] = useState<Worker | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMode, setPayMode] = useState('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editWorkerId, setEditWorkerId] = useState<string | null>(null);
  const [passbookWorker, setPassbookWorker] = useState<Worker | null>(null);

  const handleAddWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/erp/workers', {
      method: editWorkerId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(editWorkerId ? { id: editWorkerId } : { action: 'add_worker' }),
        name: wName,
        stage: wStage,
        phone: wPhone,
        city: wCity,
        default_rate: Number(wRate) || 0,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(editWorkerId ? `Updated ${json.worker.name}` : `Added ${json.worker.name}`);
      setShowAdd(false);
      setEditWorkerId(null);
      setWName(''); setWPhone(''); setWCity(''); setWRate('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

  const handlePayWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const res = await fetch('/api/erp/workers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'pay_worker',
        worker_id: payTarget.id,
        amount: Number(payAmt) || 0,
        mode: payMode,
        notes: payNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Recorded ${json.payment.id} (₹${json.payment.amount}) to ${payTarget.name}`);
      setPayTarget(null);
      setPayAmt(''); setPayNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Payment failed');
    }
  };

  const handleDelete = async (type: 'worker' | 'worker_payment', id: string, label: string) => {
    if (!canDelete) return;
    if (!window.confirm(`Move ${label} to Trash?`)) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/erp/workers?type=${type}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        onToast(`Moved ${label} to Trash`);
        setSelectedIds((p) => p.filter((x) => x !== id));
        await onRefresh();
      } else {
        onToast(json.error || 'Delete failed');
      }
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkDelete = async () => {
    for (const id of selectedIds) {
      await fetch(`/api/erp/workers?type=worker&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    onToast(`Moved ${selectedIds.length} worker(s) to Trash`);
    setSelectedIds([]);
    await onRefresh();
  };

  const filtered = workers.filter((w) => stageFilter === 'ALL' || w.stage === stageFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setStageFilter('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${stageFilter === 'ALL' ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'}`}
          >
            All Stages ({workers.length})
          </button>
          {STAGE_DEFINITIONS.map((s) => (
            <button
              key={s.key}
              onClick={() => setStageFilter(s.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold ${stageFilter === s.key ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'}`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds(selectedIds.length === filtered.length ? [] : filtered.map((w) => w.id))}
              className="px-3 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
            >
              {selectedIds.length === filtered.length ? 'Deselect All' : 'Select All'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              downloadCsv(
                `workers-${new Date().toISOString().slice(0, 10)}.csv`,
                ['ID', 'Name', 'Stage', 'Lots', 'Pcs', 'Earned', 'Paid', 'Balance Due'],
                filtered.map((w) => [w.id, w.name, w.stage, w.lots_count || 0, w.pcs_completed || 0, w.total_earned || 0, w.total_paid || 0, w.balance_due || 0])
              );
              onToast('Exported workers CSV!');
            }}
            className="px-3 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={() => {
              setEditWorkerId(null);
              setWName(''); setWStage(''); setWPhone(''); setWCity(''); setWRate('');
              setShowAdd(true);
            }}
            className="px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}
          >
            <Plus className="w-4 h-4" /> Add Stage Worker
          </button>
        </div>
      </div>

      {/* Jobwork-style 3 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {[
          { label: 'Payable (Earned on Lots)', value: `₹${filtered.reduce((s, w) => s + (w.total_earned || 0), 0).toLocaleString('en-IN')}`, color: '#6366f1', bg: '#eef2ff' },
          { label: 'Total Paid to Workers', value: `₹${filtered.reduce((s, w) => s + (w.total_paid || 0), 0).toLocaleString('en-IN')}`, color: '#10b981', bg: '#f0fdf4' },
          { label: 'Balance Due', value: `₹${filtered.reduce((s, w) => s + Math.max(0, w.balance_due || 0), 0).toLocaleString('en-IN')}`, color: '#f59e0b', bg: '#fffbeb' },
        ].map((s, i) => (
          <div key={i} className="rounded-2xl p-4 border flex items-center gap-4 bg-white">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl font-black shrink-0" style={{ background: s.bg, color: s.color }}>₹</div>
            <div>
              <div className="text-xs text-slate-500 font-medium">{s.label}</div>
              <div className="text-lg font-black text-slate-900">{s.value}</div>
            </div>
          </div>
        ))}
      </div>

      <BulkActionBar
        count={selectedIds.length}
        itemLabel="worker"
        canDelete={canDelete}
        totalCount={filtered.length}
        allSelected={selectedIds.length === filtered.length && filtered.length > 0}
        onSelectAll={() => setSelectedIds(selectedIds.length === filtered.length ? [] : filtered.map((w) => w.id))}
        onClear={() => setSelectedIds([])}
        onExportSelected={() => {
          const picked = filtered.filter((w) => selectedIds.includes(w.id));
          downloadCsv(
            `workers-selected-${new Date().toISOString().slice(0, 10)}.csv`,
            ['ID', 'Name', 'Stage', 'Lots', 'Pcs', 'Earned', 'Paid', 'Balance Due'],
            picked.map((w) => [w.id, w.name, w.stage, w.lots_count || 0, w.pcs_completed || 0, w.total_earned || 0, w.total_paid || 0, w.balance_due || 0])
          );
          onToast('Exported selected workers!');
        }}
        onBulkDelete={handleBulkDelete}
      />

      {filtered.length === 0 ? (
        <div className="rounded-2xl border p-12 bg-white text-center space-y-3">
          <Users className="w-10 h-10 text-indigo-400 mx-auto" />
          <div className="text-sm font-bold text-slate-900">No Stage Workers Added Yet</div>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">Add your production workers (Cutting, Print/Emb, Tailor Stitching, Overlock, Washing, Pressman, Packing) to track lots and passbooks.</p>
          <button
            onClick={() => {
              setEditWorkerId(null);
              setWName(''); setWStage(''); setWPhone(''); setWCity(''); setWRate('');
              setShowAdd(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
            style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}
          >
            <Plus className="w-4 h-4" /> Add Your First Worker
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((w, i) => {
            const stLabel = STAGE_DEFINITIONS.find((s) => s.key === w.stage)?.label || w.stage;
            const due = Number(w.balance_due) || 0;
            const earned = Number(w.total_earned) || 0;
            const paid = Number(w.total_paid) || 0;
            return (
              <div
                key={w.id}
                className={`rounded-2xl border p-4 flex flex-col gap-3 hover:shadow-md transition bg-white ${
                  deletingId === w.id ? 'erp-deleting' : selectedIds.includes(w.id) ? 'ring-2 ring-indigo-500' : ''
                }`}
                style={{
                  borderLeft: `4px solid ${due > 0 ? '#f59e0b' : '#10b981'}`,
                }}
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(w.id)}
                    onChange={() => setSelectedIds((p) => (p.includes(w.id) ? p.filter((x) => x !== w.id) : [...p, w.id]))}
                    className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                  />
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-black text-white shrink-0"
                    style={{ background: `hsl(${(i * 37) % 360},65%,50%)` }}
                  >
                    {w.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm text-slate-900 truncate">{w.name}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {w.id} {w.phone ? `· ${w.phone}` : ''} {w.city ? `· ${w.city}` : ''}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 shrink-0">
                    {stLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                  <span>Lots: <b>{w.lots_count || 0}</b> · Pcs: <b className="text-emerald-600">{w.pcs_completed || 0}</b></span>
                  <span className="text-rose-600 font-semibold">Shortage: {w.shortage_pcs || 0} pcs</span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl py-2 bg-slate-50">
                    <div className="text-xs font-black text-indigo-600">₹{earned.toLocaleString('en-IN')}</div>
                    <div className="text-[10px] text-slate-400">Earned</div>
                  </div>
                  <div className="rounded-xl py-2 bg-slate-50">
                    <div className="text-xs font-black text-emerald-600">₹{paid.toLocaleString('en-IN')}</div>
                    <div className="text-[10px] text-slate-400">Paid</div>
                  </div>
                  <div className="rounded-xl py-2 bg-slate-50">
                    <div className="text-xs font-black" style={{ color: due > 0 ? '#f59e0b' : due < 0 ? '#0284c7' : '#10b981' }}>
                      ₹{Math.abs(due).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-slate-400">{due < 0 ? 'Advance' : 'Due'}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    onClick={() => setPassbookWorker(w)}
                    className="flex-1 py-1.5 text-xs font-semibold rounded-xl border text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-indigo-600" /> Passbook
                  </button>
                  {canPay && (
                    <button
                      onClick={() => { setPayTarget(w); setPayAmt(String(Math.max(0, w.balance_due || 0))); }}
                      className="flex-1 py-1.5 text-xs font-semibold rounded-xl text-white flex items-center justify-center gap-1"
                      style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}
                    >
                      <IndianRupee className="w-3.5 h-3.5" /> Pay
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setEditWorkerId(w.id);
                      setWName(w.name);
                      setWStage(w.stage);
                      setWPhone(w.phone || '');
                      setWCity(w.city || '');
                      setWRate(String(w.default_rate || 0));
                      setShowAdd(true);
                    }}
                    title="Edit Worker"
                    className="p-1.5 rounded-xl border text-indigo-600 hover:bg-indigo-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  {canDelete && (
                    <button
                      onClick={() => handleDelete('worker', w.id, w.name)}
                      title="Delete Worker"
                      className="p-1.5 rounded-xl border text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {workerPayments.length > 0 && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="px-4 py-3 border-b bg-slate-50 text-xs font-bold text-slate-800">Worker Payment Vouchers</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-100">
                {workerPayments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{p.id}</td>
                    <td className="px-4 py-2.5 text-slate-500">{p.date}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-800">{p.worker_name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{p.mode} · {p.notes}</td>
                    <td className="px-4 py-2.5 text-right font-black text-emerald-600">₹{Number(p.amount).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2.5 text-right">
                      {canDelete && (
                        <button onClick={() => handleDelete('worker_payment', p.id, p.id)} className="text-rose-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD WORKER MODAL */}
      {showAdd && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Add Stage Worker / Job-Work Unit</span>
              <button onClick={() => setShowAdd(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleAddWorker} className="p-5 space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Person / Unit Name *</label>
                <input required value={wName} onChange={(e) => setWName(e.target.value)} placeholder="e.g. Ramesh Master" className="w-full px-3 py-2 rounded-xl border" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Operation / Stage *</label>
                <select required value={wStage} onChange={(e) => setWStage(e.target.value as StageKey | '')} className="w-full px-3 py-2 rounded-xl border bg-white font-bold">
                  <option value="">— Select Operation / Stage * —</option>
                  {STAGE_DEFINITIONS.map((s) => (
                    <option key={s.key} value={s.key}>{s.label} ({s.roleLabel})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input value={wPhone} onChange={(e) => setWPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border" />
                <input value={wCity} onChange={(e) => setWCity(e.target.value)} placeholder="City" className="px-3 py-2 rounded-xl border" />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold">Save Worker</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PAY WORKER MODAL */}
      {payTarget && (
        <div className="fixed inset-0 z-[225] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Pay {payTarget.name}</span>
              <button onClick={() => setPayTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handlePayWorker} className="p-5 space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Amount (₹)</label>
                <input type="number" required min={1} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-black text-base" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Payment Mode</label>
                <select value={payMode} onChange={(e) => setPayMode(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
              <input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setPayTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WORKER PASSBOOK MODAL (Supports multiple size/color rows & different rates per size in same lot!) */}
      {passbookWorker && (() => {
        const entries: Array<{ date: string; ref: string; particulars: string; sizeColor?: string; credit: number; debit: number }> = [];
        for (const lot of lots) {
          const lotCode = lot.lot_code || `${String(lot.series || 'L').toUpperCase()}-${lot.lot_seq ?? lot.lot_no}`;
          const prodLabel = lot.art_no ? `Art #${lot.art_no} · ${lot.product_name || lot.article_name}` : (lot.product_name || lot.article_name || lot.article_code || '');
          for (const st of lot.stages || []) {
            if (st.status !== 'completed') continue;
            if (Array.isArray(st.workers) && st.workers.length > 0) {
              // FIX: filter ALL rows for this worker (previous .find() dropped 2nd+ rows in same lot!)
              const hits = st.workers.filter((wa: any) => wa.worker_id === passbookWorker.id);
              for (const hit of hits) {
                const sc = [hit.color, hit.size ? `Size ${hit.size}` : ''].filter(Boolean).join(' · ');
                entries.push({
                  date: String(st.date_out || lot.date || '').slice(0, 10),
                  ref: `LOT ${lotCode}`,
                  particulars: `${prodLabel} · ${st.label}${sc ? ` [${sc}]` : ''} (${hit.output_qty} pcs @ ₹${hit.rate_per_pc})`,
                  sizeColor: sc,
                  credit: Number(hit.wage_amount) || 0,
                  debit: 0,
                });
              }
            } else if (st.worker_id === passbookWorker.id) {
              entries.push({
                date: String(st.date_out || lot.date || '').slice(0, 10),
                ref: `LOT ${lotCode}`,
                particulars: `${prodLabel} · ${st.label} (${st.output_qty} pcs @ ₹${st.rate_per_pc})`,
                credit: Number(st.wage_amount) || 0,
                debit: 0,
              });
            }
          }
        }
        for (const p of workerPayments) {
          if (p.worker_id === passbookWorker.id) {
            entries.push({
              date: String(p.date || '').slice(0, 10),
              ref: p.id,
              particulars: `Payment (${p.mode})${p.notes ? ` · ${p.notes}` : ''}`,
              credit: 0,
              debit: Number(p.amount) || 0,
            });
          }
        }
        entries.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        let running = 0;
        const rowsWithBal = entries.map((e) => {
          running += e.credit - e.debit;
          return { ...e, balance: running };
        });

        return (
          <div className="fixed inset-0 z-[230] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between print:hidden">
                <div>
                  <div className="text-sm font-black flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-400" /> Worker Passbook — {passbookWorker.name}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {passbookWorker.id} · {STAGE_DEFINITIONS.find((s) => s.key === passbookWorker.stage)?.label || passbookWorker.stage}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      downloadCsv(
                        `passbook-${passbookWorker.name}-${new Date().toISOString().slice(0, 10)}.csv`,
                        ['Date', 'Ref', 'Particulars', 'Earned (Credit)', 'Paid (Debit)', 'Balance'],
                        rowsWithBal.map((r) => [r.date, r.ref, r.particulars, r.credit, r.debit, r.balance])
                      );
                      onToast('Passbook CSV exported!');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" /> CSV
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold flex items-center gap-1"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  <button onClick={() => setPassbookWorker(null)} className="p-1 text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 p-4 bg-slate-50 border-b text-xs text-center">
                <div className="p-2.5 rounded-xl bg-white border">
                  <div className="text-[10px] text-slate-500 font-bold uppercase">Total Earned</div>
                  <div className="text-base font-black text-slate-900">₹{(passbookWorker.total_earned || 0).toLocaleString('en-IN')}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border">
                  <div className="text-[10px] text-slate-500 font-bold uppercase">Total Paid</div>
                  <div className="text-base font-black text-emerald-600">₹{(passbookWorker.total_paid || 0).toLocaleString('en-IN')}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border">
                  <div className="text-[10px] text-slate-500 font-bold uppercase">Balance Due</div>
                  <div className="text-base font-black text-rose-600">₹{(passbookWorker.balance_due || 0).toLocaleString('en-IN')}</div>
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] sticky top-0">
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-4 py-2.5 text-left">Ref</th>
                      <th className="px-4 py-2.5 text-left">Particulars</th>
                      <th className="px-4 py-2.5 text-right">Earned (+)</th>
                      <th className="px-4 py-2.5 text-right">Paid (-)</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rowsWithBal.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{r.date || '—'}</td>
                        <td className="px-4 py-2.5 font-mono font-bold text-indigo-700 whitespace-nowrap">{r.ref}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{r.particulars}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-emerald-700">
                          {r.credit > 0 ? `+₹${r.credit.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-rose-600">
                          {r.debit > 0 ? `-₹${r.debit.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-black text-slate-900">
                          ₹{r.balance.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                    {rowsWithBal.length === 0 && (
                      <tr><td colSpan={6} className="p-8 text-center text-slate-400">No lot wages or payments recorded for {passbookWorker.name} yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
