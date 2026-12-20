'use client';

import React, { useState } from 'react';
import { CheckSquare, Download, Trash2, X, Loader2 } from 'lucide-react';

export default function BulkActionBar({
  count,
  itemLabel = 'item',
  canDelete,
  onSelectAll,
  allSelected,
  totalCount,
  onClear,
  onExportSelected,
  onBulkDelete,
}: {
  count: number;
  itemLabel?: string;
  canDelete: boolean;
  onSelectAll?: () => void;
  allSelected?: boolean;
  totalCount?: number;
  onClear: () => void;
  onExportSelected?: () => void;
  onBulkDelete?: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  if (count === 0) return null;

  const runBulkDelete = async () => {
    if (!onBulkDelete || busy) return;
    setBusy(true);
    try {
      await onBulkDelete();
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sticky top-14 z-20 rounded-2xl bg-slate-950 text-white px-4 py-2.5 shadow-xl border border-indigo-500/40 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2.5 text-xs">
        <span className="px-2.5 py-1 rounded-lg bg-indigo-600 font-black">
          {count} {itemLabel}{count > 1 ? 's' : ''} selected
        </span>
        {onSelectAll && totalCount !== undefined && (
          <button
            type="button"
            onClick={onSelectAll}
            className="text-indigo-300 hover:text-white font-bold flex items-center gap-1"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            {allSelected ? 'Deselect All' : `Select All (${totalCount})`}
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap text-xs">
        {onExportSelected && (
          <button
            type="button"
            onClick={onExportSelected}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Selected
          </button>
        )}

        {canDelete && onBulkDelete && (
          confirming ? (
            <div className="flex items-center gap-1.5 bg-rose-950/80 border border-rose-500/50 rounded-xl px-2 py-1">
              <span className="text-[11px] font-bold text-rose-200 px-1">Move {count} to Trash?</span>
              <button
                type="button"
                disabled={busy}
                onClick={runBulkDelete}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black flex items-center gap-1"
              >
                {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                {busy ? 'Deleting…' : 'Confirm'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="px-2 py-1 rounded-lg text-slate-300 hover:text-white font-bold"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Selected ({count})
            </button>
          )
        )}

        <button
          type="button"
          onClick={onClear}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          title="Clear selection"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
