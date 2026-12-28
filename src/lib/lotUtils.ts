import { LotFabricUsage, LotLineItem, LotSeries, LotSizeBarcode } from '@/types/erp';

export function normalizeSeries(series: any): LotSeries {
  return String(series || 'L').toUpperCase() === 'M' ? 'M' : 'L';
}

export function getLotCode(lot: any): string {
  if (lot?.lot_code) return String(lot.lot_code).toUpperCase();
  const s = normalizeSeries(lot?.series);
  const seq = Number(lot?.lot_seq ?? lot?.lot_no) || 0;
  return `${s}-${seq}`;
}

export function getLotDisplayProductName(lot: any): string {
  return String(lot?.product_name || lot?.article_name || '').trim() || 'Unnamed Product';
}

export function getLotDisplayArtNo(lot: any): string {
  return String(lot?.art_no ?? lot?.article_code ?? '').trim();
}

export function getStockKeyFromArtNo(rawArtNo: any, fallback?: any): string {
  const clean = String(rawArtNo ?? '').trim();
  if (clean) return clean.toUpperCase();
  return String(fallback ?? '').trim().toUpperCase();
}

/**
 * Converts a human size label like "32/36" or "26 / 30" into a safe Code-128 suffix
 * like "32-36" or "26-30", preserving slash distinction ("2/6" -> "2-6" vs "26" -> "26").
 */
export function normalizeSizeForBarcode(size: string): string {
  const clean = String(size || 'STD')
    .trim()
    .toUpperCase()
    .replace(/\s*\/\s*/g, '-')
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return clean || 'STD';
}

/**
 * Builds deterministic Lot + Size barcodes (e.g. L1-32-36, M2-26).
 * Encoding LotCode + Size keeps barcodes immutable even if Art No. is added or edited later.
 */
export function generateLotSizeBarcodes(
  lotCode: string,
  items?: LotLineItem[] | null,
  fallbackSizes?: string,
  fallbackQty?: number
): LotSizeBarcode[] {
  const compactLotCode = String(lotCode || 'L-0').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const sizeQtyMap = new Map<string, { label: string; qty: number }>();

  if (Array.isArray(items) && items.length > 0) {
    for (const row of items) {
      const label = String(row.size || '').trim() || 'STD';
      const norm = normalizeSizeForBarcode(label);
      const prev = sizeQtyMap.get(norm) || { label, qty: 0 };
      prev.qty += Math.max(0, Number(row.qty) || 0);
      sizeQtyMap.set(norm, prev);
    }
  } else {
    const raw = String(fallbackSizes || 'STD').trim();
    const parts = raw
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const eachQty = Math.round((Number(fallbackQty) || 0) / parts.length);
      for (const p of parts) {
        const norm = normalizeSizeForBarcode(p);
        const prev = sizeQtyMap.get(norm) || { label: p, qty: 0 };
        prev.qty += eachQty;
        sizeQtyMap.set(norm, prev);
      }
    } else {
      sizeQtyMap.set('STD', { label: 'STD', qty: Number(fallbackQty) || 0 });
    }
  }

  return Array.from(sizeQtyMap.entries()).map(([normSize, info]) => ({
    size: info.label,
    barcode: `${compactLotCode}-${normSize}`,
    qty: info.qty,
  }));
}

export function normalizeFabricUsage(f: any): LotFabricUsage {
  const rawIssued = f?.issued_qty !== undefined ? Number(f.issued_qty) : Number(f?.qty);
  const issuedQty = Math.max(0, Number.isFinite(rawIssued) ? rawIssued : 0);
  const rawReturned = f?.returned_qty !== undefined ? Number(f.returned_qty) : 0;
  const returnedQty = Math.min(issuedQty, Math.max(0, Number.isFinite(rawReturned) ? rawReturned : 0));
  const consumedQty = Number(Math.max(0, issuedQty - returnedQty).toFixed(3));
  const rate = Math.max(0, Number(f?.rate) || 0);
  const cost = Number((consumedQty * rate).toFixed(2));
  return {
    fabric_id: String(f?.fabric_id || ''),
    fabric_name: String(f?.fabric_name || ''),
    unit: String(f?.unit || 'mtr'),
    issued_qty: Number(issuedQty.toFixed(3)),
    returned_qty: Number(returnedQty.toFixed(3)),
    consumed_qty: consumedQty,
    qty: consumedQty,
    rate,
    cost,
  };
}

export function computeLotCostsAndShortage(lot: any) {
  const series = normalizeSeries(lot.series);
  const lotSeq = Number(lot.lot_seq ?? lot.lot_no) || 1;
  const lotCode = `${series}-${lotSeq}`;
  const productName = getLotDisplayProductName(lot);
  const artNo = String(lot.art_no !== undefined ? lot.art_no : lot.article_code || '').trim();
  const issued = Math.max(1, Number(lot.issued_qty) || 1);

  const fabricsUsed = (Array.isArray(lot.fabrics_used) ? lot.fabrics_used : []).map(normalizeFabricUsage);
  const totalFabIssuedQty = fabricsUsed.reduce((s: number, f: LotFabricUsage) => s + f.issued_qty, 0);
  const totalFabReturnedQty = fabricsUsed.reduce((s: number, f: LotFabricUsage) => s + f.returned_qty, 0);
  const totalFabConsumedQty = fabricsUsed.reduce((s: number, f: LotFabricUsage) => s + f.consumed_qty, 0);
  const totalFabCost = fabricsUsed.reduce((s: number, f: LotFabricUsage) => s + f.cost, 0);

  const materialsUsed = Array.isArray(lot.materials_used) ? lot.materials_used : [];
  const totalMatCost = materialsUsed.reduce((s: number, m: any) => s + (Number(m.cost) || 0), 0);

  const totalLabour = (lot.stages || []).reduce(
    (s: number, st: any) => s + (st.status === 'completed' ? Number(st.wage_amount) || 0 : 0),
    0
  );

  const packingStage = (lot.stages || []).find((st: any) => st.stage === 'packing');
  const lastStage = (lot.stages || [])[(lot.stages || []).length - 1];
  const finalStage = packingStage || lastStage;
  const finalPacked = finalStage && finalStage.status === 'completed' ? Number(finalStage.output_qty) || 0 : 0;
  const completedStages = (lot.stages || []).filter((st: any) => st.status === 'completed' && Number(st.output_qty) > 0);
  const latestCompletedQty = completedStages.length > 0 ? Number(completedStages[completedStages.length - 1].output_qty) || 0 : 0;
  const effectiveGoodQty = finalPacked > 0 ? finalPacked : latestCompletedQty > 0 ? latestCompletedQty : issued;

  const fabPerPc = Number((totalFabConsumedQty / issued).toFixed(3));
  const fabCostPerPc = Number((totalFabCost / effectiveGoodQty).toFixed(2));
  const matCostPerPc = Number((totalMatCost / effectiveGoodQty).toFixed(2));
  const labourCostPerPc = Number((totalLabour / effectiveGoodQty).toFixed(2));
  const totalCostPerPc = Number((fabCostPerPc + matCostPerPc + labourCostPerPc).toFixed(2));

  const totalShortageQty = finalPacked > 0 || latestCompletedQty > 0 ? Math.max(0, issued - effectiveGoodQty) : 0;
  const totalShortagePct = totalShortageQty > 0 ? Number(((totalShortageQty / issued) * 100).toFixed(2)) : 0;
  const baseTotalCost = totalFabCost + totalMatCost + totalLabour;
  const baseCostPerPc = baseTotalCost / issued;
  const shortageCostPerPc = totalShortageQty > 0 ? Number(Math.max(0, totalCostPerPc - baseCostPerPc).toFixed(2)) : 0;
  const shortageLossAmount = totalShortageQty > 0 ? Number((totalShortageQty * baseCostPerPc).toFixed(2)) : 0;

  const items: LotLineItem[] | undefined = Array.isArray(lot.items) && lot.items.length > 0 ? lot.items : undefined;
  const uniqueSizes = items
    ? Array.from(new Set(items.map((r) => String(r.size || '').trim()).filter(Boolean))).join(', ')
    : String(lot.sizes || '').trim();
  const sizeBarcodes = generateLotSizeBarcodes(lotCode, items, uniqueSizes || lot.sizes, Number(lot.issued_qty) || 0);
  const primaryBarcode = sizeBarcodes[0]?.barcode || String(lot.barcode || lotCode.replace(/[^A-Z0-9]/g, ''));

  return {
    ...lot,
    series,
    lot_seq: lotSeq,
    lot_no: lotSeq,
    lot_code: lotCode,
    product_name: productName,
    art_no: artNo,
    article_code: artNo || lotCode,
    article_name: productName,
    wholesale_rate: Math.max(0, Number(lot.wholesale_rate) || 0),
    sizes: uniqueSizes || String(lot.sizes || ''),
    size_barcodes: sizeBarcodes,
    barcode: primaryBarcode,
    fabrics_used: fabricsUsed,
    total_fabric_issued_qty: Number(totalFabIssuedQty.toFixed(2)),
    total_fabric_returned_qty: Number(totalFabReturnedQty.toFixed(2)),
    total_fabric_qty: Number(totalFabConsumedQty.toFixed(2)),
    fabric_per_pc: fabPerPc,
    fabric_cost_per_pc: fabCostPerPc,
    material_cost_per_pc: matCostPerPc,
    labour_cost_per_pc: labourCostPerPc,
    shortage_cost_per_pc: shortageCostPerPc,
    shortage_loss_amount: shortageLossAmount,
    total_cost_per_pc: totalCostPerPc,
    final_packed_qty: finalPacked,
    total_shortage_qty: totalShortageQty,
    total_shortage_pct: totalShortagePct,
  };
}

export function normalizeLot(raw: any) {
  return computeLotCostsAndShortage(raw || {});
}

export interface ArtStockItem {
  id: string; // normalized art_no key (or legacy article id / lot code fallback)
  code: string; // display art_no (or lot_code if art_no not yet entered)
  art_no: string;
  name: string;
  sizes: string;
  barcode: string;
  wholesale_rate: number;
  lot_produced_qty: number;
  direct_stock_qty: number;
  produced_qty: number;
  returned_qty: number;
  sold_qty: number;
  ready_stock: number;
  wip_qty: number;
  avg_cost_per_pc: number;
  lots_count: number;
  source: 'lots' | 'warehouse' | 'legacy';
  size_barcodes: Array<{
    barcode: string;
    size: string;
    lot_id: string;
    lot_code: string;
    art_no: string;
    product_name: string;
    wholesale_rate: number;
  }>;
}

/**
 * Computes Art-Number-based inventory across Production Lots, Direct Warehouse Entries,
 * Sales Invoices, Sales Returns, and any untouched legacy Product Master entries.
 */
export function computeArtStockCatalog({
  lots = [],
  warehouseEntries = [],
  sales = [],
  salesReturns = [],
  legacyArticles = [],
}: {
  lots: any[];
  warehouseEntries: any[];
  sales: any[];
  salesReturns: any[];
  legacyArticles?: any[];
}): ArtStockItem[] {
  const map = new Map<string, {
    id: string;
    code: string;
    art_no: string;
    name: string;
    sizesSet: Set<string>;
    barcode: string;
    wholesale_rate: number;
    lot_produced_qty: number;
    direct_stock_qty: number;
    gross_sold_qty: number;
    returned_qty: number;
    wip_qty: number;
    cost_sum: number;
    cost_qty: number;
    lots_count: number;
    source: 'lots' | 'warehouse' | 'legacy';
    size_barcodes: ArtStockItem['size_barcodes'];
  }>();

  const legacyById = new Map<string, any>();
  const legacyByCode = new Map<string, any>();
  for (const a of legacyArticles) {
    if (a?.id) legacyById.set(String(a.id), a);
    if (a?.code) legacyByCode.set(String(a.code).trim().toUpperCase(), a);
  }

  const getOrCreate = (
    key: string,
    defaults: { code: string; art_no: string; name: string; barcode?: string; wholesale_rate?: number; source: 'lots' | 'warehouse' | 'legacy' }
  ) => {
    let entry = map.get(key);
    if (!entry) {
      entry = {
        id: key,
        code: defaults.code,
        art_no: defaults.art_no,
        name: defaults.name || defaults.code,
        sizesSet: new Set<string>(),
        barcode: defaults.barcode || key,
        wholesale_rate: Number(defaults.wholesale_rate) || 0,
        lot_produced_qty: 0,
        direct_stock_qty: 0,
        gross_sold_qty: 0,
        returned_qty: 0,
        wip_qty: 0,
        cost_sum: 0,
        cost_qty: 0,
        lots_count: 0,
        source: defaults.source,
        size_barcodes: [],
      };
      map.set(key, entry);
    }
    return entry;
  };

  // 1. Production Lots (primary source of truth)
  for (const rawLot of lots) {
    const lot = rawLot?.lot_code ? rawLot : normalizeLot(rawLot);
    const artNo = String(lot.art_no || lot.article_code || '').trim();
    const key = getStockKeyFromArtNo(artNo, lot.lot_code || lot.id);
    const displayCode = artNo || String(lot.lot_code || `L-${lot.lot_no}`);
    const entry = getOrCreate(key, {
      code: displayCode,
      art_no: artNo,
      name: getLotDisplayProductName(lot),
      barcode: lot.size_barcodes?.[0]?.barcode || lot.barcode || displayCode,
      wholesale_rate: Number(lot.wholesale_rate) || 0,
      source: 'lots',
    });
    if (lot.product_name && (!entry.name || entry.name === entry.code)) {
      entry.name = lot.product_name;
    }
    if ((Number(lot.wholesale_rate) || 0) > 0 && entry.wholesale_rate <= 0) {
      entry.wholesale_rate = Number(lot.wholesale_rate) || 0;
    }
    entry.lots_count += 1;
    if (lot.sizes) {
      String(lot.sizes)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => entry.sizesSet.add(s));
    }
    if (Array.isArray(lot.size_barcodes)) {
      for (const sb of lot.size_barcodes) {
        if (!entry.size_barcodes.some((x) => x.barcode === sb.barcode)) {
          entry.size_barcodes.push({
            barcode: sb.barcode,
            size: sb.size,
            lot_id: lot.id,
            lot_code: lot.lot_code || getLotCode(lot),
            art_no: artNo,
            product_name: getLotDisplayProductName(lot),
            wholesale_rate: Number(lot.wholesale_rate) || entry.wholesale_rate || 0,
          });
        }
      }
    }

    const packed = Number(lot.final_packed_qty) || 0;
    if (lot.status === 'completed' || packed > 0) {
      entry.lot_produced_qty += packed;
      const costPerPc = Number(lot.total_cost_per_pc) || 0;
      if (costPerPc > 0 && packed > 0) {
        entry.cost_sum += costPerPc * packed;
        entry.cost_qty += packed;
      }
    } else {
      entry.wip_qty += Number(lot.issued_qty) || 0;
    }
  }

  // 2. Direct Warehouse Stock Entries
  for (const we of warehouseEntries) {
    const legacy = legacyById.get(String(we.article_id || ''));
    const artNo = String(we.art_no || we.article_code || legacy?.code || '').trim();
    const key = getStockKeyFromArtNo(artNo, we.article_id || we.id);
    const entry = getOrCreate(key, {
      code: artNo || String(we.article_code || we.id),
      art_no: artNo,
      name: String(we.product_name || we.article_name || legacy?.name || artNo),
      barcode: String(we.barcode || legacy?.barcode || artNo || key),
      wholesale_rate: Number(we.wholesale_rate ?? legacy?.wholesale_rate) || 0,
      source: map.has(key) ? map.get(key)!.source : 'warehouse',
    });
    if (we.size) entry.sizesSet.add(String(we.size).trim());
    entry.direct_stock_qty += Number(we.qty) || 0;
    if ((Number(we.wholesale_rate) || 0) > 0 && entry.wholesale_rate <= 0) {
      entry.wholesale_rate = Number(we.wholesale_rate) || 0;
    }
  }

  // 3. Sales Invoices
  for (const inv of sales) {
    for (const it of inv.items || []) {
      const legacy = legacyById.get(String(it.article_id || ''));
      const artNo = String(it.art_no || it.article_code || legacy?.code || '').trim();
      const key = getStockKeyFromArtNo(artNo, it.article_id);
      if (!key) continue;
      const entry = getOrCreate(key, {
        code: artNo || String(it.article_code || key),
        art_no: artNo,
        name: String(it.article_name || legacy?.name || artNo),
        barcode: String(it.barcode || legacy?.barcode || artNo),
        wholesale_rate: Number(it.rate ?? legacy?.wholesale_rate) || 0,
        source: map.has(key) ? map.get(key)!.source : 'legacy',
      });
      entry.gross_sold_qty += Number(it.qty) || 0;
    }
  }

  // 4. Sales Returns
  for (const sr of salesReturns) {
    for (const it of sr.items || []) {
      const legacy = legacyById.get(String(it.article_id || ''));
      const artNo = String(it.art_no || it.article_code || legacy?.code || '').trim();
      const key = getStockKeyFromArtNo(artNo, it.article_id);
      if (!key) continue;
      const entry = map.get(key);
      if (entry) {
        entry.returned_qty += Number(it.qty) || 0;
      }
    }
  }

  return Array.from(map.values())
    .map((e) => {
      const produced = e.lot_produced_qty + e.direct_stock_qty;
      const sold = Math.max(0, e.gross_sold_qty - e.returned_qty);
      const ready = Math.max(0, produced - sold);
      const avgCost = e.cost_qty > 0 ? Number((e.cost_sum / e.cost_qty).toFixed(2)) : 0;
      const fallbackBarcode = e.size_barcodes[0]?.barcode || e.barcode || e.code;
      return {
        id: e.id,
        code: e.code,
        art_no: e.art_no,
        name: e.name,
        sizes: Array.from(e.sizesSet).join(', '),
        barcode: fallbackBarcode,
        wholesale_rate: e.wholesale_rate,
        lot_produced_qty: e.lot_produced_qty,
        direct_stock_qty: e.direct_stock_qty,
        produced_qty: produced,
        returned_qty: e.returned_qty,
        sold_qty: sold,
        ready_stock: ready,
        wip_qty: e.wip_qty,
        avg_cost_per_pc: avgCost,
        lots_count: e.lots_count,
        source: e.source,
        size_barcodes: e.size_barcodes,
      };
    })
    .sort((a, b) => b.ready_stock - a.ready_stock || a.code.localeCompare(b.code));
}

export function resolveBarcodeScan(
  rawCode: string,
  lots: any[],
  stockCatalog: ArtStockItem[],
  legacyArticles: any[] = []
): {
  stockKey: string;
  art_no: string;
  code: string;
  name: string;
  barcode: string;
  size?: string;
  lot_id?: string;
  lot_code?: string;
  wholesale_rate: number;
  ready_stock: number;
} | null {
  const clean = String(rawCode || '').trim().toUpperCase();
  if (!clean) return null;

  // 1. Exact Lot + Size barcode match (e.g. L1-32-36)
  for (const rawLot of lots) {
    const lot = rawLot?.lot_code ? rawLot : normalizeLot(rawLot);
    const hit = (lot.size_barcodes || []).find((sb: any) => String(sb.barcode || '').toUpperCase() === clean);
    if (hit) {
      const artNo = String(lot.art_no || lot.article_code || '').trim();
      const stockKey = getStockKeyFromArtNo(artNo, lot.lot_code || lot.id);
      const stockItem = stockCatalog.find((s) => s.id === stockKey);
      return {
        stockKey,
        art_no: artNo,
        code: artNo || lot.lot_code,
        name: getLotDisplayProductName(lot),
        barcode: hit.barcode,
        size: hit.size,
        lot_id: lot.id,
        lot_code: lot.lot_code,
        wholesale_rate: Number(lot.wholesale_rate) || stockItem?.wholesale_rate || 0,
        ready_stock: stockItem?.ready_stock || 0,
      };
    }
  }

  // 2. Match by Art No. / Stock Catalog barcode or code
  const stockMatch = stockCatalog.find(
    (s) =>
      s.code.toUpperCase() === clean ||
      s.art_no.toUpperCase() === clean ||
      s.barcode.toUpperCase() === clean
  );
  if (stockMatch) {
    return {
      stockKey: stockMatch.id,
      art_no: stockMatch.art_no,
      code: stockMatch.code,
      name: stockMatch.name,
      barcode: stockMatch.barcode,
      wholesale_rate: stockMatch.wholesale_rate,
      ready_stock: stockMatch.ready_stock,
    };
  }

  // 3. Fallback to legacy Product Master barcode/code
  const legacy = legacyArticles.find(
    (a) => String(a.barcode || '').toUpperCase() === clean || String(a.code || '').toUpperCase() === clean
  );
  if (legacy) {
    const stockKey = getStockKeyFromArtNo(legacy.code, legacy.id);
    const stockItem = stockCatalog.find((s) => s.id === stockKey);
    return {
      stockKey,
      art_no: legacy.code,
      code: legacy.code,
      name: legacy.name,
      barcode: legacy.barcode,
      wholesale_rate: Number(legacy.wholesale_rate) || 0,
      ready_stock: stockItem?.ready_stock || 0,
    };
  }

  return null;
}
