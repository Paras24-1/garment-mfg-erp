'use client';

import React, { useMemo, useState } from 'react';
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
  Camera,
  RotateCcw,
  SlidersHorizontal,
  Loader2,
  ImagePlus,
  Tag,
} from 'lucide-react';
import {
  FabricPurchase,
  LotImageItem,
  LotSeries,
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
import {
  generateLotSizeBarcodes,
  getLotCode,
  getLotDisplayArtNo,
  getLotDisplayProductName,
  normalizeFabricUsage,
  normalizeSeries,
} from '@/lib/lotUtils';

type IssueFabRow = {
  mode: 'existing' | 'new';
  vendor_name?: string;
  fabric_id: string;
  fabric_name: string;
  unit: 'mtr' | 'kg' | 'yards';
  rate: string;
  color: string;
  issued_qty: string;
  returned_qty: string;
};

type LedgerRow = {
  id: string;
  qty: string;
  color: string;
  size: string;
  worker_id: string;
  rate_per_pc: string;
};

type StageRow = {
  row_id: string;
  worker_id: string;
  color: string;
  size: string;
  input_qty: string;
  output_qty: string;
  rate_per_pc: string;
};

const SIZE_SUGGESTIONS = ['26', '28', '30', '32', '34', '36', '26/30', '28/30', '32/36', '34/36', '26/36', 'S', 'M', 'L', 'XL', 'XXL'];
const DEFAULT_OPS: StageKey[] = STAGE_DEFINITIONS.map((d) => d.key);

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format — use JPG, PNG, or WebP'));
      img.onload = () => {
        const maxSide = 900;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl.length > 360000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function ProductionLotsView({
  lots,
  fabrics,
  materials,
  workers,
  canDelete,
  onRefresh,
  onLotUpdated,
  onToast,
}: {
  lots: ProductionLot[];
  articles?: any[];
  fabrics: FabricPurchase[];
  materials: MaterialPurchase[];
  workers: Worker[];
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onLotUpdated?: (lot: ProductionLot) => void;
  onToast: (msg: string) => void;
}) {
  const [seriesFilter, setSeriesFilter] = useState<'ALL' | LotSeries>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED'>('ALL');
  const [stageFilter, setStageFilter] = useState<'ALL' | StageKey>('ALL');
  const [workerFilter, setWorkerFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [onlyShortage, setOnlyShortage] = useState(false);
  const [sortBy, setSortBy] = useState<'lot_asc' | 'lot_desc' | 'date_desc' | 'qty_desc' | 'cost_desc' | 'shortage_desc'>('lot_asc');
  const [searchText, setSearchText] = useState('');
  const [expandedLotIds, setExpandedLotIds] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState(50);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingLotId, setDeletingLotId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Issue New Lot Modal state
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueSeries, setIssueSeries] = useState<LotSeries>('L');
  const [lotDate, setLotDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [productName, setProductName] = useState('');
  const [productDetails, setProductDetails] = useState('');
  const [artNo, setArtNo] = useState('');
  const [wholesaleRate, setWholesaleRate] = useState('');
  const [issueOps, setIssueOps] = useState<StageKey[]>(DEFAULT_OPS);
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[]>([]);
  const [fabRows, setFabRows] = useState<IssueFabRow[]>([]);
  const [matRows, setMatRows] = useState<Array<{ material_id: string; qty: string }>>([]);
  const [lotNotes, setLotNotes] = useState('');

  // Stage Modal state
  const [stageTarget, setStageTarget] = useState<{ lot: ProductionLot; stage: LotStageEntry } | null>(null);
  const [stWorkerId, setStWorkerId] = useState('');
  const [stRate, setStRate] = useState('');
  const [stInputQty, setStInputQty] = useState('');
  const [stOutputQty, setStOutputQty] = useState('');
  const [stNotes, setStNotes] = useState('');
  const [stRows, setStRows] = useState<StageRow[]>([]);
  const [bulkRate, setBulkRate] = useState('');

  // Quick Modals
  const [splitTarget, setSplitTarget] = useState<ProductionLot | null>(null);
  const [splitQty, setSplitQty] = useState('');
  const [splitNotes, setSplitNotes] = useState('');

  const [editLotTarget, setEditLotTarget] = useState<ProductionLot | null>(null);
  const [elTab, setElTab] = useState<'basic' | 'items' | 'fabrics' | 'materials' | 'ops'>('basic');
  const [elDate, setElDate] = useState('');
  const [elProductName, setElProductName] = useState('');
  const [elProductDetails, setElProductDetails] = useState('');
  const [elArtNo, setElArtNo] = useState('');
  const [elWholesale, setElWholesale] = useState('');
  const [elBarcode, setElBarcode] = useState('');
  const [elSizes, setElSizes] = useState('');
  const [elNotes, setElNotes] = useState('');
  const [elItems, setElItems] = useState<LedgerRow[]>([]);
  const [elFabrics, setElFabrics] = useState<IssueFabRow[]>([]);
  const [elMaterials, setElMaterials] = useState<Array<{ material_id: string; qty: string; rate: string }>>([]);
  const [elOps, setElOps] = useState<StageKey[]>(DEFAULT_OPS);

  const [addMatLot, setAddMatLot] = useState<ProductionLot | null>(null);
  const [extraMatRows, setExtraMatRows] = useState<Array<{ material_id: string; qty: string }>>([]);

  const [fabReturnLot, setFabReturnLot] = useState<ProductionLot | null>(null);
  const [editFabRows, setEditFabRows] = useState<IssueFabRow[]>([]);

  const [editOpsLot, setEditOpsLot] = useState<ProductionLot | null>(null);
  const [editOpsSelected, setEditOpsSelected] = useState<StageKey[]>([]);

  const [printLot, setPrintLot] = useState<ProductionLot | null>(null);
  const [printSizeFilter, setPrintSizeFilter] = useState<string>('ALL');
  const [printCopies, setPrintCopies] = useState<number>(1);

  // Sample Photos Gallery Modal (lazy-loaded per lot to keep Supabase Free Tier fast & tiny)
  const [photoLot, setPhotoLot] = useState<ProductionLot | null>(null);
  const [photoItems, setPhotoItems] = useState<LotImageItem[]>([]);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoCaption, setPhotoCaption] = useState('');
  const [lightboxImg, setLightboxImg] = useState<LotImageItem | null>(null);

  const toggleExpandLot = (id: string) =>
    setExpandedLotIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const inStockMaterials = materials.filter((m) => (Number(m.remaining_qty) || 0) > 0);
  const allFabricsUsable = useMemo(() => {
    const usable = fabrics.filter((f) => f.status !== 'upcoming');
    return [...usable].sort((a, b) => {
      const aIn = (Number(a.remaining_qty) || 0) > 0 ? 0 : 1;
      const bIn = (Number(b.remaining_qty) || 0) > 0 ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      return String(a.fabric_name || '').localeCompare(String(b.fabric_name || ''));
    });
  }, [fabrics]);
  const fabricVendorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of allFabricsUsable) {
      const vKey = String(f.vendor_id || f.vendor_name || 'UNASSIGNED');
      const vLabel = String(f.vendor_name || 'Direct / Unassigned');
      if (!map.has(vKey)) map.set(vKey, vLabel);
    }
    return Array.from(map.entries()).map(([key, name]) => ({ key, name }));
  }, [allFabricsUsable]);
  const getFabricsForVendor = (vendorName?: string, includeFabricId?: string) => {
    const list = !vendorName
      ? allFabricsUsable
      : allFabricsUsable.filter((f) => (f.vendor_name || 'Direct / Unassigned') === vendorName);
    if (includeFabricId && !list.some((f) => f.id === includeFabricId)) {
      const current = fabrics.find((f) => f.id === includeFabricId);
      if (current) return [...list, current];
    }
    return list;
  };

  const colorSuggestions = useMemo(() => {
    const s = new Set<string>(['Tan', 'Mouse', 'Black', 'Grey', 'D Grey', 'Airforce', 'Pista', 'Coffee', 'Navy', 'White']);
    for (const l of lots) {
      for (const r of l.items || []) if (r.color) s.add(r.color);
    }
    return Array.from(s);
  }, [lots]);

  const sizeSuggestions = useMemo(() => {
    const s = new Set<string>(SIZE_SUGGESTIONS);
    for (const l of lots) {
      for (const r of l.items || []) if (r.size) s.add(r.size);
    }
    return Array.from(s);
  }, [lots]);

  const artNoSuggestions = useMemo(() => {
    const s = new Set<string>();
    for (const l of lots) {
      const a = getLotDisplayArtNo(l);
      if (a && a !== getLotCode(l)) s.add(a);
    }
    return Array.from(s);
  }, [lots]);

  const getNextCodeForSeries = (series: LotSeries) => {
    const next =
      lots
        .filter((l) => normalizeSeries(l.series) === series)
        .reduce((m, l) => Math.max(m, Number(l.lot_seq ?? l.lot_no) || 0), 0) + 1;
    return `${series}-${next}`;
  };

  const openIssueModal = (defaultSeries?: LotSeries) => {
    const s: LotSeries = defaultSeries || (seriesFilter === 'M' ? 'M' : 'L');
    setIssueSeries(s);
    setLotDate(new Date().toISOString().slice(0, 10));
    setProductName('');
    setProductDetails('');
    setArtNo('');
    setWholesaleRate('');
    setIssueOps([...DEFAULT_OPS]);
    setLedgerRows([{ id: `ROW-${Date.now()}-1`, qty: '', color: '', size: '', worker_id: '', rate_per_pc: '' }]);
    setFabRows([
      allFabricsUsable[0]
        ? {
            mode: 'existing',
            fabric_id: allFabricsUsable[0].id,
            fabric_name: '',
            unit: 'mtr',
            rate: String(allFabricsUsable[0].rate || 0),
            color: '',
            issued_qty: '',
            returned_qty: '0',
          }
        : {
            mode: 'new',
            fabric_id: '',
            fabric_name: '',
            unit: 'mtr',
            rate: '',
            color: '',
            issued_qty: '',
            returned_qty: '0',
          },
    ]);
    setMatRows([]);
    setLotNotes('');
    setShowIssueModal(true);
  };

  const selectedActiveStageDefs = STAGE_DEFINITIONS.filter((d) => issueOps.includes(d.key));
  const firstActiveStageDef = selectedActiveStageDefs[0] || STAGE_DEFINITIONS[0];
  const nextActiveStageDef = selectedActiveStageDefs[1];
  const firstActiveStageKey: StageKey = firstActiveStageDef.key;
  const firstStageWorkers = workers.filter((w) => w.stage === firstActiveStageKey);
  const issueWorkerOptions = firstStageWorkers.length > 0 ? firstStageWorkers : workers;

  const toggleIssueOp = (key: StageKey) => {
    setIssueOps((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev; // Keep at least 1 op
        return prev.filter((k) => k !== key);
      }
      const next = [...prev, key];
      return STAGE_DEFINITIONS.map((d) => d.key).filter((k) => next.includes(k));
    });
  };

  const handleIssueLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!productName.trim()) {
      onToast('Product Name is required');
      return;
    }
    const validRows = ledgerRows.filter((r) => (Number(r.qty) || 0) > 0);
    if (validRows.length === 0) {
      onToast('Add at least 1 row with Qty > 0');
      return;
    }

    setSaving(true);
    try {
      const payloadFabs = fabRows
        .map((r) => {
          const iss = Number(r.issued_qty) || 0;
          if (iss <= 0) return null;
          if (r.mode === 'new') {
            if (!r.fabric_name.trim()) return null;
            return {
              new_fabric: true,
              fabric_name: r.fabric_name.trim(),
              unit: r.unit,
              rate: Number(r.rate) || 0,
              color: r.color.trim(),
              issued_qty: iss,
              returned_qty: Math.min(iss, Math.max(0, Number(r.returned_qty) || 0)),
            };
          }
          if (!r.fabric_id) return null;
          return {
            fabric_id: r.fabric_id,
            rate: r.rate !== '' ? Number(r.rate) || 0 : undefined,
            issued_qty: iss,
            returned_qty: Math.min(iss, Math.max(0, Number(r.returned_qty) || 0)),
          };
        })
        .filter(Boolean);

      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'issue_lot',
          series: issueSeries,
          date: lotDate,
          product_name: productName.trim(),
          product_details: productDetails.trim(),
          art_no: artNo.trim(),
          wholesale_rate: Number(wholesaleRate) || 0,
          operations: issueOps,
          items: validRows.map((r, i) => ({
            id: r.id || `ROW-${i + 1}`,
            qty: Number(r.qty) || 0,
            color: r.color.trim(),
            size: r.size.trim() || 'STD',
            worker_id: r.worker_id || '',
            rate_per_pc: r.rate_per_pc !== '' ? Number(r.rate_per_pc) || 0 : undefined,
          })),
          fabrics_used: payloadFabs,
          materials_used: matRows
            .filter((r) => r.material_id && (Number(r.qty) || 0) > 0)
            .map((r) => ({ material_id: r.material_id, qty: Number(r.qty) || 0 })),
          notes: lotNotes.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(
          `Issued Lot ${json.lot.lot_code} (${json.lot.issued_qty} pcs)${json.fabricsCreated ? ' · New fabric added to stock' : ''}`
        );
        setShowIssueModal(false);
        setExpandedLotIds((p) => [json.lot.id, ...p]);
        await onRefresh();
      } else {
        onToast(json.error || 'Could not issue lot');
      }
    } finally {
      setSaving(false);
    }
  };

  // Stage Action Modal
  const openStageModal = (lot: ProductionLot, st: LotStageEntry) => {
    const stageWorkers = workers.filter((w) => w.stage === st.stage);
    const prevStageIdx = lot.stages.findIndex((x) => x.stage === st.stage) - 1;
    let prevOut = lot.issued_qty;
    let prevRows: any[] = [];
    for (let i = prevStageIdx; i >= 0; i--) {
      if (lot.stages[i].status === 'completed' || lot.stages[i].status === 'skipped') {
        prevOut = lot.stages[i].output_qty || lot.issued_qty;
        if (Array.isArray(lot.stages[i].workers) && lot.stages[i].workers!.length > 0) {
          prevRows = lot.stages[i].workers!.filter((w) => (Number(w.output_qty) || 0) > 0 || lot.stages[i].status === 'skipped');
        }
        break;
      }
    }
    const inQty = st.input_qty > 0 ? st.input_qty : prevOut;

    setStageTarget({ lot, stage: st });
    setStInputQty(String(inQty));
    setStOutputQty(String(st.output_qty > 0 ? st.output_qty : inQty));
    setStNotes(st.notes || '');
    setBulkRate('');

    // Pre-populate color/size/worker rows seamlessly
    if (Array.isArray(st.workers) && st.workers.length > 0) {
      setStRows(
        st.workers.map((w, i) => ({
          row_id: w.row_id || `ROW-${i + 1}`,
          worker_id: w.worker_id || '',
          color: w.color || '',
          size: w.size || '',
          input_qty: String(w.input_qty || w.output_qty || 0),
          output_qty: String(w.output_qty > 0 ? w.output_qty : w.input_qty || 0),
          rate_per_pc: String(w.rate_per_pc ?? ''),
        }))
      );
      setStWorkerId(st.workers[0].worker_id || stageWorkers[0]?.id || '');
      setStRate(String(st.workers[0].rate_per_pc || ''));
    } else if (prevRows.length > 0) {
      setStRows(
        prevRows.map((w, i) => ({
          row_id: w.row_id || `ROW-${i + 1}`,
          worker_id: '',
          color: w.color || '',
          size: w.size || '',
          input_qty: String(w.output_qty || w.input_qty || 0),
          output_qty: String(w.output_qty || w.input_qty || 0),
          rate_per_pc: '',
        }))
      );
      setStWorkerId(stageWorkers[0]?.id || '');
      setStRate(String(stageWorkers[0]?.default_rate || 0));
    } else if (Array.isArray(lot.items) && lot.items.length > 0) {
      setStRows(
        lot.items.map((it, i) => ({
          row_id: it.id || `ROW-${i + 1}`,
          worker_id: '',
          color: it.color || '',
          size: it.size || '',
          input_qty: String(it.qty || 0),
          output_qty: String(it.qty || 0),
          rate_per_pc: '',
        }))
      );
      setStWorkerId(stageWorkers[0]?.id || '');
      setStRate(String(stageWorkers[0]?.default_rate || 0));
    } else {
      const defW = stageWorkers.find((w) => w.id === st.worker_id) || stageWorkers[0];
      setStRows([]);
      setStWorkerId(defW?.id || st.worker_id || '');
      setStRate(String(st.rate_per_pc || defW?.default_rate || 0));
    }
  };

  const handleStageSubmit = async (mode: 'assign' | 'complete' | 'skip') => {
    if (!stageTarget || saving) return;
    setSaving(true);
    const isMulti = mode !== 'skip' && stRows.length > 0;
    const stIdx = stageTarget.lot.stages.findIndex((x) => x.stage === stageTarget.stage.stage);
    let stageMaxQty = Number(stageTarget.lot.issued_qty) || 0;
    for (let i = stIdx - 1; i >= 0; i--) {
      if (stageTarget.lot.stages[i].status === 'completed' || stageTarget.lot.stages[i].status === 'skipped') {
        stageMaxQty = Number(stageTarget.lot.stages[i].output_qty) || 0;
        break;
      }
    }
    const lotCode = getLotCode(stageTarget.lot);
    try {
      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_stage',
          lot_id: stageTarget.lot.id,
          stage: stageTarget.stage.stage,
          mode,
          ...(isMulti
            ? {
                workers: stRows.map((r) => ({
                  row_id: r.row_id,
                  worker_id: r.worker_id,
                  color: r.color,
                  size: r.size,
                  input_qty: Number(r.input_qty || r.output_qty) || 0,
                  output_qty: Number(r.output_qty) || 0,
                  rejection_qty: 0,
                  rate_per_pc: r.rate_per_pc !== '' ? Number(r.rate_per_pc) || 0 : undefined,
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
            ? `Skipped ${stageTarget.stage.label} on Lot ${lotCode}`
            : mode === 'assign'
              ? `Assigned ${stageTarget.stage.label} on Lot ${lotCode}`
              : `Completed ${stageTarget.stage.label} on Lot ${lotCode}`
        );
        if (json.lot && onLotUpdated) onLotUpdated(json.lot);
        setStageTarget(null);
        void onRefresh();
      } else {
        onToast(json.error || 'Stage update failed');
      }
    } finally {
      setSaving(false);
    }
  };

  // Fabric Return & Edit Modal
  const openFabricReturnModal = (lot: ProductionLot) => {
    setFabReturnLot(lot);
    const rows: IssueFabRow[] = (lot.fabrics_used || []).map((raw) => {
      const f = normalizeFabricUsage(raw);
      return {
        mode: 'existing',
        fabric_id: f.fabric_id,
        fabric_name: f.fabric_name,
        unit: (['mtr', 'kg', 'yards'].includes(f.unit) ? f.unit : 'mtr') as 'mtr' | 'kg' | 'yards',
        rate: String(f.rate || 0),
        color: '',
        issued_qty: String(f.issued_qty),
        returned_qty: String(f.returned_qty || 0),
      };
    });
    if (rows.length === 0) {
      rows.push(
        allFabricsUsable[0]
          ? {
              mode: 'existing',
              fabric_id: allFabricsUsable[0].id,
              fabric_name: '',
              unit: 'mtr',
              rate: String(allFabricsUsable[0].rate || 0),
              color: '',
              issued_qty: '',
              returned_qty: '0',
            }
          : {
              mode: 'new',
              fabric_id: '',
              fabric_name: '',
              unit: 'mtr',
              rate: '',
              color: '',
              issued_qty: '',
              returned_qty: '0',
            }
      );
    }
    setEditFabRows(rows);
  };

  const handleSaveFabricUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fabReturnLot || saving) return;
    setSaving(true);
    try {
      const payloadFabs = editFabRows
        .map((r) => {
          const iss = Number(r.issued_qty) || 0;
          if (iss <= 0) return null;
          if (r.mode === 'new') {
            if (!r.fabric_name.trim()) return null;
            return {
              new_fabric: true,
              fabric_name: r.fabric_name.trim(),
              unit: r.unit,
              rate: Number(r.rate) || 0,
              color: r.color.trim(),
              issued_qty: iss,
              returned_qty: Number(r.returned_qty) || 0,
            };
          }
          if (!r.fabric_id) return null;
          return {
            fabric_id: r.fabric_id,
            rate: r.rate !== '' ? Number(r.rate) || 0 : undefined,
            issued_qty: iss,
            returned_qty: Number(r.returned_qty) || 0,
          };
        })
        .filter(Boolean);

      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_fabric_usage',
          lot_id: fabReturnLot.id,
          fabrics_used: payloadFabs,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Updated fabric issue/return on Lot ${getLotCode(fabReturnLot)} — stock & costing recalculated`);
        setFabReturnLot(null);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to update fabric usage');
      }
    } finally {
      setSaving(false);
    }
  };

  // Edit Operations on Existing Lot
  const openEditOpsModal = (lot: ProductionLot) => {
    setEditOpsLot(lot);
    setEditOpsSelected((lot.stages || []).map((s) => s.stage));
  };

  const handleSaveOps = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editOpsLot || saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_operations',
          lot_id: editOpsLot.id,
          operations: editOpsSelected,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Updated operations on Lot ${getLotCode(editOpsLot)}`);
        setEditOpsLot(null);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to update operations');
      }
    } finally {
      setSaving(false);
    }
  };

  // Raw Material Modal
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
          lot_id: addMatLot.id,
          items: extraMatRows.map((r) => ({ material_id: r.material_id, qty: Number(r.qty) || 0 })),
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Updated raw material(s) on Lot ${getLotCode(addMatLot)}`);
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

  // Edit Full Lot (Basic Details, Sizes/Colors/Qty Rows, Fabrics, Raw Materials, Operations)
  const handleSaveEditLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLotTarget || saving) return;
    setSaving(true);
    try {
      const validItems = elItems
        .filter((r) => Number(r.qty) > 0)
        .map((r) => ({
          id: r.id,
          qty: Number(r.qty) || 0,
          color: r.color.trim(),
          size: r.size.trim() || 'STD',
          worker_id: r.worker_id || '',
          rate_per_pc: r.rate_per_pc !== '' ? Number(r.rate_per_pc) || 0 : undefined,
        }));
      const validFabrics = elFabrics
        .filter((f) => Number(f.issued_qty) > 0 && (f.fabric_id || f.fabric_name.trim()))
        .map((f) => ({
          fabric_id: f.mode === 'existing' ? f.fabric_id : '',
          fabric_name: f.fabric_name.trim(),
          unit: f.unit,
          color: f.color.trim(),
          rate: f.rate !== '' ? Number(f.rate) || 0 : undefined,
          issued_qty: Number(f.issued_qty) || 0,
          returned_qty: Number(f.returned_qty) || 0,
        }));
      const validMaterials = elMaterials
        .filter((m) => m.material_id && Number(m.qty) > 0)
        .map((m) => ({
          material_id: m.material_id,
          qty: Number(m.qty) || 0,
          rate: m.rate !== '' ? Number(m.rate) || 0 : undefined,
        }));

      const res = await fetch('/api/erp/lots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lot_id: editLotTarget.id,
          date: elDate,
          product_name: elProductName.trim(),
          product_details: elProductDetails.trim(),
          art_no: elArtNo.trim(),
          wholesale_rate: Number(elWholesale) || 0,
          barcode: elBarcode.trim(),
          sizes: elSizes.trim(),
          notes: elNotes.trim(),
          ...(validItems.length > 0 ? { items: validItems } : {}),
          fabrics_used: validFabrics,
          materials_used: validMaterials,
          operations: elOps.length > 0 ? elOps : undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Updated Lot ${getLotCode(editLotTarget)}`);
        setEditLotTarget(null);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to update lot');
      }
    } finally {
      setSaving(false);
    }
  };

  // Split Lot
  const handleSplitLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitTarget || saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/lots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'split_lot',
          lot_id: splitTarget.id,
          split_qty: Number(splitQty) || 0,
          notes: splitNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Split Lot ${getLotCode(splitTarget)} → New Sub-Lot ${json.lot.lot_code} (${json.lot.issued_qty} pcs)`);
        setSplitTarget(null);
        setSplitQty('');
        setSplitNotes('');
        await onRefresh();
      } else {
        onToast(json.error || 'Split lot failed');
      }
    } finally {
      setSaving(false);
    }
  };

  // Delete Lot (by unique id — safe across L-1 and M-1!)
  const handleDeleteLot = async (lot: ProductionLot) => {
    if (!canDelete) return;
    const code = getLotCode(lot);
    if (!window.confirm(`Move Lot ${code} (${getLotDisplayProductName(lot)}) to Trash?`)) return;
    setDeletingLotId(lot.id);
    try {
      const res = await fetch(`/api/erp/lots?id=${encodeURIComponent(lot.id)}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        onToast(`Moved Lot ${code} to Trash (photos kept safe for Undo)`);
        setSelectedIds((p) => p.filter((x) => x !== lot.id));
        await onRefresh();
      } else {
        onToast(json.error || 'Delete failed');
      }
    } finally {
      setDeletingLotId(null);
    }
  };

  const handleBulkDeleteLots = async () => {
    for (const id of selectedIds) {
      await fetch(`/api/erp/lots?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    onToast(`Moved ${selectedIds.length} lot(s) to Trash`);
    setSelectedIds([]);
    await onRefresh();
  };

  // Sample Photos Gallery handlers
  const openPhotoGallery = async (lot: ProductionLot) => {
    setPhotoLot(lot);
    setPhotoItems([]);
    setPhotoCaption('');
    setPhotoLoading(true);
    try {
      const res = await fetch(`/api/erp/lots/images?lot_id=${encodeURIComponent(lot.id)}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        setPhotoItems(json.images || []);
      } else {
        onToast(json.error || 'Could not load lot photos');
      }
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleUploadPhotos = async (files: FileList | null) => {
    if (!files || !photoLot || photoUploading) return;
    const remainingSlots = Math.max(0, 12 - photoItems.length);
    if (remainingSlots === 0) {
      onToast('Maximum 12 photos per lot reached');
      return;
    }
    const list = Array.from(files).slice(0, remainingSlots);
    setPhotoUploading(true);
    let uploaded = 0;
    try {
      for (const file of list) {
        const compressed = await compressImageFile(file);
        const res = await fetch('/api/erp/lots/images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lot_id: photoLot.id,
            data: compressed,
            caption: photoCaption.trim(),
          }),
        });
        const json = await res.json();
        if (json.success && json.image) {
          uploaded += 1;
          setPhotoItems((prev) => [...prev, json.image]);
          if (onLotUpdated) {
            onLotUpdated({ ...photoLot, image_count: json.image_count });
          }
          setPhotoLot((prev) => (prev ? { ...prev, image_count: json.image_count } : null));
        } else {
          onToast(json.error || 'Failed to upload image');
        }
      }
      if (uploaded > 0) {
        onToast(`Uploaded ${uploaded} sample photo(s) to Lot ${getLotCode(photoLot)}`);
        setPhotoCaption('');
        void onRefresh();
      }
    } catch (err: any) {
      onToast(err?.message || 'Image upload failed');
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleDeletePhoto = async (img: LotImageItem) => {
    if (!photoLot) return;
    if (!window.confirm('Remove this photo from the lot?')) return;
    const res = await fetch(
      `/api/erp/lots/images?lot_id=${encodeURIComponent(photoLot.id)}&image_id=${encodeURIComponent(img.id)}`,
      { method: 'DELETE' }
    );
    const json = await res.json();
    if (json.success) {
      setPhotoItems((prev) => prev.filter((x) => x.id !== img.id));
      setPhotoLot((prev) => (prev ? { ...prev, image_count: json.image_count } : null));
      if (lightboxImg?.id === img.id) setLightboxImg(null);
      void onRefresh();
    } else {
      onToast(json.error || 'Could not remove photo');
    }
  };

  // Filtered & sorted lots
  const filteredLots = lots
    .filter((l) => {
      if (seriesFilter !== 'ALL' && normalizeSeries(l.series) !== seriesFilter) return false;
      if (statusFilter === 'ACTIVE' && l.status === 'completed') return false;
      if (statusFilter === 'COMPLETED' && l.status !== 'completed') return false;
      if (stageFilter !== 'ALL' && l.current_stage !== stageFilter) return false;
      if (workerFilter !== 'ALL') {
        const hasWorker =
          (l.items || []).some((it) => it.worker_id === workerFilter) ||
          (l.stages || []).some(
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
        const itemMatch = (l.items || []).some(
          (r) =>
            String(r.color || '').toLowerCase().includes(q) ||
            String(r.size || '').toLowerCase().includes(q) ||
            String(r.worker_name || '').toLowerCase().includes(q)
        );
        const fabMatch = (l.fabrics_used || []).some((f) => String(f.fabric_name || '').toLowerCase().includes(q));
        const barcodeMatch = (l.size_barcodes || []).some((sb) => String(sb.barcode || '').toLowerCase().includes(q));
        return (
          getLotCode(l).toLowerCase().includes(q) ||
          String(l.lot_seq ?? l.lot_no).includes(q) ||
          getLotDisplayArtNo(l).toLowerCase().includes(q) ||
          getLotDisplayProductName(l).toLowerCase().includes(q) ||
          String(l.notes || '').toLowerCase().includes(q) ||
          workerMatch ||
          itemMatch ||
          fabMatch ||
          barcodeMatch
        );
      }
      return true;
    })
    .sort((a, b) => {
      const seriesRank = (x: ProductionLot) => (normalizeSeries(x.series) === 'M' ? 0 : 1);
      if (sortBy === 'lot_asc') {
        const sr = seriesRank(a) - seriesRank(b);
        if (sr !== 0) return sr;
        return (Number(a.lot_seq ?? a.lot_no) || 0) - (Number(b.lot_seq ?? b.lot_no) || 0);
      }
      if (sortBy === 'lot_desc') {
        const sr = seriesRank(a) - seriesRank(b);
        if (sr !== 0) return sr;
        return (Number(b.lot_seq ?? b.lot_no) || 0) - (Number(a.lot_seq ?? a.lot_no) || 0);
      }
      if (sortBy === 'qty_desc') return (Number(b.issued_qty) || 0) - (Number(a.issued_qty) || 0);
      if (sortBy === 'cost_desc') return (Number(b.total_cost_per_pc) || 0) - (Number(a.total_cost_per_pc) || 0);
      if (sortBy === 'shortage_desc') return (Number(b.total_shortage_pct) || 0) - (Number(a.total_shortage_pct) || 0);
      const d = (b.date || '').localeCompare(a.date || '');
      if (d !== 0) return d;
      const sr = seriesRank(a) - seriesRank(b);
      if (sr !== 0) return sr;
      return (Number(b.lot_seq ?? b.lot_no) || 0) - (Number(a.lot_seq ?? a.lot_no) || 0);
    });

  const hasActiveFilters =
    seriesFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    stageFilter !== 'ALL' ||
    workerFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    onlyShortage ||
    Boolean(searchText.trim());
  const visibleLots = filteredLots.slice(0, visibleCount);

  const lCount = lots.filter((l) => normalizeSeries(l.series) === 'L').length;
  const mCount = lots.filter((l) => normalizeSeries(l.series) === 'M').length;

  // Live Issue Lot preview calculations
  const previewTotalPcs = ledgerRows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const previewQty = Math.max(1, previewTotalPcs);
  const previewFabConsumed = fabRows.reduce((s, r) => {
    const iss = Number(r.issued_qty) || 0;
    const ret = Math.min(iss, Math.max(0, Number(r.returned_qty) || 0));
    return s + Math.max(0, iss - ret);
  }, 0);
  const previewFabCost = fabRows.reduce((s, r) => {
    const iss = Number(r.issued_qty) || 0;
    const ret = Math.min(iss, Math.max(0, Number(r.returned_qty) || 0));
    const cons = Math.max(0, iss - ret);
    const rate =
      r.rate !== ''
        ? Number(r.rate) || 0
        : Number(fabrics.find((x) => x.id === r.fabric_id)?.rate) || 0;
    return s + cons * rate;
  }, 0);
  const previewMatCost = matRows.reduce((s, r) => {
    const m = materials.find((x) => x.id === r.material_id);
    return s + (Number(r.qty) || 0) * (Number(m?.rate) || 0);
  }, 0);
  const previewInitialLabour = ledgerRows.reduce(
    (s, r) => s + (Number(r.qty) || 0) * (Number(r.rate_per_pc) || 0),
    0
  );
  const previewCostPerPc = (previewFabCost + previewMatCost + previewInitialLabour) / previewQty;
  const previewBarcodes = generateLotSizeBarcodes(
    getNextCodeForSeries(issueSeries),
    ledgerRows
      .filter((r) => (Number(r.qty) || 0) > 0)
      .map((r) => ({ id: r.id, qty: Number(r.qty) || 0, color: r.color, size: r.size || 'STD' })),
    '',
    previewTotalPcs
  );

  return (
    <div className="space-y-4">
      {/* Shared datalists for fast register entry */}
      <datalist id="erp-color-list">
        {colorSuggestions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="erp-size-list">
        {sizeSuggestions.map((sz) => (
          <option key={sz} value={sz} />
        ))}
      </datalist>
      <datalist id="erp-artno-list">
        {artNoSuggestions.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>

      {/* Series Switcher + Status + Issue CTA */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Series Switch */}
            <div className="inline-flex p-0.5 rounded-xl bg-slate-900 text-white shadow-xs">
              {([
                ['ALL', `All (${lots.length})`],
                ['L', `L-Series (${lCount})`],
                ['M', `M-Series (${mCount})`],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSeriesFilter(val)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                    seriesFilter === val
                      ? val === 'M'
                        ? 'bg-emerald-500 text-white shadow'
                        : 'bg-indigo-500 text-white shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'ACTIVE', 'COMPLETED'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setStatusFilter(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                    statusFilter === f ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'
                  }`}
                >
                  {f === 'ALL' ? 'All' : f === 'ACTIVE' ? 'In Production' : 'Ready'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {filteredLots.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(selectedIds.length === filteredLots.length ? [] : filteredLots.map((l) => l.id))
                }
                className="px-3 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
              >
                {selectedIds.length === filteredLots.length ? 'Deselect All' : 'Select All'}
              </button>
            )}
            <button
              onClick={() => openIssueModal('L')}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" /> Issue Lot ({getNextCodeForSeries(seriesFilter === 'M' ? 'M' : 'L')})
            </button>
          </div>
        </div>

        {/* Multi-Filter Bar */}
        <div className="erp-card p-3 flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search L-1/M-1, Art #, Product, Size, Color, Worker, Barcode..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border bg-white text-xs"
            />
          </div>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700"
          >
            <option value="ALL">All 10 Stages</option>
            {STAGE_DEFINITIONS.map((st) => (
              <option key={st.key} value={st.key}>{st.label}</option>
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
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="px-2 py-1.5 rounded-xl border bg-white text-xs" />
            <span className="text-slate-400">–</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="px-2 py-1.5 rounded-xl border bg-white text-xs" />
          </div>
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border bg-white font-bold text-slate-700 cursor-pointer select-none">
            <input type="checkbox" checked={onlyShortage} onChange={(e) => setOnlyShortage(e.target.checked)} className="accent-rose-600" />
            Shortage
          </label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700"
          >
            <option value="lot_asc">Series # Low → High</option>
            <option value="lot_desc">Series # High → Low</option>
            <option value="date_desc">Newest Date</option>
            <option value="qty_desc">Highest Qty</option>
            <option value="cost_desc">Highest Cost/Pc</option>
            <option value="shortage_desc">Highest Shortage %</option>
          </select>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSeriesFilter('ALL');
                setStatusFilter('ALL');
                setStageFilter('ALL');
                setWorkerFilter('ALL');
                setDateFrom('');
                setDateTo('');
                setOnlyShortage(false);
                setSearchText('');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <BulkActionBar
        count={selectedIds.length}
        itemLabel="lot"
        canDelete={canDelete}
        totalCount={filteredLots.length}
        allSelected={selectedIds.length === filteredLots.length && filteredLots.length > 0}
        onSelectAll={() => setSelectedIds(selectedIds.length === filteredLots.length ? [] : filteredLots.map((l) => l.id))}
        onClear={() => setSelectedIds([])}
        onExportSelected={() => {
          const picked = filteredLots.filter((l) => selectedIds.includes(l.id));
          downloadCsv(
            `production-lots-${new Date().toISOString().slice(0, 10)}.csv`,
            ['Lot Code', 'Date', 'Art No', 'Product Name', 'Sizes', 'Issued Qty', 'Current Stage', 'Packed Qty', 'Shortage', 'Fabric Issued', 'Fabric Returned', 'Fabric Consumed', 'Cost/Pc', 'Wholesale', 'Status'],
            picked.map((l) => [
              getLotCode(l),
              l.date,
              getLotDisplayArtNo(l),
              getLotDisplayProductName(l),
              l.sizes,
              l.issued_qty,
              l.current_stage,
              l.final_packed_qty,
              l.total_shortage_qty,
              l.total_fabric_issued_qty ?? l.total_fabric_qty,
              l.total_fabric_returned_qty ?? 0,
              l.total_fabric_qty,
              l.total_cost_per_pc,
              l.wholesale_rate || 0,
              l.status,
            ])
          );
          onToast('Exported selected lots!');
        }}
        onBulkDelete={handleBulkDeleteLots}
      />

      {/* Lots List with Prominent Cost/Pc */}
      <div className="rounded-2xl border bg-white overflow-hidden divide-y divide-slate-200/80 shadow-xs">
        {visibleLots.map((lot) => {
          const code = getLotCode(lot);
          const series = normalizeSeries(lot.series);
          const pName = getLotDisplayProductName(lot);
          const aNo = String(lot.art_no || '').trim();
          const isExpanded = expandedLotIds.includes(lot.id);
          const wsRate = Number(lot.wholesale_rate) || 0;
          const costPc = Number(lot.total_cost_per_pc) || 0;
          const margin = wsRate > 0 && costPc > 0 ? wsRate - costPc : null;
          const imgCount = Number(lot.image_count) || 0;

          return (
            <div
              key={lot.id}
              className={`transition-all ${
                deletingLotId === lot.id ? 'erp-deleting' : selectedIds.includes(lot.id) ? 'bg-indigo-50/50' : ''
              }`}
            >
              {/* Header Row */}
              <div
                onClick={() => toggleExpandLot(lot.id)}
                className="px-3.5 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/80"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(lot.id)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() =>
                      setSelectedIds((p) => (p.includes(lot.id) ? p.filter((x) => x !== lot.id) : [...p, lot.id]))
                    }
                    className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                  />
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-indigo-600 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <span
                    className={`px-2.5 py-1 rounded-lg text-white font-mono text-xs font-black shrink-0 shadow-xs ${
                      series === 'M' ? 'bg-emerald-700' : 'bg-slate-900'
                    }`}
                  >
                    {code}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-slate-900 truncate">{pName}</span>
                      {aNo ? (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[11px] font-black font-mono">
                          Art #{aNo}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditLotTarget(lot);
                            setElDate(lot.date || '');
                            setElProductName(pName);
                            setElProductDetails(lot.product_details || '');
                            setElArtNo('');
                            setElWholesale(String(wsRate || ''));
                            setElNotes(lot.notes || '');
                          }}
                          className="px-2 py-0.5 rounded-md border border-dashed border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          <Tag className="w-2.5 h-2.5" /> + Add Art #
                        </button>
                      )}
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-black shadow-xs">
                        Total: {lot.issued_qty} pcs
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          lot.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {lot.status === 'completed' ? 'Ready' : String(lot.current_stage || '').replace('_', ' ')}
                      </span>
                      {lot.split_label && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                          {lot.split_label}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>{lot.date}</span>
                      <span>
                        <b className="text-slate-900">{lot.issued_qty} pcs</b>
                        {lot.sizes ? ` · Sizes: ${lot.sizes}` : ''}
                      </span>
                      {wsRate > 0 && (
                        <span>
                          Wholesale: <b className="text-slate-800">₹{wsRate}</b>
                        </span>
                      )}
                      {(lot.total_fabric_returned_qty || 0) > 0 && (
                        <span className="text-emerald-700 font-bold">
                          Fab Ret: {lot.total_fabric_returned_qty}
                        </span>
                      )}
                      {lot.status === 'completed' && (
                        <span className={lot.total_shortage_qty > 0 ? 'text-rose-600 font-bold' : 'text-emerald-600 font-bold'}>
                          Packed {lot.final_packed_qty} · Short {lot.total_shortage_qty} ({lot.total_shortage_pct}%)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* HIGHLIGHTED COST PER PC BADGE */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-2 shrink-0"
                >
                  <div className="px-3 py-1.5 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-700 text-white shadow-sm text-right min-w-[104px]">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-indigo-100 leading-none">
                      Cost / Pc
                    </div>
                    <div className="text-base sm:text-lg font-black leading-tight mt-0.5">
                      ₹{costPc.toFixed(2)}
                    </div>
                    {margin !== null && (
                      <div className={`text-[9px] font-bold leading-none mt-0.5 ${margin >= 0 ? 'text-emerald-300' : 'text-rose-200'}`}>
                        {margin >= 0 ? `+₹${margin.toFixed(0)} margin` : `-₹${Math.abs(margin).toFixed(0)} loss`}
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Toolbar */}
                <div className="flex items-center gap-1.5 flex-wrap shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => openPhotoGallery(lot)}
                    title="Sample Photos"
                    className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
                      imgCount > 0
                        ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" /> {imgCount > 0 ? imgCount : 'Photos'}
                  </button>
                  <button
                    onClick={() => openFabricReturnModal(lot)}
                    title="Fabric Issue / Master Return"
                    className="px-2 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Fabric
                  </button>
                  <button
                    onClick={() => openEditOpsModal(lot)}
                    title="Edit Operations"
                    className="px-2 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 flex items-center gap-1"
                  >
                    <SlidersHorizontal className="w-3 h-3" /> Ops
                  </button>
                  <button
                    onClick={() => {
                      const existing = Array.isArray(lot.materials_used) ? lot.materials_used : [];
                      setAddMatLot(lot);
                      setExtraMatRows(
                        existing.length > 0
                          ? existing.map((m) => ({ material_id: m.material_id, qty: String(m.qty) }))
                          : inStockMaterials[0]
                            ? [{ material_id: inStockMaterials[0].id, qty: '' }]
                            : []
                      );
                    }}
                    title="Raw Materials"
                    className="p-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  >
                    <Box className="w-3.5 h-3.5" />
                  </button>
                  {lot.status !== 'completed' && lot.issued_qty > 1 && (
                    <button
                      onClick={() => {
                        setSplitTarget(lot);
                        setSplitQty(String(Math.floor(lot.issued_qty / 2)));
                        setSplitNotes('');
                      }}
                      title="Split Lot"
                      className="p-1.5 rounded-lg border border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setEditLotTarget(lot);
                      setElTab('basic');
                      setElDate(lot.date || '');
                      setElProductName(pName);
                      setElProductDetails(lot.product_details || '');
                      setElArtNo(aNo);
                      setElWholesale(String(wsRate || ''));
                      setElBarcode(lot.barcode || '');
                      setElSizes(lot.sizes || '');
                      setElNotes(lot.notes || '');
                      setElItems(
                        Array.isArray(lot.items) && lot.items.length > 0
                          ? lot.items.map((r, i) => ({
                              id: r.id || `ROW-${i + 1}`,
                              qty: String(r.qty || ''),
                              color: r.color || '',
                              size: r.size || 'STD',
                              worker_id: r.worker_id || '',
                              rate_per_pc: r.rate_per_pc !== undefined ? String(r.rate_per_pc) : '',
                            }))
                          : [
                              {
                                id: 'ROW-1',
                                qty: String(lot.issued_qty || ''),
                                color: '',
                                size: lot.sizes || 'STD',
                                worker_id: lot.stages?.[0]?.worker_id || '',
                                rate_per_pc: lot.stages?.[0]?.rate_per_pc !== undefined ? String(lot.stages[0].rate_per_pc) : '',
                              },
                            ]
                      );
                      setElFabrics(
                        (lot.fabrics_used || []).map((f) => {
                          const master = fabrics.find((x) => x.id === f.fabric_id);
                          return {
                            mode: 'existing' as const,
                            vendor_name: master?.vendor_name || '',
                            fabric_id: f.fabric_id || '',
                            fabric_name: f.fabric_name || '',
                            unit: (['mtr', 'kg', 'yards'].includes(f.unit) ? f.unit : 'mtr') as 'mtr' | 'kg' | 'yards',
                            rate: f.rate !== undefined ? String(f.rate) : '',
                            color: '',
                            issued_qty: String(f.issued_qty ?? f.qty ?? ''),
                            returned_qty: String(f.returned_qty ?? 0),
                          };
                        })
                      );
                      setElMaterials(
                        (lot.materials_used || []).map((m) => ({
                          material_id: m.material_id || '',
                          qty: String(m.qty ?? ''),
                          rate: m.rate !== undefined ? String(m.rate) : '',
                        }))
                      );
                      setElOps(
                        Array.isArray(lot.stages) && lot.stages.length > 0
                          ? lot.stages.map((s) => s.stage)
                          : DEFAULT_OPS
                      );
                    }}
                    title="Edit Full Lot (All Fields)"
                    className="p-1.5 rounded-lg border text-indigo-600 hover:bg-indigo-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setPrintLot(lot);
                      setPrintSizeFilter('ALL');
                      setPrintCopies(1);
                    }}
                    title="Print Size-wise Barcodes"
                    className="p-1.5 rounded-lg border bg-slate-900 text-white hover:bg-slate-800"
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

              {/* Expanded Details */}
              {isExpanded && (
                <div className="px-4 sm:px-5 pb-4 pt-3 bg-slate-50/70 border-t border-slate-200/70 space-y-3.5">
                  {/* Prominent Cost Breakdown Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div className="p-3 rounded-xl bg-slate-900 text-white">
                      <div className="text-[10px] font-bold uppercase text-slate-300">Total Cost / Pc</div>
                      <div className="text-xl font-black text-emerald-400">₹{costPc.toFixed(2)}</div>
                      {wsRate > 0 && <div className="text-[10px] text-slate-300">Wholesale ₹{wsRate}</div>}
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-indigo-200">
                      <div className="text-[10px] font-bold uppercase text-indigo-600">Fabric Cost / Pc</div>
                      <div className="text-base font-black text-slate-900">₹{(lot.fabric_cost_per_pc || 0).toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500">{lot.fabric_per_pc || 0} / pc consumed</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-amber-200">
                      <div className="text-[10px] font-bold uppercase text-amber-700">Raw Material / Pc</div>
                      <div className="text-base font-black text-slate-900">₹{(lot.material_cost_per_pc || 0).toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500">{(lot.materials_used || []).length} item(s)</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-emerald-200">
                      <div className="text-[10px] font-bold uppercase text-emerald-700">Labour Cost / Pc</div>
                      <div className="text-base font-black text-slate-900">₹{(lot.labour_cost_per_pc || 0).toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500">Completed stages</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-rose-200">
                      <div className="text-[10px] font-bold uppercase text-rose-600">Shortage Impact</div>
                      <div className="text-base font-black text-rose-600">
                        +₹{(lot.shortage_cost_per_pc || 0).toFixed(2)}/pc
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Loss ₹{Number(lot.shortage_loss_amount || 0).toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  {/* Fabric Issue / Return / Consumed Table */}
                  <div className="rounded-xl border border-indigo-200 bg-white overflow-hidden">
                    <div className="px-3 py-2 bg-indigo-50/70 border-b border-indigo-100 flex items-center justify-between text-[11px]">
                      <span className="font-black text-indigo-950">Fabric Issue &amp; Master Return Summary</span>
                      <button
                        type="button"
                        onClick={() => openFabricReturnModal(lot)}
                        className="font-bold text-indigo-700 hover:underline flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" /> Edit Issue / Return
                      </button>
                    </div>
                    {(lot.fabrics_used || []).length === 0 ? (
                      <div className="px-3 py-2.5 text-[11px] text-slate-400">No fabric attached yet.</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                              <th className="px-3 py-1.5 text-left">Fabric</th>
                              <th className="px-3 py-1.5 text-right">Issued</th>
                              <th className="px-3 py-1.5 text-right">Returned</th>
                              <th className="px-3 py-1.5 text-right">Consumed (Auto)</th>
                              <th className="px-3 py-1.5 text-right">Rate</th>
                              <th className="px-3 py-1.5 text-right">Cost</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(lot.fabrics_used || []).map((raw, i) => {
                              const f = normalizeFabricUsage(raw);
                              return (
                                <tr key={i}>
                                  <td className="px-3 py-1.5 font-bold text-slate-800">{f.fabric_name}</td>
                                  <td className="px-3 py-1.5 text-right">{f.issued_qty} {f.unit}</td>
                                  <td className="px-3 py-1.5 text-right text-emerald-700 font-bold">
                                    {f.returned_qty > 0 ? `-${f.returned_qty} ${f.unit}` : '0'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right font-black text-indigo-700">
                                    {f.consumed_qty} {f.unit}
                                  </td>
                                  <td className="px-3 py-1.5 text-right">₹{f.rate}</td>
                                  <td className="px-3 py-1.5 text-right font-black">₹{f.cost.toLocaleString('en-IN')}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Size / Color Ledger Rows */}
                  {Array.isArray(lot.items) && lot.items.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="px-3 py-2 bg-slate-100 border-b text-[11px] font-black text-slate-800">
                        Lot Register Rows ({lot.items.length} rows · Total {lot.issued_qty} pcs)
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                              <th className="px-3 py-1.5 text-right">Pcs</th>
                              <th className="px-3 py-1.5 text-left">Color</th>
                              <th className="px-3 py-1.5 text-left">Size</th>
                              <th className="px-3 py-1.5 text-left">Initial Worker</th>
                              <th className="px-3 py-1.5 text-right">Rate</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {lot.items.map((r, i) => (
                              <tr key={r.id || i}>
                                <td className="px-3 py-1.5 text-right font-black text-slate-900">{r.qty}</td>
                                <td className="px-3 py-1.5 font-semibold text-slate-700">{r.color || '—'}</td>
                                <td className="px-3 py-1.5 font-bold text-indigo-700">{r.size}</td>
                                <td className="px-3 py-1.5 text-slate-700">{r.worker_name || '—'}</td>
                                <td className="px-3 py-1.5 text-right">{r.rate_per_pc ? `₹${r.rate_per_pc}` : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Raw Materials Chips */}
                  {Array.isArray(lot.materials_used) && lot.materials_used.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {lot.materials_used.map((m, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold">
                          {m.category}: {m.item_name} ({m.qty} {m.unit})
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Size-wise Barcodes Quick Strip */}
                  {Array.isArray(lot.size_barcodes) && lot.size_barcodes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="font-black text-slate-500 uppercase mr-1">Barcodes:</span>
                      {lot.size_barcodes.map((sb) => (
                        <span key={sb.barcode} className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono font-bold">
                          {sb.size}: {sb.barcode}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Operations Pipeline */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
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
                          <div className="flex items-center justify-between text-[9px] font-black uppercase gap-1">
                            <span className="truncate">{idx + 1}. {st.label}</span>
                            {st.status === 'completed' && <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />}
                            {isLocked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                          </div>
                          <div className="text-[11px] font-bold mt-1 truncate">
                            {st.status === 'skipped' ? 'Skipped' : isLocked ? 'Locked' : st.worker_name || 'Assign'}
                          </div>
                          <div className="text-[10px] mt-0.5">
                            {st.status === 'completed' ? (
                              <span>
                                {st.input_qty}→<b>{st.output_qty}</b>
                                {st.shortage_qty > 0 && (
                                  <span className="text-rose-600 font-bold"> (-{st.shortage_qty})</span>
                                )}
                              </span>
                            ) : st.status === 'in_progress' ? (
                              <span className="text-indigo-700 font-bold">{st.input_qty} pcs</span>
                            ) : (
                              <span>{st.optional ? 'Optional' : 'Pending'}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {(lot.product_details || lot.notes) && (
                    <div className="text-[11px] text-slate-600 flex flex-wrap gap-3">
                      {lot.product_details && <span>Details: <b>{lot.product_details}</b></span>}
                      {lot.notes && <span>Notes: <b>{lot.notes}</b></span>}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filteredLots.length === 0 && (
          <div className="p-10 text-center text-xs text-slate-400 space-y-2">
            <div>No production lots match your filter.</div>
            <button onClick={() => openIssueModal('L')} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Issue First Lot
            </button>
          </div>
        )}
      </div>

      {filteredLots.length > visibleCount && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 50)}
            className="px-5 py-2.5 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-indigo-600"
          >
            Load More Lots ({visibleLots.length} of {filteredLots.length})
          </button>
        </div>
      )}

      {/* ISSUE NEW PRODUCTION LOT MODAL */}
      {showIssueModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <Scissors className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-black">Issue New Production Lot</span>
                <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-black ${issueSeries === 'M' ? 'bg-emerald-600' : 'bg-indigo-600'}`}>
                  {getNextCodeForSeries(issueSeries)}
                </span>
              </div>
              <button onClick={() => setShowIssueModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>

            <form onSubmit={handleIssueLot} className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs">
              {/* Series Switch + Date + Product + Art No + Wholesale */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div className="col-span-2 sm:col-span-2">
                  <label className="font-bold block mb-1">Lot Series *</label>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border">
                    {(['L', 'M'] as LotSeries[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setIssueSeries(s)}
                        className={`py-1.5 rounded-lg font-black text-xs transition ${
                          issueSeries === s
                            ? s === 'M'
                              ? 'bg-emerald-600 text-white shadow'
                              : 'bg-indigo-600 text-white shadow'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {s}-Series ({getNextCodeForSeries(s)})
                      </button>
                    ))}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <label className="font-bold block mb-1">Issue Date *</label>
                  <input type="date" required value={lotDate} onChange={(e) => setLotDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-bold" />
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <label className="font-bold block mb-1">Wholesale Rate (₹/pc)</label>
                  <input type="number" step="any" min={0} value={wholesaleRate} onChange={(e) => setWholesaleRate(e.target.value)} placeholder="Optional" className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold block mb-1">Product Name *</label>
                  <input required value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="e.g. Cargo Lower / Cotton Hoodie / Trackpant" className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
                <div>
                  <label className="font-bold block mb-1">Art Number <span className="text-slate-400 font-normal">(Optional)</span></label>
                  <input list="erp-artno-list" value={artNo} onChange={(e) => setArtNo(e.target.value)} placeholder="Can add later too" className="w-full px-3 py-2 rounded-xl border font-mono font-bold" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={productDetails} onChange={(e) => setProductDetails(e.target.value)} placeholder="Product details (GSM, fit, pattern — optional)" className="w-full px-3 py-2 rounded-xl border" />
                <input value={lotNotes} onChange={(e) => setLotNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />
              </div>

              {/* Editable Operations Checklist (incl. Fabrication & Sticker) */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-800">Operations for this Lot (Click to toggle)</span>
                  <span className="text-[10px] text-slate-500 font-semibold">{issueOps.length} selected</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STAGE_DEFINITIONS.map((def) => {
                    const active = issueOps.includes(def.key);
                    return (
                      <button
                        key={def.key}
                        type="button"
                        onClick={() => toggleIssueOp(def.key)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                          active
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-slate-300 text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        {active ? '✓ ' : ''}{def.label}
                        {def.optional ? <span className="opacity-70 text-[9px] ml-1">(Opt)</span> : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Register-Style Size / Color / Worker Rows */}
              <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black text-emerald-950">Size / Color / Worker Breakdown</span>
                    <span className="text-[10px] text-emerald-800 ml-2">(Matches your notebook register · Total: <b>{previewTotalPcs} pcs</b>)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setLedgerRows((p) => {
                        const last = p[p.length - 1];
                        return [
                          ...p,
                          {
                            id: `ROW-${Date.now()}-${p.length + 1}`,
                            qty: last?.qty || '',
                            color: '',
                            size: last?.size || '',
                            worker_id: last?.worker_id || '',
                            rate_per_pc: last?.rate_per_pc || '',
                          },
                        ];
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
                  >
                    + Add Row
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="hidden sm:grid grid-cols-12 gap-1.5 text-[10px] font-black uppercase text-emerald-900 px-1">
                    <span className="col-span-2">Size *</span>
                    <span className="col-span-2">Pcs *</span>
                    <span className="col-span-3">Color</span>
                    <span className="col-span-3">{firstActiveStageDef.roleLabel}</span>
                    <span className="col-span-1">₹/pc</span>
                    <span className="col-span-1"></span>
                  </div>
                  {ledgerRows.map((row, idx) => (
                    <div key={row.id} className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 sm:p-1.5 rounded-xl border border-emerald-200/80">
                      <input
                        list="erp-size-list"
                        value={row.size}
                        onChange={(e) => setLedgerRows((p) => p.map((r, i) => (i === idx ? { ...r, size: e.target.value } : r)))}
                        placeholder="e.g. 26/30"
                        className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg border font-bold text-indigo-700"
                      />
                      <input
                        type="number"
                        min={1}
                        required
                        value={row.qty}
                        onChange={(e) => setLedgerRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Pcs"
                        className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg border font-black text-slate-900"
                      />
                      <input
                        list="erp-color-list"
                        value={row.color}
                        onChange={(e) => setLedgerRows((p) => p.map((r, i) => (i === idx ? { ...r, color: e.target.value } : r)))}
                        placeholder="Color"
                        className="col-span-4 sm:col-span-3 px-2 py-1.5 rounded-lg border font-semibold"
                      />
                      <select
                        value={row.worker_id}
                        onChange={(e) => {
                          const w = workers.find((x) => x.id === e.target.value);
                          setLedgerRows((p) =>
                            p.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    worker_id: e.target.value,
                                    rate_per_pc: r.rate_per_pc || (w?.default_rate ? String(w.default_rate) : ''),
                                  }
                                : r
                            )
                          );
                        }}
                        className="col-span-7 sm:col-span-3 px-2 py-1.5 rounded-lg border bg-white font-bold"
                      >
                        <option value="">— Worker —</option>
                        {issueWorkerOptions.map((w) => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={row.rate_per_pc}
                        onChange={(e) => setLedgerRows((p) => p.map((r, i) => (i === idx ? { ...r, rate_per_pc: e.target.value } : r)))}
                        placeholder="₹"
                        className="col-span-4 sm:col-span-1 px-1.5 py-1.5 rounded-lg border font-bold"
                      />
                      <button
                        type="button"
                        disabled={ledgerRows.length === 1}
                        onClick={() => setLedgerRows((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-rose-600 disabled:opacity-30 font-black text-center"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-700 text-white shadow-sm">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold uppercase tracking-wide text-emerald-100">Lot Total Breakdown:</span>
                    {ledgerRows
                      .filter((r) => Number(r.qty) > 0)
                      .map((r, i) => (
                        <span key={r.id || i} className="px-2 py-0.5 rounded-md bg-white/15 font-bold">
                          {r.size || 'STD'}: {Number(r.qty)} pcs
                        </span>
                      ))}
                  </div>
                  <div className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-black text-sm tracking-tight shadow">
                    Total: {previewTotalPcs} pcs
                  </div>
                </div>

                {previewBarcodes.length > 0 && previewTotalPcs > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                    <span className="font-bold text-emerald-900">Auto Lot+Size Barcodes:</span>
                    {previewBarcodes.map((sb) => (
                      <span key={sb.barcode} className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-bold">
                        {sb.size} → {sb.barcode}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Fabric Issue + Master Return + Inline Create Fabric (Negative Stock Allowed!) */}
              <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black text-indigo-950">Fabric Issue &amp; Return</span>
                    <span className="text-[10px] text-indigo-700 ml-2">(Minus stock allowed · Create new fabric right here!)</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFabRows((p) => [
                          ...p,
                          { mode: 'existing', fabric_id: '', fabric_name: '', unit: 'mtr', rate: '', color: '', issued_qty: '', returned_qty: '0' },
                        ])
                      }
                      className="text-[11px] font-bold text-indigo-700 hover:underline"
                    >
                      + From List
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFabRows((p) => [
                          ...p,
                          { mode: 'new', fabric_id: '', fabric_name: '', unit: 'mtr', rate: '', color: '', issued_qty: '', returned_qty: '0' },
                        ])
                      }
                      className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[11px] font-bold"
                    >
                      + New Fabric
                    </button>
                  </div>
                </div>

                {fabRows.map((row, idx) => {
                  const selectedFab = fabrics.find((x) => x.id === row.fabric_id);
                  const iss = Number(row.issued_qty) || 0;
                  const ret = Math.min(iss, Math.max(0, Number(row.returned_qty) || 0));
                  const cons = Math.max(0, iss - ret);
                  const projectedStock = selectedFab ? Number(selectedFab.remaining_qty) - cons : -cons;
                  return (
                    <div key={idx} className="p-2 rounded-xl bg-white border border-indigo-200/80 space-y-2">
                      <div className="grid grid-cols-12 gap-2 items-center">
                        {row.mode === 'new' ? (
                          <>
                            <input
                              value={row.fabric_name}
                              onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, fabric_name: e.target.value } : r)))}
                              placeholder="New Fabric Name (auto-creates)"
                              className="col-span-6 sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-indigo-400 bg-indigo-50/40 font-bold"
                            />
                            <select
                              value={row.unit}
                              onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, unit: e.target.value as any } : r)))}
                              className="col-span-3 sm:col-span-2 px-2 py-1.5 rounded-lg border bg-white font-bold"
                            >
                              <option value="mtr">mtr</option>
                              <option value="kg">kg</option>
                              <option value="yards">yards</option>
                            </select>
                            <input
                              value={row.color}
                              onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, color: e.target.value } : r)))}
                              placeholder="Color"
                              className="col-span-2 sm:col-span-3 px-2 py-1.5 rounded-lg border"
                            />
                            <button
                              type="button"
                              onClick={() => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, mode: 'existing', fabric_name: '' } : r)))}
                              className="col-span-1 text-[10px] font-bold text-slate-500 underline"
                            >
                              List
                            </button>
                          </>
                        ) : (
                          <div className="col-span-11 sm:col-span-10 flex flex-wrap sm:flex-nowrap gap-2 items-center">
                            <select
                              value={row.vendor_name || ''}
                              onChange={(e) => {
                                const vn = e.target.value;
                                const list = getFabricsForVendor(vn);
                                const first = vn ? list[0] : undefined;
                                setFabRows((p) =>
                                  p.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          vendor_name: vn,
                                          fabric_id: first?.id || '',
                                          fabric_name: first?.fabric_name || '',
                                          unit: (['mtr', 'kg', 'yards'].includes(first?.unit || '') ? first!.unit : r.unit) as 'mtr' | 'kg' | 'yards',
                                          rate: first ? String(first.rate || 0) : '',
                                        }
                                      : r
                                  )
                                );
                              }}
                              className="w-full sm:w-44 px-2.5 py-1.5 rounded-lg border bg-white font-semibold shrink-0"
                            >
                              <option value="">All Vendors</option>
                              {fabricVendorOptions.map((v) => (
                                <option key={v.key} value={v.name}>{v.name}</option>
                              ))}
                            </select>
                            <select
                              value={row.fabric_id}
                              onChange={(e) => {
                                const f = fabrics.find((x) => x.id === e.target.value);
                                setFabRows((p) =>
                                  p.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          fabric_id: e.target.value,
                                          fabric_name: f?.fabric_name || '',
                                          vendor_name: f?.vendor_name || r.vendor_name,
                                          rate: f ? String(f.rate || 0) : r.rate,
                                        }
                                      : r
                                  )
                                );
                              }}
                              className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                            >
                              <option value="">— Select Fabric —</option>
                              {getFabricsForVendor(row.vendor_name).map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.fabric_name}{!row.vendor_name && f.vendor_name ? ` [${f.vendor_name}]` : ''} ({f.remaining_qty} {f.unit} {f.remaining_qty < 0 ? 'MINUS' : 'left'} · ₹{f.rate})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, mode: 'new', fabric_id: '' } : r)))}
                              className="px-2 py-1.5 rounded-lg border border-indigo-300 text-indigo-700 font-bold text-[10px] shrink-0"
                            >
                              + New
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setFabRows((p) => p.filter((_, i) => i !== idx))}
                          className="col-span-1 text-rose-600 font-black text-center"
                        >
                          ×
                        </button>
                      </div>

                      <div className="grid grid-cols-4 gap-2 items-end">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500">Issued</label>
                          <input type="number" step="any" min={0} value={row.issued_qty} onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, issued_qty: e.target.value } : r)))} placeholder="0" className="w-full px-2 py-1.5 rounded-lg border font-bold" />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-emerald-700">Returned</label>
                          <input type="number" step="any" min={0} value={row.returned_qty} onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, returned_qty: e.target.value } : r)))} placeholder="0" className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 font-bold text-emerald-700" />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-indigo-700">Consumed (Auto)</label>
                          <div className="px-2 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 font-black text-indigo-900">
                            {cons.toFixed(2)} {row.mode === 'new' ? row.unit : selectedFab?.unit || ''}
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500">Rate (₹)</label>
                          <input type="number" step="any" min={0} value={row.rate} onChange={(e) => setFabRows((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))} placeholder="0" className="w-full px-2 py-1.5 rounded-lg border font-bold" />
                        </div>
                      </div>
                      {cons > 0 && projectedStock < 0 && (
                        <div className="text-[10px] font-bold text-amber-700 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Stock will go minus ({projectedStock.toFixed(2)} {row.mode === 'new' ? row.unit : selectedFab?.unit}) — allowed!
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Raw Materials */}
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-950">Raw Materials (Optional — Box, Button, Zip, Label)</span>
                  <button
                    type="button"
                    onClick={() => setMatRows((p) => [...p, { material_id: materials[0]?.id || '', qty: '' }])}
                    className="text-[11px] font-bold text-amber-800 hover:underline"
                  >
                    + Add Material
                  </button>
                </div>
                {matRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <select
                      value={row.material_id}
                      onChange={(e) => setMatRows((p) => p.map((r, i) => (i === idx ? { ...r, material_id: e.target.value } : r)))}
                      className="col-span-7 px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                    >
                      <option value="">— Select Material —</option>
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>{m.category}: {m.item_name} ({m.remaining_qty} {m.unit} · ₹{m.rate})</option>
                      ))}
                    </select>
                    <input type="number" step="any" min={0} value={row.qty} onChange={(e) => setMatRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} placeholder="Qty" className="col-span-4 px-2 py-1.5 rounded-lg border bg-white font-bold" />
                    <button type="button" onClick={() => setMatRows((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-rose-600 font-black">×</button>
                  </div>
                ))}
              </div>

              {/* Prominent Live Cost/Pc Preview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3.5 rounded-xl bg-slate-900 text-white text-center">
                <div>
                  <div className="text-[10px] text-slate-400">Total Pcs</div>
                  <div className="font-black text-lg">{previewTotalPcs}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Fabric / Pc</div>
                  <div className="font-black text-base">{(previewFabConsumed / previewQty).toFixed(3)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Fabric Cost / Pc</div>
                  <div className="font-black text-base text-sky-300">₹{(previewFabCost / previewQty).toFixed(2)}</div>
                </div>
                <div className="rounded-lg bg-indigo-600/80 py-1 px-2">
                  <div className="text-[10px] text-indigo-100 uppercase font-bold">Est. Cost / Pc</div>
                  <div className="font-black text-lg text-emerald-300">₹{previewCostPerPc.toFixed(2)}</div>
                </div>
              </div>

              <div className="flex gap-2">
                <button type="button" onClick={() => setShowIssueModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 disabled:opacity-50 text-white font-black">
                  {saving
                    ? 'Issuing Lot…'
                    : nextActiveStageDef
                      ? `Issue ${getNextCodeForSeries(issueSeries)} (${firstActiveStageDef.label} Done → Unlock ${nextActiveStageDef.label})`
                      : `Issue & Complete ${getNextCodeForSeries(issueSeries)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STAGE ADVANCE / COMPLETE / SKIP MODAL (Auto carries forward Color/Size rows + per-row rate!) */}
      {stageTarget && (() => {
        const { lot, stage } = stageTarget;
        const lotCode = getLotCode(lot);
        const stageWorkers = workers.filter((w) => w.stage === stage.stage);
        const workerOpts = stageWorkers.length > 0 ? stageWorkers : workers;
        const stIdx = lot.stages.findIndex((x) => x.stage === stage.stage);
        let stageMaxQty = Number(lot.issued_qty) || 0;
        for (let i = stIdx - 1; i >= 0; i--) {
          if (lot.stages[i].status === 'completed' || lot.stages[i].status === 'skipped') {
            stageMaxQty = Number(lot.stages[i].output_qty) || 0;
            break;
          }
        }
        const outQ = stRows.length > 0
          ? stRows.reduce((s, r) => s + (Number(r.output_qty) || 0), 0)
          : Number(stOutputQty) || 0;
        const shortQ = Math.max(0, stageMaxQty - outQ);
        const shortPct = stageMaxQty > 0 ? ((shortQ / stageMaxQty) * 100).toFixed(2) : '0.00';
        const totalWage = stRows.reduce((s, r) => s + (Number(r.output_qty) || 0) * (Number(r.rate_per_pc) || 0), 0);
        const exceedsLimit = outQ > stageMaxQty;
        const missingWorker = stRows.length > 0 ? stRows.some((r) => !r.worker_id) : !stWorkerId;

        return (
          <div className="fixed inset-0 z-[230] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
            <div className={`w-full ${stRows.length > 0 ? 'max-w-3xl' : 'max-w-md'} rounded-2xl bg-white shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col`}>
              <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
                <div>
                  <div className="text-sm font-black">Lot {lotCode} — {stage.label}</div>
                  <div className="text-[11px] text-indigo-300">
                    {getLotDisplayProductName(lot)}{lot.art_no ? ` · Art #${lot.art_no}` : ''} · {stage.optional ? 'Optional' : 'Required'}
                  </div>
                </div>
                <button onClick={() => setStageTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>

              <div className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-600" />
                    {stRows.length > 0 ? `Size / Color Rows (${stRows.length}) — Rates can differ per size` : `Single Worker`}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                      Limit: {stageMaxQty} pcs
                    </span>
                    {stRows.length === 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setStRows([
                            { row_id: `ROW-${Date.now()}`, worker_id: stWorkerId, color: '', size: '', input_qty: String(stageMaxQty), output_qty: String(stageMaxQty), rate_per_pc: stRate },
                          ])
                        }
                        className="text-[11px] font-bold text-indigo-600 hover:underline"
                      >
                        + Multi-Row / Sizes
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setStRows([])}
                        className="text-[11px] font-bold text-slate-500 hover:underline"
                      >
                        Single Worker Mode
                      </button>
                    )}
                  </div>
                </div>

                {stRows.length > 0 ? (
                  <div className="space-y-2">
                    {/* Quick Bulk Rate Setter */}
                    <div className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-slate-50 border">
                      <span className="text-[10px] font-bold text-slate-600">Same rate for all rows?</span>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={bulkRate}
                        onChange={(e) => setBulkRate(e.target.value)}
                        placeholder="₹/pc"
                        className="w-20 px-2 py-1 rounded-lg border bg-white font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (bulkRate === '') return;
                          setStRows((p) => p.map((r) => ({ ...r, rate_per_pc: bulkRate })));
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 text-white text-[10px] font-bold"
                      >
                        Apply to All
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setStRows((p) => [
                            ...p,
                            { row_id: `ROW-${Date.now()}-${p.length + 1}`, worker_id: '', color: '', size: '', input_qty: '0', output_qty: '0', rate_per_pc: bulkRate },
                          ])
                        }
                        className="ml-auto text-[11px] font-bold text-indigo-700 hover:underline"
                      >
                        + Add Row
                      </button>
                    </div>

                    {stRows.map((row, idx) => (
                      <div key={row.row_id || idx} className="grid grid-cols-12 gap-1.5 items-center p-2 rounded-xl bg-slate-50 border">
                        <input
                          list="erp-color-list"
                          value={row.color}
                          onChange={(e) => setStRows((p) => p.map((r, i) => (i === idx ? { ...r, color: e.target.value } : r)))}
                          placeholder="Color"
                          className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg border bg-white"
                        />
                        <input
                          list="erp-size-list"
                          value={row.size}
                          onChange={(e) => setStRows((p) => p.map((r, i) => (i === idx ? { ...r, size: e.target.value } : r)))}
                          placeholder="Size"
                          className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg border bg-white font-bold text-indigo-700"
                        />
                        <select
                          value={row.worker_id}
                          onChange={(e) => {
                            const w = workers.find((x) => x.id === e.target.value);
                            setStRows((p) =>
                              p.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      worker_id: e.target.value,
                                      rate_per_pc: r.rate_per_pc || (w?.default_rate ? String(w.default_rate) : ''),
                                    }
                                  : r
                              )
                            );
                          }}
                          className="col-span-4 sm:col-span-3 px-2 py-1.5 rounded-lg border bg-white font-bold"
                        >
                          <option value="">— Worker —</option>
                          {workerOpts.map((w) => (
                            <option key={w.id} value={w.id}>{w.name}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={0}
                          value={row.output_qty}
                          onChange={(e) =>
                            setStRows((p) => p.map((r, i) => (i === idx ? { ...r, output_qty: e.target.value } : r)))
                          }
                          placeholder="Out"
                          title={`Input: ${row.input_qty} pcs`}
                          className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg border bg-white font-black text-emerald-700"
                        />
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={row.rate_per_pc}
                          onChange={(e) => setStRows((p) => p.map((r, i) => (i === idx ? { ...r, rate_per_pc: e.target.value } : r)))}
                          placeholder="₹/pc"
                          className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded-lg border bg-white font-bold"
                        />
                        <button
                          type="button"
                          disabled={stRows.length === 1}
                          onClick={() => setStRows((p) => p.filter((_, i) => i !== idx))}
                          className="col-span-4 sm:col-span-1 text-rose-600 disabled:opacity-30 font-black text-center"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between text-[11px] font-bold px-1">
                      <span>Output: <b className={exceedsLimit ? 'text-rose-600' : 'text-emerald-700'}>{outQ}/{stageMaxQty} pcs</b></span>
                      <span>Total Wages: <b className="text-indigo-700">₹{totalWage.toLocaleString('en-IN')}</b></span>
                    </div>
                  </div>
                ) : (
                  <>
                    <select
                      value={stWorkerId}
                      onChange={(e) => {
                        setStWorkerId(e.target.value);
                        const w = workers.find((x) => x.id === e.target.value);
                        if (w?.default_rate) setStRate(String(w.default_rate));
                      }}
                      className="w-full px-3 py-2 rounded-xl border bg-white font-bold"
                    >
                      <option value="">— Select {stage.label} Worker —</option>
                      {workerOpts.map((w) => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="font-semibold block mb-1 text-emerald-700">Output Qty (pcs)</label>
                        <input type="number" min={0} value={stOutputQty} onChange={(e) => setStOutputQty(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-black text-emerald-700" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">Rate (₹/pc)</label>
                        <input type="number" step="any" min={0} value={stRate} onChange={(e) => setStRate(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                      </div>
                    </div>
                  </>
                )}

                {missingWorker && (
                  <div className="p-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    Select a worker for every row before saving.
                  </div>
                )}
                {exceedsLimit && (
                  <div className="p-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-700 font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Output ({outQ}) exceeds available pieces ({stageMaxQty}).
                  </div>
                )}

                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                  <span className="font-semibold text-amber-900">Auto Shortage:</span>
                  <span className="font-black text-rose-600">{shortQ} pcs ({shortPct}%)</span>
                </div>

                <input value={stNotes} onChange={(e) => setStNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />

                <div className="flex flex-wrap gap-2 pt-1">
                  {stage.optional && (
                    <button type="button" disabled={saving} onClick={() => handleStageSubmit('skip')} className="px-3 py-2.5 rounded-xl border bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 flex items-center gap-1 disabled:opacity-40">
                      <SkipForward className="w-3.5 h-3.5" /> Skip
                    </button>
                  )}
                  <button type="button" disabled={saving || exceedsLimit || missingWorker} onClick={() => handleStageSubmit('assign')} className="flex-1 py-2.5 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-700 font-bold disabled:opacity-40">
                    Assign Only
                  </button>
                  <button type="button" disabled={saving || exceedsLimit || missingWorker} onClick={() => handleStageSubmit('complete')} className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-40">
                    Complete &amp; Move Next
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* FABRIC ISSUE / MASTER RETURN MODAL */}
      {fabReturnLot && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <span className="text-sm font-black flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-emerald-400" /> Fabric Issue &amp; Return — Lot {getLotCode(fabReturnLot)}
              </span>
              <button onClick={() => setFabReturnLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveFabricUsage} className="p-5 space-y-3 text-xs overflow-y-auto">
              <div className="text-[11px] text-slate-600">
                Returned fabric is <b>automatically added back to stock</b> and costing updates on <b>Consumed = Issued − Returned</b>.
              </div>
              {editFabRows.map((row, idx) => {
                const iss = Number(row.issued_qty) || 0;
                const ret = Number(row.returned_qty) || 0;
                const cons = Math.max(0, iss - ret);
                const selectedFab = fabrics.find((x) => x.id === row.fabric_id);
                return (
                  <div key={idx} className="p-3 rounded-xl bg-slate-50 border space-y-2">
                    <div className="flex items-center gap-2">
                      {row.mode === 'new' ? (
                        <>
                          <input
                            value={row.fabric_name}
                            onChange={(e) => setEditFabRows((p) => p.map((r, i) => (i === idx ? { ...r, fabric_name: e.target.value } : r)))}
                            placeholder="New Fabric Name"
                            className="flex-1 px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                          />
                          <select
                            value={row.unit}
                            onChange={(e) => setEditFabRows((p) => p.map((r, i) => (i === idx ? { ...r, unit: e.target.value as any } : r)))}
                            className="px-2 py-1.5 rounded-lg border bg-white font-bold"
                          >
                            <option value="mtr">mtr</option>
                            <option value="kg">kg</option>
                            <option value="yards">yards</option>
                          </select>
                        </>
                      ) : (
                        <>
                          <select
                            value={row.vendor_name || ''}
                            onChange={(e) => {
                              const vn = e.target.value;
                              const first = vn ? getFabricsForVendor(vn)[0] : undefined;
                              setEditFabRows((p) =>
                                p.map((r, i) =>
                                  i === idx
                                    ? { ...r, vendor_name: vn, fabric_id: first?.id || '', rate: first ? String(first.rate || 0) : '' }
                                    : r
                                )
                              );
                            }}
                            className="w-40 px-2 py-1.5 rounded-lg border bg-white font-semibold shrink-0"
                          >
                            <option value="">All Vendors</option>
                            {fabricVendorOptions.map((v) => (
                              <option key={v.key} value={v.name}>{v.name}</option>
                            ))}
                          </select>
                            <select
                              value={row.fabric_id}
                              onChange={(e) => {
                                const f = fabrics.find((x) => x.id === e.target.value);
                                setEditFabRows((p) =>
                                  p.map((r, i) =>
                                    i === idx
                                      ? { ...r, fabric_id: e.target.value, vendor_name: f?.vendor_name || r.vendor_name, rate: f ? String(f.rate || 0) : r.rate }
                                      : r
                                  )
                                );
                              }}
                              className="flex-1 px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                            >
                              <option value="">— Select Fabric —</option>
                              {getFabricsForVendor(row.vendor_name, row.fabric_id).map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.fabric_name}{!row.vendor_name && f.vendor_name ? ` [${f.vendor_name}]` : ''} ({f.remaining_qty} {f.unit} · ₹{f.rate})
                                </option>
                              ))}
                            </select>
                        </>
                      )}
                      <button type="button" onClick={() => setEditFabRows((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 font-black px-2">×</button>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500">Issued</label>
                        <input type="number" step="any" min={0} value={row.issued_qty} onChange={(e) => setEditFabRows((p) => p.map((r, i) => (i === idx ? { ...r, issued_qty: e.target.value } : r)))} className="w-full px-2 py-1.5 rounded-lg border bg-white font-bold" />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-emerald-700">Returned</label>
                        <input type="number" step="any" min={0} max={iss} value={row.returned_qty} onChange={(e) => setEditFabRows((p) => p.map((r, i) => (i === idx ? { ...r, returned_qty: e.target.value } : r)))} className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 bg-white font-bold text-emerald-700" />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-indigo-700">Consumed</label>
                        <div className="px-2 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 font-black text-indigo-900">
                          {cons.toFixed(2)} {row.mode === 'new' ? row.unit : selectedFab?.unit || ''}
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500">Rate (₹)</label>
                        <input type="number" step="any" min={0} value={row.rate} onChange={(e) => setEditFabRows((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))} className="w-full px-2 py-1.5 rounded-lg border bg-white font-bold" />
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditFabRows((p) => [...p, { mode: 'existing', fabric_id: '', fabric_name: '', unit: 'mtr', rate: '', color: '', issued_qty: '', returned_qty: '0' }])}
                  className="text-xs font-bold text-indigo-700 hover:underline"
                >
                  + Add Existing Fabric
                </button>
                <button
                  type="button"
                  onClick={() => setEditFabRows((p) => [...p, { mode: 'new', fabric_id: '', fabric_name: '', unit: 'mtr', rate: '', color: '', issued_qty: '', returned_qty: '0' }])}
                  className="text-xs font-bold text-emerald-700 hover:underline"
                >
                  + Add New Fabric
                </button>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setFabReturnLot(null)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50">
                  {saving ? 'Saving…' : 'Save & Recalculate Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT OPERATIONS MODAL */}
      {editOpsLot && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-black">Edit Operations — Lot {getLotCode(editOpsLot)}</span>
              <button onClick={() => setEditOpsLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveOps} className="p-5 space-y-3 text-xs">
              <p className="text-[11px] text-slate-500">
                Completed stages are locked so worker wages are never lost. Toggle any upcoming/optional stages below.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {STAGE_DEFINITIONS.map((def) => {
                  const st = (editOpsLot.stages || []).find((x) => x.stage === def.key);
                  const isLockedCompleted = st?.status === 'completed';
                  const checked = editOpsSelected.includes(def.key) || isLockedCompleted;
                  return (
                    <button
                      key={def.key}
                      type="button"
                      disabled={isLockedCompleted}
                      onClick={() =>
                        setEditOpsSelected((prev) =>
                          prev.includes(def.key) ? prev.filter((k) => k !== def.key) : [...prev, def.key]
                        )
                      }
                      className={`px-3 py-2 rounded-xl border text-left font-bold flex items-center justify-between transition ${
                        isLockedCompleted
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900 opacity-80 cursor-not-allowed'
                          : checked
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <span>{def.label}</span>
                      {isLockedCompleted && <Lock className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setEditOpsLot(null)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold">
                  Save Operations
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL EDIT LOT MODAL (Every single field editable anytime) */}
      {editLotTarget && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <div>
                <div className="text-sm font-black">Edit Full Lot — {getLotCode(editLotTarget)}</div>
                <div className="text-[11px] text-indigo-300">Edit any detail, optional field, sizes, fabrics, materials, or operations</div>
              </div>
              <button type="button" onClick={() => setEditLotTarget(null)}><X className="w-4 h-4 text-slate-400 hover:text-white" /></button>
            </div>

            <div className="px-4 py-2.5 bg-slate-100 border-b flex flex-wrap gap-1.5 shrink-0">
              {([
                ['basic', '1. Basic Details'],
                ['items', `2. Sizes / Qty (${elItems.length})`],
                ['fabrics', `3. Fabrics (${elFabrics.length})`],
                ['materials', `4. Raw Materials (${elMaterials.length})`],
                ['ops', `5. Operations (${elOps.length})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setElTab(key)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition ${
                    elTab === key ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveEditLot} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {elTab === 'basic' && (
                <div className="space-y-3">
                  <div>
                    <label className="font-bold block mb-1">Product Name *</label>
                    <input required value={elProductName} onChange={(e) => setElProductName(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="font-bold block mb-1">Art Number (Non-unique)</label>
                      <input list="erp-artno-list" value={elArtNo} onChange={(e) => setElArtNo(e.target.value)} placeholder="e.g. 102" className="w-full px-3 py-2 rounded-xl border font-mono font-bold" />
                    </div>
                    <div>
                      <label className="font-bold block mb-1">Wholesale Rate (₹/pc)</label>
                      <input type="number" step="any" min={0} value={elWholesale} onChange={(e) => setElWholesale(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                    </div>
                    <div>
                      <label className="font-bold block mb-1">Issue Date</label>
                      <input type="date" value={elDate} onChange={(e) => setElDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-bold block mb-1">Sizes Summary</label>
                      <input value={elSizes} onChange={(e) => setElSizes(e.target.value)} placeholder="e.g. M / L / XL" className="w-full px-3 py-2 rounded-xl border" />
                    </div>
                    <div>
                      <label className="font-bold block mb-1">Barcode</label>
                      <input value={elBarcode} onChange={(e) => setElBarcode(e.target.value)} placeholder="Auto / custom barcode" className="w-full px-3 py-2 rounded-xl border font-mono" />
                    </div>
                  </div>
                  <div>
                    <label className="font-bold block mb-1">Product Details</label>
                    <input value={elProductDetails} onChange={(e) => setElProductDetails(e.target.value)} placeholder="Fabric type, GSM, fit, pattern…" className="w-full px-3 py-2 rounded-xl border" />
                  </div>
                  <div>
                    <label className="font-bold block mb-1">Notes</label>
                    <textarea rows={2} value={elNotes} onChange={(e) => setElNotes(e.target.value)} placeholder="Optional notes or remarks…" className="w-full px-3 py-2 rounded-xl border resize-none" />
                  </div>
                </div>
              )}

              {elTab === 'items' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Size / Color / Qty / Karigar Rows</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-black">
                      Total: {elItems.reduce((s, r) => s + (Number(r.qty) || 0), 0)} pcs
                    </span>
                  </div>
                  {elItems.map((row, idx) => (
                    <div key={row.id || idx} className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 border">
                      <input
                        value={row.size}
                        onChange={(e) => setElItems((p) => p.map((r, i) => (i === idx ? { ...r, size: e.target.value } : r)))}
                        placeholder="Size"
                        className="col-span-2 px-2 py-1.5 rounded-lg border bg-white font-mono font-bold text-indigo-700"
                      />
                      <input
                        type="number"
                        min={1}
                        required
                        value={row.qty}
                        onChange={(e) => setElItems((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Pcs"
                        className="col-span-2 px-2 py-1.5 rounded-lg border bg-white font-bold"
                      />
                      <input
                        value={row.color}
                        onChange={(e) => setElItems((p) => p.map((r, i) => (i === idx ? { ...r, color: e.target.value } : r)))}
                        placeholder="Color"
                        className="col-span-3 px-2 py-1.5 rounded-lg border bg-white"
                      />
                      <select
                        value={row.worker_id}
                        onChange={(e) => {
                          const w = workers.find((x) => x.id === e.target.value);
                          setElItems((p) =>
                            p.map((r, i) =>
                              i === idx
                                ? { ...r, worker_id: e.target.value, rate_per_pc: r.rate_per_pc || String(w?.default_rate || '') }
                                : r
                            )
                          );
                        }}
                        className="col-span-3 px-2 py-1.5 rounded-lg border bg-white"
                      >
                        <option value="">— Worker —</option>
                        {workers.map((w) => (
                          <option key={w.id} value={w.id}>{w.name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={row.rate_per_pc}
                        onChange={(e) => setElItems((p) => p.map((r, i) => (i === idx ? { ...r, rate_per_pc: e.target.value } : r)))}
                        placeholder="₹"
                        className="col-span-1 px-1.5 py-1.5 rounded-lg border bg-white font-bold"
                      />
                      <button
                        type="button"
                        disabled={elItems.length <= 1}
                        onClick={() => setElItems((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-rose-600 font-black disabled:opacity-30"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-700 text-white shadow-sm">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold uppercase tracking-wide text-indigo-100">Lot Total Breakdown:</span>
                      {elItems
                        .filter((r) => Number(r.qty) > 0)
                        .map((r, i) => (
                          <span key={r.id || i} className="px-2 py-0.5 rounded-md bg-white/15 font-bold">
                            {r.size || 'STD'}: {Number(r.qty)} pcs
                          </span>
                        ))}
                    </div>
                    <div className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-black text-sm tracking-tight shadow">
                      Total: {elItems.reduce((s, r) => s + (Number(r.qty) || 0), 0)} pcs
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setElItems((p) => [...p, { id: `ROW-${Date.now()}`, qty: '', color: '', size: 'M', worker_id: '', rate_per_pc: '' }])}
                    className="text-xs font-bold text-indigo-600 hover:underline"
                  >
                    + Add Size / Color Row
                  </button>
                </div>
              )}

              {elTab === 'fabrics' && (
                <div className="space-y-2.5">
                  <div className="font-bold text-slate-700">Fabrics Issued &amp; Returned</div>
                  {elFabrics.length === 0 && (
                    <div className="p-3 rounded-xl bg-slate-50 border text-slate-500 text-center">No fabrics attached yet. Add one below.</div>
                  )}
                  {elFabrics.map((row, idx) => (
                    <div key={idx} className="p-2.5 rounded-xl bg-slate-50 border space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => setElFabrics((p) => p.map((r, i) => (i === idx ? { ...r, mode: 'existing' } : r)))}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${row.mode === 'existing' ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'}`}
                          >
                            From Stock
                          </button>
                          <button
                            type="button"
                            onClick={() => setElFabrics((p) => p.map((r, i) => (i === idx ? { ...r, mode: 'new', fabric_id: '' } : r)))}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${row.mode === 'new' ? 'bg-emerald-600 text-white' : 'bg-white border text-slate-600'}`}
                          >
                            + New Fabric
                          </button>
                        </div>
                        <button type="button" onClick={() => setElFabrics((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 font-black">×</button>
                      </div>
                      <div className="grid grid-cols-12 gap-2">
                        {row.mode === 'existing' ? (
                          <>
                            <select
                              value={row.vendor_name || ''}
                              onChange={(e) => {
                                const vn = e.target.value;
                                const first = vn ? getFabricsForVendor(vn)[0] : undefined;
                                setElFabrics((p) =>
                                  p.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          vendor_name: vn,
                                          fabric_id: first?.id || '',
                                          fabric_name: first?.fabric_name || '',
                                          unit: (['mtr', 'kg', 'yards'].includes(first?.unit || '') ? first!.unit : r.unit) as 'mtr' | 'kg' | 'yards',
                                          rate: first ? String(first.rate || '') : '',
                                        }
                                      : r
                                  )
                                );
                              }}
                              className="col-span-12 sm:col-span-3 px-2 py-1.5 rounded-lg border bg-white font-semibold"
                            >
                              <option value="">All Vendors</option>
                              {fabricVendorOptions.map((v) => (
                                <option key={v.key} value={v.name}>{v.name}</option>
                              ))}
                            </select>
                            <select
                              value={row.fabric_id}
                              onChange={(e) => {
                                const f = allFabricsUsable.find((x) => x.id === e.target.value);
                                setElFabrics((p) =>
                                  p.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          fabric_id: e.target.value,
                                          fabric_name: f?.fabric_name || '',
                                          vendor_name: f?.vendor_name || r.vendor_name,
                                          unit: (['mtr', 'kg', 'yards'].includes(f?.unit || '') ? f!.unit : 'mtr') as 'mtr' | 'kg' | 'yards',
                                          rate: f ? String(f.rate || '') : r.rate,
                                        }
                                      : r
                                  )
                                );
                              }}
                              className="col-span-12 sm:col-span-3 px-2 py-1.5 rounded-lg border bg-white font-bold"
                            >
                              <option value="">— Select Fabric —</option>
                              {getFabricsForVendor(row.vendor_name, row.fabric_id).map((f) => (
                                <option key={f.id} value={f.id}>{f.fabric_name}{!row.vendor_name && f.vendor_name ? ` [${f.vendor_name}]` : ''} ({f.remaining_qty ?? f.qty} {f.unit})</option>
                              ))}
                            </select>
                          </>
                        ) : (
                          <input
                            value={row.fabric_name}
                            onChange={(e) => setElFabrics((p) => p.map((r, i) => (i === idx ? { ...r, fabric_name: e.target.value } : r)))}
                            placeholder="New Fabric Name *"
                            className="col-span-6 px-2 py-1.5 rounded-lg border bg-white font-bold"
                          />
                        )}
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={row.issued_qty}
                          onChange={(e) => setElFabrics((p) => p.map((r, i) => (i === idx ? { ...r, issued_qty: e.target.value } : r)))}
                          placeholder="Issued"
                          className="col-span-2 px-2 py-1.5 rounded-lg border bg-white font-bold"
                        />
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={row.returned_qty}
                          onChange={(e) => setElFabrics((p) => p.map((r, i) => (i === idx ? { ...r, returned_qty: e.target.value } : r)))}
                          placeholder="Ret"
                          className="col-span-2 px-2 py-1.5 rounded-lg border bg-white"
                        />
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={row.rate}
                          onChange={(e) => setElFabrics((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))}
                          placeholder="₹/unit"
                          className="col-span-2 px-2 py-1.5 rounded-lg border bg-white font-bold"
                        />
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setElFabrics((p) => [
                        ...p,
                        { mode: 'existing', fabric_id: allFabricsUsable[0]?.id || '', fabric_name: allFabricsUsable[0]?.fabric_name || '', unit: 'mtr', rate: String(allFabricsUsable[0]?.rate || ''), color: '', issued_qty: '', returned_qty: '0' },
                      ])
                    }
                    className="text-xs font-bold text-indigo-600 hover:underline"
                  >
                    + Add Fabric Row
                  </button>
                </div>
              )}

              {elTab === 'materials' && (
                <div className="space-y-2.5">
                  <div className="font-bold text-slate-700">Raw Materials / Trims Used</div>
                  {elMaterials.length === 0 && (
                    <div className="p-3 rounded-xl bg-slate-50 border text-slate-500 text-center">No raw materials attached yet.</div>
                  )}
                  {elMaterials.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        value={row.material_id}
                        onChange={(e) => {
                          const m = materials.find((x) => x.id === e.target.value);
                          setElMaterials((p) => p.map((r, i) => (i === idx ? { ...r, material_id: e.target.value, rate: m ? String(m.rate || '') : r.rate } : r)));
                        }}
                        className="col-span-6 px-2.5 py-2 rounded-xl border bg-white font-bold"
                      >
                        <option value="">— Select Material —</option>
                        {materials.map((m) => (
                          <option key={m.id} value={m.id}>{m.category}: {m.item_name} ({m.remaining_qty} {m.unit})</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        min={0.01}
                        value={row.qty}
                        onChange={(e) => setElMaterials((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Qty"
                        className="col-span-3 px-2.5 py-2 rounded-xl border font-bold"
                      />
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={row.rate}
                        onChange={(e) => setElMaterials((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))}
                        placeholder="₹"
                        className="col-span-2 px-2 py-2 rounded-xl border font-bold"
                      />
                      <button type="button" onClick={() => setElMaterials((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-rose-600 font-black">×</button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setElMaterials((p) => [...p, { material_id: materials[0]?.id || '', qty: '', rate: String(materials[0]?.rate || '') }])}
                    className="text-xs font-bold text-amber-700 hover:underline"
                  >
                    + Add Material Row
                  </button>
                </div>
              )}

              {elTab === 'ops' && (
                <div className="space-y-2.5">
                  <div className="font-bold text-slate-700">Operations Pipeline (existing completed stage progress is preserved)</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {STAGE_DEFINITIONS.map((def) => {
                      const checked = elOps.includes(def.key);
                      return (
                        <label
                          key={def.key}
                          className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                            checked ? 'bg-indigo-50 border-indigo-400 text-indigo-900 font-bold' : 'bg-white border-slate-200 text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setElOps((prev) =>
                                prev.includes(def.key)
                                  ? prev.length > 1
                                    ? prev.filter((k) => k !== def.key)
                                    : prev
                                  : [...prev, def.key]
                              )
                            }
                            className="w-3.5 h-3.5 accent-indigo-600"
                          />
                          <span>{def.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-3 border-t sticky bottom-0 bg-white">
                <button type="button" onClick={() => setEditLotTarget(null)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold">
                  {saving ? 'Saving…' : 'Save All Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RAW MATERIAL MODAL */}
      {addMatLot && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <span className="text-sm font-black">Raw Materials — Lot {getLotCode(addMatLot)}</span>
              <button type="button" onClick={() => setAddMatLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveExtraMaterial} className="p-5 space-y-3 text-xs overflow-y-auto">
              {extraMatRows.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-50 border text-slate-500 text-center">No raw materials assigned.</div>
              ) : (
                extraMatRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={row.material_id}
                      onChange={(e) => setExtraMatRows((p) => p.map((r, i) => (i === idx ? { ...r, material_id: e.target.value } : r)))}
                      className="col-span-7 px-2.5 py-2 rounded-xl border bg-white font-bold"
                    >
                      <option value="">— Select Material —</option>
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>{m.category}: {m.item_name} ({m.remaining_qty} {m.unit})</option>
                      ))}
                    </select>
                    <input type="number" step="any" min="0.01" required value={row.qty} onChange={(e) => setExtraMatRows((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} placeholder="Qty" className="col-span-4 px-2.5 py-2 rounded-xl border font-bold" />
                    <button type="button" onClick={() => setExtraMatRows((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-rose-600 font-black">×</button>
                  </div>
                ))
              )}
              <button
                type="button"
                onClick={() => setExtraMatRows((p) => [...p, { material_id: materials[0]?.id || '', qty: '' }])}
                className="text-xs font-bold text-amber-700 hover:underline"
              >
                + Add Material Row
              </button>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setAddMatLot(null)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white font-bold">Save Raw Materials</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SPLIT LOT MODAL */}
      {splitTarget && (
        <div className="fixed inset-0 z-[235] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-black">Split Lot {getLotCode(splitTarget)}</span>
              <button onClick={() => setSplitTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSplitLot} className="p-5 space-y-3 text-xs">
              <div className="text-[11px] text-slate-500">
                Current Qty: <b>{splitTarget.issued_qty} pcs</b>. Sub-lot will stay in <b>{normalizeSeries(splitTarget.series)}-Series</b>.
              </div>
              <input type="number" required min={1} max={splitTarget.issued_qty - 1} value={splitQty} onChange={(e) => setSplitQty(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-black text-base" />
              <input value={splitNotes} onChange={(e) => setSplitNotes(e.target.value)} placeholder="Reason / note (optional)" className="w-full px-3 py-2 rounded-xl border" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setSplitTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-bold">Create Sub-Lot</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LOT + SIZE BARCODE PRINT MODAL */}
      {printLot && (() => {
        const allCodes =
          Array.isArray(printLot.size_barcodes) && printLot.size_barcodes.length > 0
            ? printLot.size_barcodes
            : generateLotSizeBarcodes(getLotCode(printLot), printLot.items, printLot.sizes, printLot.issued_qty);
        const filteredCodes = printSizeFilter === 'ALL' ? allCodes : allCodes.filter((c) => c.size === printSizeFilter);
        const cards = filteredCodes.flatMap((c) => Array.from({ length: Math.max(1, Math.min(50, printCopies)) }, (_, k) => ({ ...c, key: `${c.barcode}-${k}` })));
        return (
          <div className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/65">
            <div className="w-full max-w-2xl rounded-2xl bg-white p-5 space-y-3 max-h-[92vh] overflow-y-auto">
              <div className="flex flex-wrap justify-between items-center gap-2 print:hidden">
                <span className="text-sm font-black text-slate-900">Lot {getLotCode(printLot)} — Size-wise Barcodes</span>
                <button onClick={() => setPrintLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs print:hidden bg-slate-50 p-2.5 rounded-xl border">
                <select value={printSizeFilter} onChange={(e) => setPrintSizeFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border bg-white font-bold">
                  <option value="ALL">All Sizes ({allCodes.length})</option>
                  {allCodes.map((c) => (
                    <option key={c.barcode} value={c.size}>Size {c.size} ({c.barcode})</option>
                  ))}
                </select>
                <label className="font-bold text-slate-600 flex items-center gap-1.5">
                  Copies per size:
                  <input type="number" min={1} max={50} value={printCopies} onChange={(e) => setPrintCopies(Math.max(1, Number(e.target.value) || 1))} className="w-16 px-2 py-1 rounded-lg border bg-white font-black" />
                </label>
                <button onClick={() => window.print()} className="ml-auto px-4 py-1.5 rounded-xl bg-slate-900 text-white font-bold flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5" /> Print Labels
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cards.map((c) => (
                  <div key={c.key} className="border-2 border-slate-900 rounded-xl p-3 text-center space-y-0.5 break-inside-avoid">
                    <div className="flex items-center justify-between text-[11px] font-black text-slate-900">
                      <span>LOT {getLotCode(printLot)}</span>
                      <span>SIZE: {c.size}</span>
                    </div>
                    <div className="text-xs font-black text-slate-900 truncate">{getLotDisplayProductName(printLot)}</div>
                    {printLot.art_no && (
                      <div className="text-[11px] font-mono font-bold text-indigo-800">Art No: {printLot.art_no}</div>
                    )}
                    <div className="flex justify-center pt-1">
                      <BarcodeSvg value={c.barcode} height={42} width={1.5} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* LOT SAMPLE PHOTOS GALLERY MODAL (Lazy-loaded, client-compressed for Supabase Free Tier) */}
      {photoLot && (
        <div className="fixed inset-0 z-[240] flex items-center justify-center p-3 bg-black/65 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <div>
                <div className="text-sm font-black flex items-center gap-2">
                  <Camera className="w-4 h-4 text-sky-400" /> Sample Photos — Lot {getLotCode(photoLot)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {getLotDisplayProductName(photoLot)} · {photoItems.length}/12 photos (auto-compressed to stay on free tier)
                </div>
              </div>
              <button onClick={() => setPhotoLot(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs">
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-sky-50 border border-sky-200">
                <input
                  value={photoCaption}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                  placeholder="Optional caption (e.g. Front sample / Wash shade / Sticker check)"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-lg border bg-white"
                />
                <label className={`px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold flex items-center gap-1.5 cursor-pointer ${photoUploading || photoItems.length >= 12 ? 'opacity-50 pointer-events-none' : ''}`}>
                  {photoUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                  {photoUploading ? 'Compressing & Uploading…' : 'Add Photos'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadPhotos(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {photoLoading ? (
                <div className="py-12 text-center text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading sample photos…
                </div>
              ) : photoItems.length === 0 ? (
                <div className="py-12 text-center text-slate-400 border-2 border-dashed rounded-xl">
                  No sample photos added for Lot {getLotCode(photoLot)} yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {photoItems.map((img) => (
                    <div key={img.id} className="rounded-xl border overflow-hidden bg-slate-50 flex flex-col">
                      <img
                        src={img.data}
                        alt={img.caption || 'Lot sample'}
                        onClick={() => setLightboxImg(img)}
                        className="w-full h-36 object-cover cursor-zoom-in"
                      />
                      <div className="p-2 flex items-center justify-between gap-1 text-[10px]">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 truncate">{img.caption || 'Sample photo'}</div>
                          <div className="text-slate-400">{img.size_kb || '—'} KB · {img.uploaded_at.slice(0, 10)}</div>
                        </div>
                        <button onClick={() => handleDeletePhoto(img)} className="p-1 text-rose-600 hover:bg-rose-50 rounded">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Preview */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-black/90 cursor-zoom-out"
        >
          <img src={lightboxImg.data} alt={lightboxImg.caption || 'Sample'} className="max-w-full max-h-[90vh] rounded-xl shadow-2xl object-contain" />
        </div>
      )}
    </div>
  );
}
