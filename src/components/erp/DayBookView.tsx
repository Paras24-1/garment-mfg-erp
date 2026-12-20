'use client';

import React, { useMemo, useState } from 'react';
import { BookOpen, ArrowDownLeft, ArrowUpRight, Download } from 'lucide-react';
import { downloadCsv } from '@/lib/exportCsv';

interface DayBookRow {
  id: string;
  date: string;
  type: 'Customer Receipt' | 'Sales Payment' | 'Vendor Payment' | 'Worker Payment' | 'Fabric Purchase' | 'Material Purchase' | 'Fabric GR' | 'Sales Return';
  flow: 'inflow' | 'outflow' | 'purchase' | 'return';
  party: string;
  ref: string;
  mode: string;
  amount: number;
  notes?: string;
}

export default function DayBookView({
  fabrics,
  materials,
  vendorPayments,
  workerPayments,
  sales,
  customerPayments,
  fabricGr = [],
  salesReturns = [],
}: {
  fabrics: any[];
  materials: any[];
  vendorPayments: any[];
  workerPayments: any[];
  sales: any[];
  customerPayments: any[];
  fabricGr?: any[];
  salesReturns?: any[];
}) {
  const [dateFilter, setDateFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'inflow' | 'outflow' | 'purchase' | 'return'>('all');
  const [search, setSearch] = useState('');

  const rows = useMemo<DayBookRow[]>(() => {
    const out: DayBookRow[] = [];
    const salesById = new Map(sales.map((s) => [s.id, s]));

    for (const cp of customerPayments) {
      const linkedInv = cp.invoice_id ? salesById.get(cp.invoice_id) : null;
      const invRef = linkedInv ? (linkedInv.invoice_no || linkedInv.id) : '';
      const orderNote = linkedInv
        ? `${cp.id} · Against ${invRef} (Order ₹${(Number(linkedInv.net_amount) || 0).toLocaleString('en-IN')})`
        : '';
      out.push({
        id: `cp-${cp.id}`,
        date: String(cp.date || '').slice(0, 10),
        type: 'Customer Receipt',
        flow: 'inflow',
        party: cp.customer_name || 'Customer',
        ref: invRef || cp.id,
        mode: cp.mode || 'Cash / Bank',
        amount: Number(cp.amount) || 0,
        notes: [orderNote, cp.notes].filter(Boolean).join(' · '),
      });
    }
    for (const inv of sales) {
      const linkedRcpts = customerPayments
        .filter((cp) => cp.invoice_id === inv.id)
        .reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
      const directPaid = Math.max(0, (Number(inv.paid_amount) || 0) - linkedRcpts);
      if (directPaid > 0) {
        const invRef = inv.invoice_no || inv.id;
        out.push({
          id: `inv-pay-${inv.id}`,
          date: String(inv.date || '').slice(0, 10),
          type: 'Sales Payment',
          flow: 'inflow',
          party: inv.customer_name || 'Customer',
          ref: invRef,
          mode: inv.payment_mode || 'Cash / Bank',
          amount: directPaid,
          notes: `Received against ${invRef} (Order ₹${(Number(inv.net_amount) || 0).toLocaleString('en-IN')} · ${inv.total_qty || 0} pcs)`,
        });
      }
    }
    for (const vp of vendorPayments) {
      out.push({
        id: `vp-${vp.id}`,
        date: String(vp.date || '').slice(0, 10),
        type: 'Vendor Payment',
        flow: 'outflow',
        party: vp.vendor_name || 'Vendor',
        ref: vp.id,
        mode: vp.mode || 'Bank',
        amount: Number(vp.amount) || 0,
        notes: vp.notes,
      });
    }
    for (const wp of workerPayments) {
      out.push({
        id: `wp-${wp.id}`,
        date: String(wp.date || '').slice(0, 10),
        type: 'Worker Payment',
        flow: 'outflow',
        party: wp.worker_name || 'Worker',
        ref: wp.id,
        mode: wp.mode || 'Cash',
        amount: Number(wp.amount) || 0,
        notes: wp.notes,
      });
    }
    for (const f of fabrics) {
      out.push({
        id: `fab-${f.id}`,
        date: String(f.date || '').slice(0, 10),
        type: 'Fabric Purchase',
        flow: 'purchase',
        party: f.vendor_name || 'Vendor',
        ref: f.bill_no || f.id,
        mode: `${f.qty} ${f.unit}`,
        amount: Number(f.total_amount) || 0,
        notes: `${f.fabric_name} (${f.color})`,
      });
    }
    for (const m of materials) {
      out.push({
        id: `mat-${m.id}`,
        date: String(m.date || '').slice(0, 10),
        type: 'Material Purchase',
        flow: 'purchase',
        party: m.vendor_name || 'Vendor',
        ref: m.bill_no || m.id,
        mode: `${m.qty} ${m.unit}`,
        amount: Number(m.total_amount) || 0,
        notes: `${m.category}: ${m.item_name}`,
      });
    }
    for (const g of fabricGr) {
      out.push({
        id: `fgr-${g.id}`,
        date: String(g.date || '').slice(0, 10),
        type: 'Fabric GR',
        flow: 'return',
        party: g.vendor_name || 'Vendor',
        ref: g.id,
        mode: `-${g.qty} ${g.unit}`,
        amount: Number(g.amount) || 0,
        notes: `${g.fabric_name}${g.notes ? ` · ${g.notes}` : ''}`,
      });
    }
    for (const sr of salesReturns) {
      out.push({
        id: `sr-${sr.id}`,
        date: String(sr.date || '').slice(0, 10),
        type: 'Sales Return',
        flow: 'return',
        party: sr.customer_name || 'Customer',
        ref: sr.id,
        mode: `+${sr.total_qty} pcs`,
        amount: Number(sr.total_amount) || 0,
        notes: sr.invoice_no ? `Against ${sr.invoice_no}` : sr.notes,
      });
    }

    return out.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [fabrics, materials, vendorPayments, workerPayments, sales, customerPayments, fabricGr, salesReturns]);

  const filtered = rows.filter((r) => {
    if (dateFilter && r.date !== dateFilter) return false;
    if (typeFilter !== 'all' && r.flow !== typeFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        r.party.toLowerCase().includes(q) ||
        r.ref.toLowerCase().includes(q) ||
        r.type.toLowerCase().includes(q) ||
        (r.notes || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalInflow = filtered.filter((r) => r.flow === 'inflow').reduce((s, r) => s + r.amount, 0);
  const totalOutflow = filtered.filter((r) => r.flow === 'outflow').reduce((s, r) => s + r.amount, 0);
  const netCashFlow = totalInflow - totalOutflow;
  const totalPurchases = filtered.filter((r) => r.flow === 'purchase').reduce((s, r) => s + r.amount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900">Factory Day Book</h2>
            <p className="text-[11px] text-slate-500">Chronological register of receipts, payments, sales bills &amp; purchase bills</p>
          </div>
        </div>
        <button
          onClick={() =>
            downloadCsv(
              `day-book-${new Date().toISOString().slice(0, 10)}.csv`,
              ['Date', 'Entry Type', 'Ref', 'Party', 'Mode/Qty', 'Notes', 'Amount'],
              filtered.map((r) => [r.date, r.type, r.ref, r.party, r.mode, r.notes || '', r.amount])
            )
          }
          className="px-3.5 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" /> Export CSV
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Cash/Bank Inflow</div>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1">₹{totalInflow.toLocaleString('en-IN')}</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Cash/Bank Outflow</div>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1">₹{totalOutflow.toLocaleString('en-IN')}</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Net Cash Flow</div>
          <div className={`text-lg sm:text-2xl font-black mt-1 ${netCashFlow >= 0 ? 'text-indigo-600' : 'text-rose-600'}`}>
            {netCashFlow >= 0 ? '+' : '-'}₹{Math.abs(netCashFlow).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Purchases Billed</div>
          <div className="text-lg sm:text-2xl font-black text-amber-600 mt-1">₹{totalPurchases.toLocaleString('en-IN')}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="erp-card p-3.5 flex flex-wrap items-center gap-2.5">
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="px-3 py-1.5 rounded-xl border bg-white text-xs"
        />
        {dateFilter && (
          <button onClick={() => setDateFilter('')} className="px-2.5 py-1.5 rounded-xl border text-xs font-bold text-slate-600">
            All Dates
          </button>
        )}
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as any)}
          className="px-3 py-1.5 rounded-xl border bg-white text-xs font-bold"
        >
          <option value="all">All Entries ({rows.length})</option>
          <option value="inflow">Receipts (Inflow)</option>
          <option value="outflow">Payments (Outflow)</option>
          <option value="purchase">Purchase Bills</option>
          <option value="return">Fabric GR &amp; Sales Returns</option>
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search party, voucher, notes..."
          className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl border bg-white text-xs"
        />
      </div>

      {/* Day Book Table */}
      <div className="erp-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Entry Type</th>
                <th className="px-4 py-2.5 text-left">Ref / Voucher</th>
                <th className="px-4 py-2.5 text-left">Party / Worker</th>
                <th className="px-4 py-2.5 text-left">Mode / Qty</th>
                <th className="px-4 py-2.5 text-left">Notes</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{r.date || '—'}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      r.flow === 'inflow'
                        ? 'bg-emerald-100 text-emerald-700'
                        : r.flow === 'outflow'
                          ? 'bg-rose-100 text-rose-700'
                          : r.flow === 'return'
                            ? 'bg-purple-100 text-purple-700'
                            : 'bg-amber-100 text-amber-800'
                    }`}>
                      {r.flow === 'inflow' && <ArrowDownLeft className="w-3 h-3" />}
                      {r.flow === 'outflow' && <ArrowUpRight className="w-3 h-3" />}
                      {r.type}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono font-bold text-slate-700">{r.ref}</td>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{r.party}</td>
                  <td className="px-4 py-2.5 text-slate-600">{r.mode}</td>
                  <td className="px-4 py-2.5 text-slate-500">{r.notes || '—'}</td>
                  <td className={`px-4 py-2.5 text-right font-black whitespace-nowrap ${
                    r.flow === 'inflow' ? 'text-emerald-700' : 'text-rose-700'
                  }`}>
                    {r.flow === 'inflow' ? '+' : r.flow === 'outflow' ? '-' : ''}₹{r.amount.toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="p-8 text-center text-slate-400">No Day Book entries match your filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
