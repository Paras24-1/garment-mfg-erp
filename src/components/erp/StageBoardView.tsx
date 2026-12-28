'use client';

import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Kanban, Layers, Scissors } from 'lucide-react';
import { ProductionLot, STAGE_DEFINITIONS } from '@/types/erp';

export default function StageBoardView({
  lots,
  onOpenLots,
}: {
  lots: ProductionLot[];
  onOpenLots: () => void;
}) {
  const [filterText, setFilterText] = useState('');
  const activeLots = lots.filter((l) => l.status !== 'completed');
  const completedLots = lots.filter((l) => l.status === 'completed');

  const matches = (l: ProductionLot) => {
    if (!filterText.trim()) return true;
    const q = filterText.trim().toLowerCase();
    return (
      String(l.lot_code || l.lot_no).toLowerCase().includes(q) ||
      String(l.art_no || l.article_code || '').toLowerCase().includes(q) ||
      String(l.product_name || l.article_name || '').toLowerCase().includes(q)
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Kanban className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900">Production Stage Board</h2>
            <p className="text-[11px] text-slate-500">
              {activeLots.length} active WIP lots across {STAGE_DEFINITIONS.length} stages · {completedLots.length} completed
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter Lot # or Product..."
            className="flex-1 sm:w-56 px-3 py-2 rounded-xl border bg-white text-xs"
          />
          <button
            onClick={onOpenLots}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 shrink-0"
          >
            Update Lots <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Horizontal Kanban Board */}
      <div className="flex gap-3.5 overflow-x-auto pb-4 snap-x">
        {STAGE_DEFINITIONS.map((st, idx) => {
          const colLots = activeLots.filter((l) => l.current_stage === st.key && matches(l));
          const colPcs = colLots.reduce((s, l) => s + (Number(l.issued_qty) || 0), 0);
          return (
            <div
              key={st.key}
              className="min-w-[250px] w-[250px] sm:w-[270px] shrink-0 snap-start rounded-2xl border bg-slate-50/80 flex flex-col max-h-[70vh]"
            >
              <div className="px-3.5 py-3 border-b bg-white rounded-t-2xl flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-black text-indigo-600 uppercase">Stage {idx + 1}</div>
                  <div className="text-xs font-black text-slate-900">{st.label}</div>
                </div>
                <div className="text-right">
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-black">
                    {colLots.length} lots
                  </span>
                  <div className="text-[10px] text-slate-500 font-semibold mt-0.5">{colPcs} pcs</div>
                </div>
              </div>

              <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                {colLots.length === 0 ? (
                  <div className="py-8 text-center text-[11px] text-slate-400">No lots in {st.label}</div>
                ) : (
                  colLots.map((lot) => {
                    const entry = (lot.stages || []).find((x) => x.stage === st.key);
                    return (
                      <button
                        key={lot.id}
                        onClick={onOpenLots}
                        className="w-full text-left p-3 rounded-xl bg-white border border-slate-200 hover:border-indigo-400 shadow-xs space-y-1.5 transition"
                      >
                        <div className="flex items-center justify-between">
                          <span className={`font-mono font-black text-xs ${lot.series === 'M' ? 'text-emerald-700' : 'text-indigo-700'}`}>
                            LOT {lot.lot_code || `L-${lot.lot_no}`}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {lot.issued_qty} pcs
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {lot.art_no ? `Art #${lot.art_no} · ` : ''}{lot.product_name || lot.article_name}
                        </div>
                        <div className="text-[10px] font-bold text-indigo-700">
                          Cost ₹{(Number(lot.total_cost_per_pc) || 0).toFixed(2)}/pc
                        </div>
                        <div className="text-[10px] text-slate-500 flex items-center justify-between">
                          <span className="truncate">
                            {entry?.worker_name ? `Worker: ${entry.worker_name}` : 'Unassigned'}
                          </span>
                          <span className="shrink-0 ml-1">{lot.date}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}

        {/* Completed / Ready Column */}
        <div className="min-w-[250px] w-[250px] sm:w-[270px] shrink-0 snap-start rounded-2xl border border-emerald-200 bg-emerald-50/40 flex flex-col max-h-[70vh]">
          <div className="px-3.5 py-3 border-b border-emerald-200 bg-emerald-50 rounded-t-2xl flex items-center justify-between">
            <div>
              <div className="text-[10px] font-black text-emerald-700 uppercase">Done</div>
              <div className="text-xs font-black text-emerald-950 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Packed &amp; In Stock
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
              {completedLots.filter(matches).length}
            </span>
          </div>
          <div className="p-2.5 space-y-2 overflow-y-auto flex-1">
            {completedLots.filter(matches).slice(0, 12).map((lot) => (
              <div key={lot.id} className="p-3 rounded-xl bg-white border border-emerald-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-black text-xs text-emerald-700">LOT {lot.lot_code || `L-${lot.lot_no}`}</span>
                  <span className="text-[10px] font-black text-emerald-700">{lot.final_packed_qty} pcs</span>
                </div>
                <div className="text-xs font-bold text-slate-900 truncate">
                  {lot.art_no ? `Art #${lot.art_no} · ` : ''}{lot.product_name || lot.article_name}
                </div>
                <div className="text-[10px] font-bold text-slate-600">Cost ₹{(Number(lot.total_cost_per_pc) || 0).toFixed(2)}/pc</div>
              </div>
            ))}
            {completedLots.length === 0 && (
              <div className="py-8 text-center text-[11px] text-slate-400">No completed lots yet</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
