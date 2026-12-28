'use client';

import React from 'react';
import { BarChart3, TrendingUp, Layers, Users, Award } from 'lucide-react';
import { STAGE_DEFINITIONS } from '@/types/erp';

export default function AnalyticsView({
  lots,
  fabrics,
  articles,
  workers,
  sales,
  customerPayments,
  vendorPayments,
  workerPayments,
}: {
  lots: any[];
  fabrics: any[];
  articles: any[];
  workers: any[];
  sales: any[];
  customerPayments: any[];
  vendorPayments: any[];
  workerPayments: any[];
}) {
  const totalSales = sales.reduce((s, x) => s + (Number(x.net_amount) || 0), 0);
  const totalCollected = customerPayments.reduce((s, x) => s + (Number(x.amount) || 0), 0) +
    sales.reduce((s, x) => s + (Number(x.paid_amount) || 0), 0);
  const totalVendorPaid = vendorPayments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const totalWorkerPaid = workerPayments.reduce((s, x) => s + (Number(x.amount) || 0), 0);

  const completedLots = lots.filter((l) => l.status === 'completed' || (Number(l.final_packed_qty) || 0) > 0);
  const avgShortagePct = completedLots.length > 0
    ? completedLots.reduce((s, l) => {
        const pct = Number(l.total_shortage_pct ?? l.shortage_pct) || 0;
        if (pct > 0) return s + pct;
        const issued = Number(l.issued_qty) || 0;
        const packed = Number(l.final_packed_qty) || 0;
        return s + (issued > 0 && packed > 0 ? (Math.max(0, issued - packed) / issued) * 100 : 0);
      }, 0) / completedLots.length
    : 0;

  // Product costing & margin (grouped by Art Number)
  const lotCostMap = new Map<string, { sumCost: number; count: number }>();
  for (const l of completedLots) {
    if ((Number(l.total_cost_per_pc) || 0) > 0) {
      const k = String(l.art_no || l.article_code || l.lot_code || l.id).trim().toUpperCase();
      const cur = lotCostMap.get(k) || { sumCost: 0, count: 0 };
      lotCostMap.set(k, { sumCost: cur.sumCost + Number(l.total_cost_per_pc), count: cur.count + 1 });
    }
  }

  const productMargins = articles
    .map((a) => {
      const lc = lotCostMap.get(String(a.id || a.code).trim().toUpperCase());
      const avgCost = lc ? lc.sumCost / lc.count : (Number(a.avg_cost_per_pc) || 0);
      const sellRate = Number(a.wholesale_rate) || 0;
      const margin = avgCost > 0 ? sellRate - avgCost : 0;
      const marginPct = sellRate > 0 && avgCost > 0 ? (margin / sellRate) * 100 : 0;
      const rev = (Number(a.sold_qty) || 0) * sellRate;
      return { ...a, avgCost, sellRate, margin, marginPct, rev };
    })
    .sort((a, b) => b.rev - a.rev)
    .slice(0, 6);

  const maxRev = Math.max(1, ...productMargins.map((p) => p.rev));

  // Fabric utilization
  const totalFabPurchased = fabrics.reduce((s, f) => s + (Number(f.qty) || 0), 0);
  const totalFabConsumed = fabrics.reduce((s, f) => s + (Number(f.consumed_qty) || 0), 0);
  const totalFabGr = fabrics.reduce((s, f) => s + (Number(f.gr_qty) || 0), 0);
  const totalFabRem = fabrics.reduce((s, f) => s + (Number(f.remaining_qty) || 0), 0);

  // Stage distribution
  const activeLots = lots.filter((l) => l.status !== 'completed');
  const stageCounts = STAGE_DEFINITIONS.map((st) => ({
    label: st.label,
    count: activeLots.filter((l) => l.current_stage === st.key).length,
    pcs: activeLots
      .filter((l) => l.current_stage === st.key)
      .reduce((s, l) => s + (Number(l.issued_qty) || 0), 0),
  }));
  const maxStagePcs = Math.max(1, ...stageCounts.map((s) => s.pcs));

  // Top workers by pcs
  const topWorkers = [...workers]
    .sort((a, b) => (Number(b.pcs_completed) || 0) - (Number(a.pcs_completed) || 0))
    .slice(0, 6);
  const maxWorkerPcs = Math.max(1, ...topWorkers.map((w) => Number(w.pcs_completed) || 0));

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
          <BarChart3 className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-sm font-black text-slate-900">Production &amp; Financial Analytics</h2>
          <p className="text-[11px] text-slate-500">Costing margins, stage bottlenecks, fabric utilization &amp; worker output</p>
        </div>
      </div>

      {/* Top Financial & Efficiency KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Total Billed Sales</div>
          <div className="text-lg sm:text-2xl font-black text-indigo-600 mt-1">₹{totalSales.toLocaleString('en-IN')}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">{sales.length} invoices</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Collections vs Outflow</div>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1">₹{totalCollected.toLocaleString('en-IN')}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Paid Out: ₹{(totalVendorPaid + totalWorkerPaid).toLocaleString('en-IN')}</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Fabric Utilization</div>
          <div className="text-lg sm:text-2xl font-black text-sky-600 mt-1">
            {totalFabPurchased > 0 ? Math.round((totalFabConsumed / totalFabPurchased) * 100) : 0}%
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {totalFabRem.toFixed(0)} left · {totalFabGr.toFixed(0)} GR
          </div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Avg Lot Shortage</div>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1">{avgShortagePct.toFixed(1)}%</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Across {completedLots.length} completed lots</div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Stage Bottleneck Bar Chart */}
        <div className="erp-card p-5 space-y-3">
          <div className="text-sm font-black flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-600" /> WIP Load by Production Stage
          </div>
          <div className="space-y-2.5">
            {stageCounts.map((st) => (
              <div key={st.label} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-bold text-slate-700">{st.label}</span>
                  <span className="font-semibold text-slate-500">{st.count} lots · {st.pcs} pcs</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                    style={{ width: `${st.pcs > 0 ? Math.max(8, Math.round((st.pcs / maxStagePcs) * 100)) : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Product Revenue & Costing Margin */}
        <div className="erp-card p-5 space-y-3">
          <div className="text-sm font-black flex items-center gap-2">
            <Award className="w-4 h-4 text-emerald-600" /> Product Revenue &amp; Margin
          </div>
          {productMargins.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No product sales data yet.</div>
          ) : (
            <div className="space-y-3">
              {productMargins.map((p) => (
                <div key={p.id} className="space-y-1">
                  <div className="flex justify-between text-xs gap-2">
                    <span className="font-bold text-slate-800 truncate">{p.code} · {p.name}</span>
                    <span className="font-black text-emerald-700 shrink-0">
                      ₹{p.rev.toLocaleString('en-IN')}
                      {p.avgCost > 0 && (
                        <span className="ml-1.5 text-[10px] font-bold text-indigo-600">
                          ({p.marginPct.toFixed(0)}% margin)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500"
                      style={{ width: `${p.rev > 0 ? Math.max(8, Math.round((p.rev / maxRev) * 100)) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Worker Output Leaderboard */}
        <div className="erp-card p-5 space-y-3 lg:col-span-2">
          <div className="text-sm font-black flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-600" /> Top Stage Workers by Output
          </div>
          {topWorkers.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">No workers added yet.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {topWorkers.map((w) => {
                const pcs = Number(w.pcs_completed) || 0;
                return (
                  <div key={w.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-bold text-slate-900">{w.name} <span className="text-slate-400 uppercase text-[10px]">({w.stage})</span></span>
                      <span className="font-black text-indigo-700">{pcs} pcs</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${pcs > 0 ? Math.max(10, Math.round((pcs / maxWorkerPcs) * 100)) : 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-500 font-semibold">
                      <span>Earned: ₹{(w.total_earned || 0).toLocaleString('en-IN')}</span>
                      <span>Shortage: {w.shortage_pcs || 0} pcs</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
