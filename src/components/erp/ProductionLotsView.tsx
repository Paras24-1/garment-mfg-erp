'use client';

import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  X,
  CheckCircle2,
  SkipForward,
  AlertTriangle,
  Scissors,
  Printer,
  GitBranch,
  Users,
  Edit3,
  Box,
  ChevronDown,
  ChevronRight,
  Search,
  Lock,
} from 'lucide-react';
import {
  Article,
  FabricPurchase,
  LotStageEntry,
  MaterialPurchase,
  ProductionLot,
  STAGE_DEFINITIONS,
  StageKey,
  Worker,
} from '@/types/erp';
import BarcodeSvg from '@/components/BarcodeSvg';
import BulkActionBar from '@/components/erp/BulkActionBar';
import { downloadCsv } from '@/lib/exportCsv';

export default function ProductionLotsView({
  lots,
  articles,
  fabrics,
  materials,
  workers,
  canDelete,
  onRefresh,
  onLotUpdated,
  onToast,
}: {
  lots: ProductionLot[];
  articles: Article[];
  fabrics: FabricPurchase[];
  materials: MaterialPurchase[];
  workers: Worker[];
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onLotUpdated?: (lot: ProductionLot) => void;
  onToast: (msg: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED'>('ALL');
  const [stageFilter, setStageFilter] = useState<'ALL' | StageKey>('ALL');
  const [articleFilter, setArticleFilter] = useState<string>('ALL');
  const [workerFilter, setWorkerFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [onlyShortage, setOnlyShortage] = useState(false);
  const [sortBy, setSortBy] = useState<'lot_desc' | 'lot_asc' | 'date_desc' | 'date_asc' | 'qty_desc' | 'shortage_desc'>('lot_desc');
  const [searchText, setSearchText] = useState('');
  const [expandedLotNos, setExpandedLotNos] = useState<number[]>([]);
  const [visibleCount, setVisibleCount] = useState(50);

  const toggleExpandLot = (lotNoVal: number) =>
    setExpandedLotNos((p) => (p.includes(lotNoVal) ? p.filter((x) => x !== lotNoVal) : [...p, lotNoVal]));

  // Issue New Lot Modal (100% Selectable)
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [articleId, setArticleId] = useState('');
  const [lotNo, setLotNo] = useState('');
  const [lotDate, setLotDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [issuedQty, setIssuedQty] = useState('');
  const [cuttingWorkerId, setCuttingWorkerId] = useState('');
  const [cuttingRate, setCuttingRate] = useState('');
  const [fabRows, setFabRows] = useState<Array<{ fabric_id: string; qty: string }>>([{ fabric_id: '', qty: '' }]);
  const [matRows, setMatRows] = useState<Array<{ material_id: string; qty: string }>>([]);
  const [lotNotes, setLotNotes] = useState('');

  // Stage Action Modal
  const [stageTarget, setStageTarget] = useState<{ lot: ProductionLot; stage: LotStageEntry } | null>(null);
  const [stWorkerId, setStWorkerId] = useState('');
  const [stRate, setStRate] = useState('');
  const [stInputQty, setStInputQty] = useState('');
  const [stOutputQty, setStOutputQty] = useState('');
  const [stRejQty, setStRejQty] = useState('0');
  const [stNotes, setStNotes] = useState('');
  const [stWorkers, setStWorkers] = useState<Array<{ worker_id: string; input_qty: string; output_qty: string; rejection_qty: string; rate_per_pc: string }>>([]);

  // Split Lot Modal
  const [splitTarget, setSplitTarget] = useState<ProductionLot | null>(null);
  const [splitQty, setSplitQty] = useState('');
  const [splitNotes, setSplitNotes] = useState('');
  const [selectedNos, setSelectedNos] = useState<number[]>([]);
  const [deletingLotNo, setDeletingLotNo] = useState<number | null>(null);
  const [editLotTarget, setEditLotTarget] = useState<ProductionLot | null>(null);
  const [elDate, setElDate] = useState('');
  const [elQty, setElQty] = useState('');
  const [elSizes, setElSizes] = useState('');
  const [elNotes, setElNotes] = useState('');
  const [addMatLot, setAddMatLot] = useState<ProductionLot | null>(null);
  const [extraMatRows, setExtraMatRows] = useState<Array<{ material_id: string; qty: string }>>([]);
  const [saving, setSaving] = useState(false);

  const handleSaveExtraMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !addMatLot) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_lot_materials',
          lot_no: addMatLot.lot_no,
          items: extraMatRows.map((r) => ({ material_id: r.material_id, qty: Number(r.qty) || 0 })),
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Updated raw material(s) on Lot #${addMatLot.lot_no}`);
        setAddMatLot(null);
        setExtraMatRows([]);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to update raw material');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLotTarget) return;
    const res = await fetch('/api/erp/lots', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lot_no: editLotTarget.lot_no,
        date: elDate,
        issued_qty: Number(elQty) || 1,
        sizes: elSizes,
        notes: elNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Updated Lot #${editLotTarget.lot_no}`);
      setEditLotTarget(null);
      await onRefresh();
    } else {
      onToast(json.error || 'Failed to update lot');
    }
  };

  // Print Lot Barcode Card
  const [printLot, setPrintLot] = useState<ProductionLot | null>(null);

  const inStockFabrics = fabrics.filter((f) => f.status === 'in_stock' && f.remaining_qty > 0);
  const inStockMaterials = materials.filter((m) => m.remaining_qty > 0);
  const cuttingWorkers = workers.filter((w) => w.stage === 'cutting');

  const selectedIssueArticle = articles.find((a) => a.id === articleId) || articles[0];
  const issueOps: StageKey[] =
    selectedIssueArticle?.operations && selectedIssueArticle.operations.length > 0
      ? selectedIssueArticle.operations
      : STAGE_DEFINITIONS.map((d) => d.key);
  const firstOpDef = STAGE_DEFINITIONS.find((d) => d.key === issueOps[0]) || STAGE_DEFINITIONS[0];
  const firstOpWorkers = workers.filter((w) => w.stage === firstOpDef.key);

  const openIssueModal = () => {
    if (articles.length === 0) {
      onToast('Create an Article in Article Master first');
      return;
    }
    const firstArt = articles[0];
    const ops: StageKey[] =
      firstArt.operations && firstArt.operations.length > 0
        ? firstArt.operations
        : STAGE_DEFINITIONS.map((d) => d.key);
    const fDef = STAGE_DEFINITIONS.find((d) => d.key === ops[0]) || STAGE_DEFINITIONS[0];
    const fWorkers = workers.filter((w) => w.stage === fDef.key);
    const nextNo = lots.reduce((m, l) => Math.max(m, Number(l.lot_no) || 0), 0) + 1;
    setLotNo(String(nextNo));
    setLotDate(new Date().toISOString().slice(0, 10));
    setArticleId(firstArt.id);
    setIssuedQty('');
    const firstW = fWorkers[0];
    setCuttingWorkerId(firstW?.id || '');
    setCuttingRate(String(firstW?.default_rate || firstArt.stage_rates?.[fDef.key] || 0));
    setFabRows(inStockFabrics[0] ? [{ fabric_id: inStockFabrics[0].id, qty: '' }] : [{ fabric_id: '', qty: '' }]);
    setMatRows([]);
    setLotNotes('');
    setShowIssueModal(true);
  };

  const handleIssueLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'issue_lot',
          date: lotDate,
          article_id: articleId,
          operations: issueOps,
          issued_qty: Number(issuedQty) || 0,
          cutting_worker_id: cuttingWorkerId,
          cutting_rate: Number(cuttingRate) || 0,
          fabrics_used: fabRows.map((r) => ({ fabric_id: r.fabric_id, qty: Number(r.qty) || 0 })),
          materials_used: matRows.map((r) => ({ material_id: r.material_id, qty: Number(r.qty) || 0 })),
          notes: lotNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Issued Lot #${json.lot.lot_no} (${json.lot.article_code})`);
        setShowIssueModal(false);
        await onRefresh();
      } else {
        onToast(json.error || 'Could not issue lot');
      }
    } finally {
      setSaving(false);
    }
  };

  const openStageModal = (lot: ProductionLot, st: LotStageEntry) => {
    const stageWorkers = workers.filter((w) => w.stage === st.stage);
    const defaultWorker = stageWorkers.find((w) => w.id === st.worker_id) || stageWorkers[0];
    const prevStageIdx = lot.stages.findIndex((x) => x.stage === st.stage) - 1;
    let prevOut = lot.issued_qty;
    for (let i = prevStageIdx; i >= 0; i--) {
      if (lot.stages[i].status === 'completed' || lot.stages[i].status === 'skipped') {
        prevOut = lot.stages[i].output_qty || lot.issued_qty;
        break;
      }
    }
    const inQty = st.input_qty > 0 ? st.input_qty : prevOut;
    setStageTarget({ lot, stage: st });
    setStWorkerId(defaultWorker?.id || st.worker_id || '');
    setStRate(String(st.rate_per_pc || defaultWorker?.default_rate || 0));
    setStInputQty(String(inQty));
    setStOutputQty(String(st.output_qty > 0 ? st.output_qty : inQty));
    setStRejQty(String(st.rejection_qty || 0));
    setStNotes(st.notes || '');
    if (Array.isArray(st.workers) && st.workers.length > 0) {
      setStWorkers(
        st.workers.map((w) => ({
          worker_id: w.worker_id,
          input_qty: String(w.input_qty),
          output_qty: String(w.output_qty > 0 ? w.output_qty : w.input_qty),
          rejection_qty: String(w.rejection_qty || 0),
          rate_per_pc: String(w.rate_per_pc || 0),
        }))
      );
    } else {
      setStWorkers([]);
    }
  };

  const handleStageSubmit = async (mode: 'assign' | 'complete' | 'skip') => {
    if (!stageTarget || saving) return;
    setSaving(true);
    const isMulti = mode !== 'skip' && stWorkers.length > 0;
    const stIdx = stageTarget.lot.stages.findIndex((x) => x.stage === stageTarget.stage.stage);
    let stageMaxQty = Number(stageTarget.lot.issued_qty) || 0;
    for (let i = stIdx - 1; i >= 0; i--) {
      if (stageTarget.lot.stages[i].status === 'completed' || stageTarget.lot.stages[i].status === 'skipped') {
        stageMaxQty = Number(stageTarget.lot.stages[i].output_qty) || 0;
        break;
      }
    }
    try {
      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_stage',
          lot_no: stageTarget.lot.lot_no,
          stage: stageTarget.stage.stage,
          mode,
          ...(isMulti
            ? {
                workers: stWorkers.map((r) => ({
                  worker_id: r.worker_id,
                  input_qty: Number(r.output_qty) || 0,
                  output_qty: Number(r.output_qty) || 0,
                  rejection_qty: 0,
                  rate_per_pc: Number(r.rate_per_pc) || 0,
                })),
              }
            : {
                worker_id: stWorkerId,
                rate_per_pc: Number(stRate) || 0,
                input_qty: stageMaxQty,
                output_qty: Number(stOutputQty) || 0,
                rejection_qty: 0,
              }),
          notes: stNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(
          mode === 'skip'
            ? `Skipped ${stageTarget.stage.label} on Lot #${stageTarget.lot.lot_no}`
            : mode === 'assign'
              ? `Assigned ${stageTarget.stage.label} on Lot #${stageTarget.lot.lot_no}`
              : `Completed ${stageTarget.stage.label} on Lot #${stageTarget.lot.lot_no}`
        );
        if (json.lot && onLotUpdated) {
          onLotUpdated(json.lot);
        }
        setStageTarget(null);
        // Sync derived balances/metrics in the background without blocking the modal
        void onRefresh();
      } else {
        onToast(json.error || 'Stage update failed');
      }
    } catch (err: any) {
      onToast(err?.name === 'AbortError' ? 'Save timed out. Please check internet and try again.' : 'Network error while saving stage');
    } finally {
      setSaving(false);
    }
  };

  const handleSplitLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitTarget) return;
    const res = await fetch('/api/erp/lots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'split_lot',
        lot_no: splitTarget.lot_no,
        split_qty: Number(splitQty) || 0,
        notes: splitNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Split Lot #${splitTarget.lot_no} → Created Sub-Lot #${json.lot.lot_no} (${json.lot.issued_qty} pcs)`);
      setSplitTarget(null);
      setSplitQty('');
      setSplitNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Split lot failed');
    }
  };

  const handleDeleteLot = async (lot: ProductionLot) => {
    if (!canDelete) return;
    if (!window.confirm(`Move Lot #${lot.lot_no} (${lot.article_code}) to Trash?`)) return;
    setDeletingLotNo(lot.lot_no);
    try {
      const res = await fetch(`/api/erp/lots?lot_no=${lot.lot_no}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        onToast(`Moved Lot #${lot.lot_no} to Trash`);
        setSelectedNos((p) => p.filter((x) => x !== lot.lot_no));
        await onRefresh();
      } else {
        onToast(json.error || 'Delete failed');
      }
    } finally {
      setDeletingLotNo(null);
    }
  };

  const handleBulkDeleteLots = async () => {
    for (const no of selectedNos) {
      await fetch(`/api/erp/lots?lot_no=${no}`, { method: 'DELETE' });
    }
    onToast(`Moved ${selectedNos.length} lot(s) to Trash`);
    setSelectedNos([]);
    await onRefresh();
  };

  const filteredLots = lots
    .filter((l) => {
      if (statusFilter === 'ACTIVE' && l.status === 'completed') return false;
      if (statusFilter === 'COMPLETED' && l.status !== 'completed') return false;
      if (stageFilter !== 'ALL' && l.current_stage !== stageFilter) return false;
      if (articleFilter !== 'ALL' && l.article_id !== articleFilter && l.article_code !== articleFilter) return false;
      if (workerFilter !== 'ALL') {
        const hasWorker = (l.stages || []).some(
          (st) =>
            st.worker_id === workerFilter ||
            (Array.isArray(st.workers) && st.workers.some((w) => w.worker_id === workerFilter))
        );
        if (!hasWorker) return false;
      }
      if (dateFrom && (l.date || '') < dateFrom) return false;
      if (dateTo && (l.date || '') > dateTo) return false;
      if (onlyShortage && (Number(l.total_shortage_qty) || 0) <= 0) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const workerMatch = (l.stages || []).some(
          (st) =>
            String(st.worker_name || '').toLowerCase().includes(q) ||
            (Array.isArray(st.workers) && st.workers.some((w) => String(w.worker_name || '').toLowerCase().includes(q)))
        );
        const fabMatch = (l.fabrics_used || []).some((f) => String(f.fabric_name || '').toLowerCase().includes(q));
        return (
          String(l.lot_no).includes(q) ||
          String(l.article_code || '').toLowerCase().includes(q) ||
          String(l.article_name || '').toLowerCase().includes(q) ||
          String(l.notes || '').toLowerCase().includes(q) ||
          workerMatch ||
          fabMatch
        );
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'lot_asc') return (Number(a.lot_no) || 0) - (Number(b.lot_no) || 0);
      if (sortBy === 'date_desc') return (b.date || '').localeCompare(a.date || '');
      if (sortBy === 'date_asc') return (a.date || '').localeCompare(b.date || '');
      if (sortBy === 'qty_desc') return (Number(b.issued_qty) || 0) - (Number(a.issued_qty) || 0);
      if (sortBy === 'shortage_desc') return (Number(b.total_shortage_pct) || 0) - (Number(a.total_shortage_pct) || 0);
      return (Number(b.lot_no) || 0) - (Number(a.lot_no) || 0);
    });
  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    stageFilter !== 'ALL' ||
    articleFilter !== 'ALL' ||
    workerFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    onlyShortage ||
    Boolean(searchText.trim());
  const visibleLots = filteredLots.slice(0, visibleCount);

  // Live Issue Lot preview calculations
  const previewQty = Math.max(1, Number(issuedQty) || 1);
  const previewFabQty = fabRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const previewFabCost = fabRows.reduce((s, r) => {
    const f = fabrics.find((x) => x.id === r.fabric_id);
    return s + (Number(r.qty) || 0) * (Number(f?.rate) || 0);
  }, 0);
  const previewMatCost = matRows.reduce((s, r) => {
    const m = materials.find((x) => x.id === r.material_id);
    return s + (Number(r.qty) || 0) * (Number(m?.rate) || 0);
  }, 0);

  return (
    <div className="space-y-5">
      {/* Header & Multi-Filter Bar */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'ACTIVE', 'COMPLETED'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setStatusFilter(f)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  statusFilter === f ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'
                }`}
              >
                {f === 'ALL' ? `All Lots (${lots.length})` : f === 'ACTIVE' ? 'In Production' : 'Completed'}
              </button>
            ))}
            <span className="text-[11px] font-bold text-slate-500 ml-1">
              Showing {filteredLots.length} of {lots.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {filteredLots.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedNos(selectedNos.length === filteredLots.length ? [] : filteredLots.map((l) => l.lot_no))}
                className="px-3 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
              >
                {selectedNos.length === filteredLots.length ? 'Deselect All' : 'Select All'}
              </button>
            )}
            <button
              onClick={openIssueModal}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" /> Issue New Lot
            </button>
          </div>
        </div>

        <div className="erp-card p-3 flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search Lot #, Product, Worker, Fabric..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border bg-white text-xs"
            />
          </div>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700"
          >
            <option value="ALL">All Stages</option>
            {STAGE_DEFINITIONS.map((st) => (
              <option key={st.key} value={st.key}>{st.label}</option>
            ))}
          </select>
          <select
            value={articleFilter}
            onChange={(e) => setArticleFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700 max-w-[170px]"
          >
            <option value="ALL">All Products</option>
            {articles.map((a) => (
              <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
            ))}
          </select>
          <select
            value={workerFilter}
            onChange={(e) => setWorkerFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700 max-w-[160px]"
          >
            <option value="ALL">All Workers</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="From Date"
              className="px-2 py-1.5 rounded-xl border bg-white text-xs"
            />
            <span className="text-slate-400">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="To Date"
              className="px-2 py-1.5 rounded-xl border bg-white text-xs"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border bg-white font-bold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyShortage}
              onChange={(e) => setOnlyShortage(e.target.checked)}
              className="accent-rose-600"
            />
            Shortage Only
          </label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700"
          >
            <option value="lot_desc">Lot # High → Low</option>
            <option value="lot_asc">Lot # Low → High</option>
            <option value="date_desc">Date Newest</option>
            <option value="date_asc">Date Oldest</option>
            <option value="qty_desc">Highest Qty</option>
            <option value="shortage_desc">Highest Shortage %</option>
          </select>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('ALL');
                setStageFilter('ALL');
                setArticleFilter('ALL');
                setWorkerFilter('ALL');
                setDateFrom('');
                setDateTo('');
                setOnlyShortage(false);
                setSearchText('');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold hover:bg-rose-100"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      <BulkActionBar
        count={selectedNos.length}
        itemLabel="lot"
        canDelete={canDelete}
        totalCount={filteredLots.length}
        allSelected={selectedNos.length === filteredLots.length && filteredLots.length > 0}
        onSelectAll={() => setSelectedNos(selectedNos.length === filteredLots.length ? [] : filteredLots.map((l) => l.lot_no))}
        onClear={() => setSelectedNos([])}
        onExportSelected={() => {
          const picked = filteredLots.filter((l) => selectedNos.includes(l.lot_no));
          downloadCsv(
            `production-lots-${new Date().toISOString().slice(0, 10)}.csv`,
            ['Lot #', 'Date', 'Product Code', 'Product Name', 'Issued Qty', 'Current Stage', 'Packed Qty', 'Shortage', 'Cost/Pc', 'Status'],
            picked.map((l) => [l.lot_no, l.date, l.article_code, l.article_name, l.issued_qty, l.current_stage, l.final_packed_qty, l.total_shortage_qty, l.total_cost_per_pc, l.status])
          );
          onToast('Exported selected lots!');
        }}
        onBulkDelete={handleBulkDeleteLots}
      />

      {/* Compact Expandable Lots List */}
      <div className="rounded-2xl border bg-white overflow-hidden divide-y divide-slate-100 shadow-xs">
        {visibleLots.map((lot) => {
          const isExpanded = expandedLotNos.includes(lot.lot_no);
          return (
            <div
              key={lot.id}
              className={`transition-all ${
                deletingLotNo === lot.lot_no ? 'erp-deleting' : selectedNos.includes(lot.lot_no) ? 'bg-indigo-50/50' : ''
              }`}
            >
              {/* Compact Row Header (Click to Expand) */}
              <div
                onClick={() => toggleExpandLot(lot.lot_no)}
                className="px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 cursor-pointer hover:bg-slate-50/80"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={selectedNos.includes(lot.lot_no)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => setSelectedNos((p) => (p.includes(lot.lot_no) ? p.filter((x) => x !== lot.lot_no) : [...p, lot.lot_no]))}
                    className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                  />
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-indigo-600 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[11px] font-black shrink-0">
                    LOT #{lot.lot_no}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-black text-slate-900 truncate">
                        {lot.article_code} — {lot.article_name}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        lot.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {lot.status === 'completed' ? 'Ready' : lot.current_stage.replace('_', ' ')}
                      </span>
                      {lot.split_label && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                          {lot.split_label}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>{lot.date}</span>
                      <span><b>{lot.issued_qty} pcs</b></span>
                      <span>Cost: <b className="text-indigo-700">₹{lot.total_cost_per_pc}/pc</b></span>
                      {lot.status === 'completed' && (
                        <span className={lot.total_shortage_qty > 0 ? 'text-rose-600 font-bold' : 'text-emerald-600 font-bold'}>
                          Packed {lot.final_packed_qty} · Short {lot.total_shortage_qty} ({lot.total_shortage_pct}%)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => {
                      const existing = Array.isArray(lot.materials_used) ? lot.materials_used : [];
                      if (existing.length === 0 && inStockMaterials.length === 0) {
                        onToast('Add Raw Materials in Fabric & Raw Materials first');
                        return;
                      }
                      setAddMatLot(lot);
                      setExtraMatRows(
                        existing.length > 0
                          ? existing.map((m) => ({ material_id: m.material_id, qty: String(m.qty) }))
                          : [{ material_id: inStockMaterials[0]?.id || '', qty: '' }]
                      );
                    }}
                    className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 text-[11px] font-bold text-amber-900 hover:bg-amber-100 flex items-center gap-1"
                  >
                    <Box className="w-3 h-3" /> {Array.isArray(lot.materials_used) && lot.materials_used.length > 0 ? 'Edit Raw Material' : '+ Raw Material'}
                  </button>
                  {lot.status !== 'completed' && lot.issued_qty > 1 && (
                    <button
                      onClick={() => {
                        setSplitTarget(lot);
                        setSplitQty(String(Math.floor(lot.issued_qty / 2)));
                        setSplitNotes('');
                      }}
                      className="px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 flex items-center gap-1"
                    >
                      <GitBranch className="w-3 h-3" /> Split
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setEditLotTarget(lot);
                      setElDate(lot.date || '');
                      setElQty(String(lot.issued_qty));
                      setElSizes(lot.sizes || '');
                      setElNotes(lot.notes || '');
                    }}
                    title="Edit Lot"
                    className="p-1.5 rounded-lg border text-indigo-600 hover:bg-indigo-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setPrintLot(lot)}
                    title="Barcode"
                    className="p-1.5 rounded-lg border text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                  {canDelete && (
                    <button
                      onClick={() => handleDeleteLot(lot)}
                      title="Delete Lot"
                      className="p-1.5 rounded-lg border text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Expanded Details & 8-Stage Pipeline */}
              {isExpanded && (
                <div className="px-4 sm:px-5 pb-4 pt-2 bg-slate-50/60 border-t border-slate-100 space-y-3">
                  <div className="text-[11px] text-slate-600 flex flex-wrap gap-3">
                    <span>Fabric/pc: <b>{lot.fabric_per_pc} mtr/kg</b></span>
                    <span>
                      Cost Breakdown: Fab <b>₹{lot.fabric_cost_per_pc}</b> + Raw Material <b>₹{lot.material_cost_per_pc}</b> + Labour <b>₹{lot.labour_cost_per_pc}</b>
                      {(lot.shortage_cost_per_pc || 0) > 0 && (
                        <span className="text-rose-600 font-bold">
                          {' '}· incl. Shortage +₹{lot.shortage_cost_per_pc}/pc (₹{Number(lot.shortage_loss_amount || 0).toLocaleString('en-IN')} loss)
                        </span>
                      )}
                    </span>
                    {lot.notes && <span>Notes: <b>{lot.notes}</b></span>}
                  </div>
                  {Array.isArray(lot.materials_used) && lot.materials_used.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {lot.materials_used.map((m, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold">
                          {m.category}: {m.item_name} ({m.qty} {m.unit})
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setAddMatLot(lot);
                          setExtraMatRows(lot.materials_used.map((m) => ({ material_id: m.material_id, qty: String(m.qty) })));
                        }}
                        className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-2.5 h-2.5" /> Edit
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                    {(lot.stages || []).map((st, idx) => {
                      const prevDone = (lot.stages || []).slice(0, idx).every((s) => s.status === 'completed' || s.status === 'skipped');
                      const isLocked = st.status === 'pending' && !prevDone;
                      const style =
                        st.status === 'completed'
                          ? 'border-emerald-300 bg-emerald-50/80 text-emerald-950'
                          : st.status === 'in_progress'
                            ? 'border-indigo-400 bg-indigo-50 ring-2 ring-indigo-200 text-indigo-950'
                            : st.status === 'skipped'
                              ? 'border-slate-200 bg-slate-100 text-slate-400'
                              : isLocked
                                ? 'border-slate-200 bg-slate-100/70 text-slate-400 opacity-65 cursor-not-allowed'
                                : 'border-slate-200 bg-white text-slate-500';
                      return (
                        <button
                          key={st.stage}
                          type="button"
                          onClick={() => {
                            if (isLocked) {
                              onToast(`Complete or skip previous stage before ${st.label}`);
                              return;
                            }
                            openStageModal(lot, st);
                          }}
                          className={`text-left rounded-xl border p-2.5 transition ${isLocked ? '' : 'hover:shadow-sm'} ${style}`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-black uppercase">
                            <span>{idx + 1}. {st.label}</span>
                            {st.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                            {isLocked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                          </div>
                          <div className="text-[11px] font-bold mt-1 truncate">
                            {st.status === 'skipped' ? 'Skipped' : isLocked ? 'Locked' : st.worker_name || 'Assign Worker'}
                          </div>
                          <div className="text-[10px] mt-0.5">
                            {st.status === 'completed' ? (
                              <span>
                                {st.input_qty}→<b>{st.output_qty}</b>
                                {st.shortage_qty > 0 && (
                                  <span className="text-rose-600 font-bold"> (-{st.shortage_qty} / {st.shortage_pct}%)</span>
                                )}
                              </span>
                            ) : st.status === 'in_progress' ? (
                              <span className="text-indigo-700 font-bold">{st.input_qty} pcs · Tap to Update</span>
                            ) : (
                              <span>{st.optional ? 'Optional' : 'Pending'}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {filteredLots.length === 0 && (
          <div className="p-10 text-center text-xs text-slate-400">
            No production lots match your filter. Click <b>+ Issue New Lot</b> to start cutting.
          </div>
        )}
      </div>

      {filteredLots.length > visibleCount && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 50)}
            className="px-5 py-2.5 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-indigo-600 shadow-xs"
          >
            Load More Lots (showing {visibleLots.length} of {filteredLots.length})
          </button>
        </div>
      )}

      {/* ISSUE NEW LOT MODAL (100% SELECTABLE) */}
      {showIssueModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold flex items-center gap-2"><Scissors className="w-4 h-4 text-emerald-400" /> Issue New Production Lot (Selectable Masters)</span>
              <button onClick={() => setShowIssueModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleIssueLot} className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Lot # (Auto)</label>
                  <div className="w-full px-3 py-2 rounded-xl border bg-slate-100 text-slate-700 font-mono font-black">
                    #{lotNo}
                  </div>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Issue Date *</label>
                  <input
                    type="date"
                    required
                    value={lotDate}
                    onChange={(e) => setLotDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border bg-white font-bold"
                  />
                </div>
                <div className="col-span-2">
                  <label className="font-semibold block mb-1">Select Article * (No Typing)</label>
                  <select
                    required
                    value={articleId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setArticleId(id);
                      const art = articles.find((a) => a.id === id);
                      const ops: StageKey[] =
                        art?.operations && art.operations.length > 0
                          ? art.operations
                          : STAGE_DEFINITIONS.map((d) => d.key);
                      const fDef = STAGE_DEFINITIONS.find((d) => d.key === ops[0]) || STAGE_DEFINITIONS[0];
                      const fWorkers = workers.filter((w) => w.stage === fDef.key);
                      const firstW = fWorkers[0];
                      setCuttingWorkerId(firstW?.id || '');
                      setCuttingRate(String(firstW?.default_rate || art?.stage_rates?.[fDef.key] || 0));
                    }}
                    className="w-full px-3 py-2 rounded-xl border bg-white font-bold"
                  >
                    {articles.map((a) => (
                      <option key={a.id} value={a.id}>{a.code} — {a.name} ({a.sizes})</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Selected Operations for this Product */}
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-black uppercase text-slate-500 mr-1">Selected Operations:</span>
                {STAGE_DEFINITIONS.filter((d) => issueOps.includes(d.key)).map((d, i) => (
                  <span key={d.key} className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                    {i + 1}. {d.label}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Issued Qty (Pcs) *</label>
                  <input type="number" required min={1} value={issuedQty} onChange={(e) => setIssuedQty(e.target.value)} placeholder="e.g. 560" className="w-full px-3 py-2 rounded-xl border font-black" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">{firstOpDef.roleLabel} *</label>
                  <select value={cuttingWorkerId} onChange={(e) => {
                    setCuttingWorkerId(e.target.value);
                    const w = workers.find((x) => x.id === e.target.value);
                    if (w?.default_rate) setCuttingRate(String(w.default_rate));
                  }} className="w-full px-3 py-2 rounded-xl border bg-white font-bold">
                    <option value="">— Select {firstOpDef.roleLabel} —</option>
                    {(firstOpWorkers.length > 0 ? firstOpWorkers : workers).map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">{firstOpDef.label} Rate (₹/pc)</label>
                  <input type="number" step="any" value={cuttingRate} onChange={(e) => setCuttingRate(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
              </div>

              {/* Selectable Fabrics */}
              <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-950">Fabric Consumed (From In-Stock)</span>
                  <button type="button" onClick={() => setFabRows((p) => [...p, { fabric_id: '', qty: '' }])} className="text-[11px] font-bold text-indigo-700 hover:underline">
                    + Add Fabric
                  </button>
                </div>
                {fabRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-4 gap-2 items-center">
                    <select
                      value={row.fabric_id}
                      onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, fabric_id: e.target.value } : r)))}
                      className="col-span-2 px-2.5 py-2 rounded-lg border bg-white font-bold"
                    >
                      <option value="">— Select In-Stock Fabric —</option>
                      {inStockFabrics.map((f) => (
                        <option key={f.id} value={f.id}>{f.fabric_name} ({f.remaining_qty} {f.unit} left · ₹{f.rate})</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={row.qty}
                      onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                      placeholder="Qty used"
                      className={`${fabRows.length > 1 ? 'col-span-1' : 'col-span-2'} px-2.5 py-2 rounded-lg border bg-white font-bold`}
                    />
                    {fabRows.length > 1 && (
                      <button type="button" onClick={() => setFabRows((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 font-bold">Remove</button>
                    )}
                  </div>
                ))}
              </div>

              {/* Selectable Raw Materials */}
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-950">Raw Materials Used (Box, Button, Zip, Label)</span>
                  <button type="button" onClick={() => setMatRows((p) => [...p, { material_id: inStockMaterials[0]?.id || '', qty: '' }])} className="text-[11px] font-bold text-amber-800 hover:underline">
                    + Add Raw Material
                  </button>
                </div>
                {matRows.length === 0 ? (
                  <div className="text-[11px] text-amber-700">Optional: click + Add Raw Material to attach packing boxes, buttons, zips, etc.</div>
                ) : (
                  matRows.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-4 gap-2">
                      <select
                        value={row.material_id}
                        onChange={(e) => setMatRows((p) => p.map((r, i) => (i === idx ? { ...r, material_id: e.target.value } : r)))}
                        className="col-span-2 px-2.5 py-2 rounded-lg border bg-white font-bold"
                      >
                        <option value="">— Select Raw Material —</option>
                        {inStockMaterials.map((m) => (
                          <option key={m.id} value={m.id}>{m.category}: {m.item_name} ({m.remaining_qty} {m.unit} left · ₹{m.rate})</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={row.qty}
                        onChange={(e) => setMatRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Qty"
                        className="px-2.5 py-2 rounded-lg border bg-white font-bold"
                      />
                      <button type="button" onClick={() => setMatRows((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 font-bold">Remove</button>
                    </div>
                  ))
                )}
              </div>

              {/* Live Per-Pc Preview */}
              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-900 text-white text-center">
                <div>
                  <div className="text-[10px] text-slate-400">Fabric / Pc</div>
                  <div className="font-black text-sm">{(previewFabQty / previewQty).toFixed(3)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Fabric Cost / Pc</div>
                  <div className="font-black text-sm text-emerald-400">₹{(previewFabCost / previewQty).toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Raw Material Cost / Pc</div>
                  <div className="font-black text-sm text-amber-400">₹{(previewMatCost / previewQty).toFixed(2)}</div>
                </div>
              </div>

              <div className="flex gap-2">
                <button type="button" onClick={() => setShowIssueModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 disabled:opacity-50 text-white font-bold">
                  {saving ? 'Issuing...' : `Issue Lot to ${firstOpDef.label}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STAGE ADVANCE / COMPLETE / SKIP MODAL */}
      {stageTarget && (() => {
        const { lot, stage } = stageTarget;
        const list = workers.filter((w) => w.stage === stage.stage);
        const stIdx = lot.stages.findIndex((x) => x.stage === stage.stage);
        let stageMaxQty = Number(lot.issued_qty) || 0;
        for (let i = stIdx - 1; i >= 0; i--) {
          if (lot.stages[i].status === 'completed' || lot.stages[i].status === 'skipped') {
            stageMaxQty = Number(lot.stages[i].output_qty) || 0;
            break;
          }
        }
        const outQ = stWorkers.length > 0
          ? stWorkers.reduce((s, r) => s + (Number(r.output_qty) || 0), 0)
          : Number(stOutputQty) || 0;
        const shortQ = Math.max(0, stageMaxQty - outQ);
        const shortPct = stageMaxQty > 0 ? ((shortQ / stageMaxQty) * 100).toFixed(2) : '0.00';
        const totalMultiWage = stWorkers.reduce((s, r) => s + (Number(r.output_qty) || 0) * (Number(r.rate_per_pc) || 0), 0);
        const exceedsLimit = outQ > stageMaxQty;
        const missingWorker = stWorkers.length > 0 ? stWorkers.some((r) => !r.worker_id) : !stWorkerId;

        return (
          <div className="fixed inset-0 z-[230] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm overflow-y-auto">
            <div className={`w-full ${stWorkers.length > 0 ? 'max-w-xl' : 'max-w-md'} rounded-2xl bg-white shadow-2xl overflow-hidden my-auto`}>
              <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold">Lot #{lot.lot_no} — {stage.label}</div>
                  <div className="text-[11px] text-indigo-300">{lot.article_code} · {stage.optional ? 'Optional Stage' : 'Required Stage'}</div>
                </div>
                <button onClick={() => setStageTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <div className="p-5 space-y-3.5 text-xs max-h-[82vh] overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-600" />
                    {stWorkers.length > 0 ? `Multiple ${stage.label} Workers (${stWorkers.length})` : `Assign ${stage.label} Person`}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px]">
                    Lot Limit: {stageMaxQty} pcs
                  </span>
                </div>
                <div className="flex justify-end">
                  {stWorkers.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        const firstIn = Number(stInputQty) || lot.issued_qty;
                        const half = Math.floor(firstIn / 2);
                        const w1 = workers.find((x) => x.id === stWorkerId) || list[0];
                        const w2 = list.find((x) => x.id !== w1?.id) || list[0];
                        setStWorkers([
                          { worker_id: w1?.id || '', input_qty: String(half), output_qty: String(half), rejection_qty: '0', rate_per_pc: String(stRate || w1?.default_rate || 0) },
                          { worker_id: w2?.id || '', input_qty: String(firstIn - half), output_qty: String(firstIn - half), rejection_qty: '0', rate_per_pc: String(w2?.default_rate || stRate || 0) },
                        ]);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold text-[11px]"
                    >
                      + Add Multiple Tailors / Workers
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setStWorkers([])}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline"
                    >
                      Switch to Single Worker
                    </button>
                  )}
                </div>

                {stWorkers.length > 0 ? (
                  <div className="space-y-2.5">
                    {stWorkers.map((row, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex items-center gap-2">
                          <select
                            value={row.worker_id}
                            onChange={(e) => {
                              const w = workers.find((x) => x.id === e.target.value);
                              setStWorkers((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, worker_id: e.target.value, rate_per_pc: w?.default_rate ? String(w.default_rate) : r.rate_per_pc } : r))
                              );
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                          >
                            <option value="">{list.length === 0 ? `No ${stage.label} worker added yet` : `— Select ${stage.label} #${idx + 1} —`}</option>
                            {list.map((w) => (
                              <option key={w.id} value={w.id}>{w.name}</option>
                            ))}
                          </select>
                          {stWorkers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setStWorkers((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-600 font-bold px-2 py-1"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] text-emerald-700 font-semibold">Quantity (pcs)</label>
                            <input
                              type="number"
                              min={0}
                              value={row.output_qty}
                              onChange={(e) => setStWorkers((p) => p.map((r, i) => (i === idx ? { ...r, output_qty: e.target.value, input_qty: e.target.value } : r)))}
                              className="w-full px-2.5 py-1.5 rounded-lg border bg-white font-black text-emerald-700"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-500 font-semibold">Rate (₹/pc)</label>
                            <input
                              type="number"
                              step="any"
                              value={row.rate_per_pc}
                              onChange={(e) => setStWorkers((p) => p.map((r, i) => (i === idx ? { ...r, rate_per_pc: e.target.value } : r)))}
                              className="w-full px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          const rem = Math.max(0, stageMaxQty - outQ);
                          setStWorkers((p) => [
                            ...p,
                            { worker_id: list[0]?.id || '', input_qty: String(rem), output_qty: String(rem), rejection_qty: '0', rate_per_pc: String(list[0]?.default_rate || stRate || 0) },
                          ]);
                        }}
                        className="text-xs font-bold text-indigo-600 hover:underline"
                      >
                        + Add Another Worker
                      </button>
                      <span className={`text-[11px] font-bold ${exceedsLimit ? 'text-rose-600' : 'text-slate-600'}`}>
                        Total: <b className="text-emerald-700">{outQ}/{stageMaxQty}</b> · Wages: <b>₹{totalMultiWage.toLocaleString('en-IN')}</b>
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div>
                      <select
                        value={stWorkerId}
                        onChange={(e) => {
                          setStWorkerId(e.target.value);
                          const w = workers.find((x) => x.id === e.target.value);
                          if (w?.default_rate) setStRate(String(w.default_rate));
                        }}
                        className="w-full px-3 py-2 rounded-xl border bg-white font-bold"
                      >
                        <option value="">{list.length === 0 ? `No ${stage.label} worker added yet — add in Stage Worker Accounts` : `— Select ${stage.label} —`}</option>
                        {list.map((w) => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="font-semibold block mb-1 text-emerald-700">Quantity (pcs) *</label>
                        <input type="number" min={0} value={stOutputQty} onChange={(e) => setStOutputQty(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-black text-emerald-700" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">Rate (₹/pc)</label>
                        <input type="number" step="any" value={stRate} onChange={(e) => setStRate(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                      </div>
                    </div>
                  </>
                )}

                {missingWorker && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>
                      {list.length === 0
                        ? `No ${stage.label} worker found. Add one in Stage Worker Accounts first.`
                        : `Please select a ${stage.label} worker before assigning or completing.`}
                    </span>
                  </div>
                )}

                {exceedsLimit && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-700 font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Entered quantity ({outQ} pcs) exceeds available lot pieces ({stageMaxQty} pcs). Reduce quantities to continue.
                    </span>
                  </div>
                )}

                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                  <span className="font-semibold text-amber-900 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Auto Shortage / Rejection:
                  </span>
                  <span className="font-black text-rose-600">{shortQ} pcs ({shortPct}%)</span>
                </div>

                <input value={stNotes} onChange={(e) => setStNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />

                <div className="flex flex-wrap gap-2 pt-1">
                  {stage.optional && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleStageSubmit('skip')}
                      className="px-3 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 flex items-center gap-1 disabled:opacity-40"
                    >
                      <SkipForward className="w-3.5 h-3.5" /> Skip Stage
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving || exceedsLimit || missingWorker}
                    onClick={() => handleStageSubmit('assign')}
                    className="flex-1 py-2.5 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-700 font-bold disabled:opacity-40"
                  >
                    {saving ? 'Saving...' : 'Assign Only'}
                  </button>
                  <button
                    type="button"
                    disabled={saving || exceedsLimit || missingWorker}
                    onClick={() => handleStageSubmit('complete')}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40"
                  >
                    {saving ? 'Saving...' : 'Complete Stage'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ADD / EDIT RAW MATERIAL TO EXISTING LOT MODAL */}
      {addMatLot && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">Raw Materials — Lot #{addMatLot.lot_no}</span>
              <button type="button" onClick={() => setAddMatLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveExtraMaterial} className="p-5 space-y-3 text-xs overflow-y-auto">
              <div className="text-[11px] text-slate-500">
                Add or edit Packing Boxes, Buttons, Zips, Labels, etc. on <b>{addMatLot.article_code}</b> ({addMatLot.issued_qty} pcs). Cost/pc updates automatically.
              </div>
              {extraMatRows.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 border text-slate-500 text-center">
                  No raw materials assigned. Click <b>+ Add Another Material Row</b> or save to clear all.
                </div>
              ) : (
                extraMatRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={row.material_id}
                      onChange={(e) => setExtraMatRows((p) => p.map((r, i) => (i === idx ? { ...r, material_id: e.target.value } : r)))}
                      className="col-span-7 px-2.5 py-2 rounded-xl border bg-white font-bold"
                    >
                      <option value="">— Select Raw Material —</option>
                      {materials
                        .filter((m) => m.remaining_qty > 0 || m.id === row.material_id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.category}: {m.item_name} ({m.remaining_qty} {m.unit} left · ₹{m.rate})
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={row.qty}
                      onChange={(e) => setExtraMatRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                      placeholder="Qty"
                      className="col-span-4 px-2.5 py-2 rounded-xl border font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setExtraMatRows((p) => p.filter((_, i) => i !== idx))}
                      title="Remove row"
                      className="col-span-1 text-rose-600 hover:bg-rose-50 rounded-lg py-1.5 font-black text-center"
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
              <button
                type="button"
                onClick={() => setExtraMatRows((p) => [...p, { material_id: inStockMaterials[0]?.id || materials[0]?.id || '', qty: '' }])}
                className="text-xs font-bold text-amber-700 hover:underline"
              >
                + Add Another Material Row
              </button>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setAddMatLot(null)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-amber-600 disabled:opacity-50 text-white font-bold">
                  {saving ? 'Saving...' : 'Save Raw Materials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT LOT MODAL */}
      {editLotTarget && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Edit Lot #{editLotTarget.lot_no}</span>
              <button onClick={() => setEditLotTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveEditLot} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Issue Date</label>
                  <input type="date" value={elDate} onChange={(e) => setElDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Issued Qty (pcs)</label>
                  <input type="number" min={1} required value={elQty} onChange={(e) => setElQty(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
              </div>
              <div>
                <label className="font-semibold block mb-1">Sizes</label>
                <input value={elSizes} onChange={(e) => setElSizes(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Notes</label>
                <input value={elNotes} onChange={(e) => setElNotes(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setEditLotTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-bold">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SPLIT LOT MODAL */}
      {splitTarget && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Split Lot #{splitTarget.lot_no}</span>
              <button onClick={() => setSplitTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSplitLot} className="p-5 space-y-3 text-xs">
              <div className="text-[11px] text-slate-500">
                Current Lot Qty: <b>{splitTarget.issued_qty} pcs</b> ({splitTarget.article_code}). Enter pieces to spin off into a new Sub-Lot:
              </div>
              <div>
                <label className="font-semibold block mb-1">Split Qty (pcs) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={splitTarget.issued_qty - 1}
                  value={splitQty}
                  onChange={(e) => setSplitQty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border font-black text-base"
                />
              </div>
              <input
                value={splitNotes}
                onChange={(e) => setSplitNotes(e.target.value)}
                placeholder="Reason / unit note (optional)"
                className="w-full px-3 py-2 rounded-xl border"
              />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setSplitTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-bold">Create Sub-Lot</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINT LOT BARCODE */}
      {printLot && (
        <div className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 space-y-3 text-center">
            <div className="flex justify-between items-center print:hidden">
              <span className="text-xs font-bold text-slate-700">Lot #{printLot.lot_no} Barcode Tag</span>
              <button onClick={() => setPrintLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="border rounded-xl p-4 space-y-1">
              <div className="text-sm font-black">LOT #{printLot.lot_no} · {printLot.article_code}</div>
              <div className="text-xs text-slate-600">{printLot.article_name} ({printLot.sizes})</div>
              <div className="flex justify-center pt-1"><BarcodeSvg value={printLot.barcode} height={44} /></div>
            </div>
            <button onClick={() => window.print()} className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold print:hidden">
              Print Tag
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
