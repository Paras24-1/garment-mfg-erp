'use client';

import React from 'react';
import {
  AlertTriangle,
  IndianRupee,
  Layers,
  Package,
  Scissors,
  TrendingUp,
  Users,
  CheckCircle2,
  ArrowRight,
  MessageSquare,
} from 'lucide-react';
import {
  Customer,
  FabricPurchase,
  MaterialPurchase,
  ProductionLot,
  SalesInvoice,
  STAGE_DEFINITIONS,
  Vendor,
  Worker,
} from '@/types/erp';

export default function DashboardOverview({
  lots,
  fabrics,
  materials,
  articles,
  workers,
  vendors,
  customers,
  sales,
  onNavigate,
  onQuickReceivePayment,
}: {
  lots: ProductionLot[];
  fabrics: FabricPurchase[];
  materials: MaterialPurchase[];
  articles: any[];
  workers: Worker[];
  vendors: Vendor[];
  customers: Customer[];
  sales: SalesInvoice[];
  onNavigate: (tab: string) => void;
  onQuickReceivePayment: (cust: Customer) => void;
}) {
  const activeLots = lots.filter((l) => l.status !== 'completed');
  const wipPcs = activeLots.reduce((s, l) => s + (Number(l.issued_qty) || 0), 0);
  const readyStock = articles.reduce((s, a) => s + (Number(a.ready_stock) || 0), 0);
  const totalReceivable = customers.reduce((s, c) => s + (Number(c.balance_due) || 0), 0);
  const overdueCustomers = customers
    .filter((c) => (Number(c.balance_due) || 0) > 0)
    .sort((a, b) => (b.max_days_overdue || 0) - (a.max_days_overdue || 0));
  const totalVendorPayable = vendors.reduce((s, v) => s + Math.max(0, Number(v.balance_due) || 0), 0);
  const totalWorkerPayable = workers.reduce((s, w) => s + Math.max(0, Number(w.balance_due) || 0), 0);

  const lowFabrics = fabrics.filter((f) => f.status === 'in_stock' && f.remaining_qty > 0 && f.remaining_qty < 50);
  const lowMaterials = materials.filter((m) => m.remaining_qty > 0 && m.remaining_qty < 100);

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button onClick={() => onNavigate('lots')} className="text-left rounded-2xl border bg-white p-4 hover:border-indigo-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Active WIP Lots</span>
            <Scissors className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{activeLots.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{wipPcs.toLocaleString('en-IN')} pcs in production</div>
        </button>

        <button onClick={() => onNavigate('articles')} className="text-left rounded-2xl border bg-white p-4 hover:border-emerald-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Final Ready Stock</span>
            <Package className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{readyStock.toLocaleString('en-IN')} pcs</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Across {articles.length} articles</div>
        </button>

        <button onClick={() => onNavigate('sales')} className="text-left rounded-2xl border bg-white p-4 hover:border-rose-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Customer Receivables</span>
            <IndianRupee className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-600 mt-1">₹{totalReceivable.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-rose-500 font-semibold mt-0.5">
            {overdueCustomers.length} party payment(s) pending
          </div>
        </button>

        <button onClick={() => onNavigate('workers')} className="text-left rounded-2xl border bg-white p-4 hover:border-amber-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Worker Payables</span>
            <Users className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-600 mt-1">₹{totalWorkerPayable.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{workers.length} stage operators</div>
        </button>

        <button onClick={() => onNavigate('purchases')} className="text-left rounded-2xl border bg-white p-4 hover:border-sky-300 transition">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Vendor Payables</span>
            <Layers className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black text-sky-700 mt-1">₹{totalVendorPayable.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Fabric &amp; Raw Materials</div>
        </button>
      </div>

      {/* Flagged Pending Customer Payments */}
      <div className="rounded-2xl border bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b flex items-center justify-between bg-rose-50/70">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <div>
              <div className="text-sm font-black text-rose-950">Pending &amp; Overdue Customer Payments</div>
              <div className="text-[11px] text-rose-700">Flagged receivables from direct sales invoices</div>
            </div>
          </div>
          <button onClick={() => onNavigate('sales')} className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1">
            Open Sales &amp; Billing <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        {overdueCustomers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" /> All customer payments are cleared!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">City / Phone</th>
                  <th className="px-4 py-2.5 text-right">Total Billed</th>
                  <th className="px-4 py-2.5 text-right">Received</th>
                  <th className="px-4 py-2.5 text-right">Pending Balance</th>
                  <th className="px-4 py-2.5 text-center">Overdue Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overdueCustomers.map((c) => {
                  const isOverdue = (c.max_days_overdue || 0) > 0;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-bold text-slate-900">{c.name}</td>
                      <td className="px-4 py-2.5 text-slate-500">{c.city || '—'} {c.phone ? `· ${c.phone}` : ''}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">₹{(c.total_sales || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600 font-semibold">₹{(c.total_received || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-right font-black text-rose-600">₹{(c.balance_due || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                          isOverdue ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {isOverdue ? `${c.max_days_overdue}d OVERDUE` : 'Due Soon'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          onClick={() => onQuickReceivePayment(c)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          Receive
                        </button>
                        {c.phone && (
                          <a
                            href={`https://wa.me/91${c.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                              `Namaste ${c.name}, reminder for pending payment of ₹${(c.balance_due || 0).toLocaleString('en-IN')}. Please clear at your earliest.`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold"
                          >
                            <MessageSquare className="w-3 h-3" /> Remind
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 8-Stage WIP Pipeline */}
      <div className="rounded-2xl border bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-black text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600" /> 8-Stage Factory Pipeline (Live WIP)
            </div>
            <div className="text-[11px] text-slate-500">Click Production Lots to advance stages, assign workers &amp; track shortage</div>
          </div>
          <button onClick={() => onNavigate('lots')} className="text-xs font-bold text-indigo-600 hover:underline">
            Manage Lots →
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {STAGE_DEFINITIONS.map((st, idx) => {
            const lotsAtStage = activeLots.filter((l) => l.current_stage === st.key);
            const pcsAtStage = lotsAtStage.reduce((s, l) => {
              const entry = (l.stages || []).find((x) => x.stage === st.key);
              return s + (Number(entry?.input_qty) || Number(l.issued_qty) || 0);
            }, 0);
            return (
              <div key={st.key} className="rounded-xl border p-3 bg-slate-50/70">
                <div className="text-[10px] font-black text-indigo-600 uppercase">Stage {idx + 1}</div>
                <div className="text-xs font-bold text-slate-900 mt-0.5 truncate">{st.label}</div>
                <div className="text-lg font-black text-slate-800 mt-1">{lotsAtStage.length} <span className="text-[10px] font-semibold text-slate-400">lots</span></div>
                <div className="text-[11px] font-semibold text-slate-500">{pcsAtStage.toLocaleString('en-IN')} pcs</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Low Stock Alerts & Recent Completed Lots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border bg-white p-5 space-y-3">
          <div className="text-sm font-black text-slate-900">Low Stock Alerts (Fabric &amp; Trims)</div>
          {lowFabrics.length === 0 && lowMaterials.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">All fabric &amp; raw material stocks look healthy.</div>
          ) : (
            <div className="space-y-2 text-xs">
              {lowFabrics.map((f) => (
                <div key={f.id} className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="font-bold text-amber-900">Fabric: {f.fabric_name}</span>
                  <span className="font-black text-rose-600">{f.remaining_qty} {f.unit} left</span>
                </div>
              ))}
              {lowMaterials.map((m) => (
                <div key={m.id} className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="font-bold text-amber-900">{m.category}: {m.item_name}</span>
                  <span className="font-black text-rose-600">{m.remaining_qty} {m.unit} left</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border bg-white p-5 space-y-3">
          <div className="text-sm font-black text-slate-900">Recent Invoices ({sales.length})</div>
          {sales.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">No direct sales invoices yet.</div>
          ) : (
            <div className="space-y-2 text-xs">
              {sales.slice(0, 5).map((inv) => (
                <div key={inv.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border">
                  <div>
                    <span className="font-mono font-bold text-indigo-700">{inv.invoice_no}</span>
                    <span className="ml-2 font-bold text-slate-800">{inv.customer_name}</span>
                    <span className="ml-2 text-slate-500">({inv.total_qty} pcs)</span>
                  </div>
                  <div className="text-right">
                    <span className="font-black text-slate-900">₹{inv.net_amount.toLocaleString('en-IN')}</span>
                    <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      inv.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                    }`}>{inv.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
