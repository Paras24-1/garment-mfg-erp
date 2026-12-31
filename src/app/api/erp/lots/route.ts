import { NextResponse } from 'next/server';
import { readStore, readStoresBatch, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';
import { STAGE_DEFINITIONS, StageKey, LotStageEntry, LotLineItem, LotSeries } from '@/types/erp';
import {
  computeLotCostsAndShortage,
  getLotCode,
  normalizeFabricUsage,
  normalizeSeries,
} from '@/lib/lotUtils';

const LOTS_KEY = 'mfg:lots';
const LOTS_FILE = 'lots.json';
const FABRICS_KEY = 'mfg:fabrics';
const FABRICS_FILE = 'fabrics.json';

function findLotIndex(lots: any[], body: { lot_id?: string; id?: string; lot_code?: string; lot_no?: number | string; series?: string }): number {
  const targetId = String(body.lot_id || body.id || '').trim();
  if (targetId) {
    const byId = lots.findIndex((l) => String(l.id) === targetId);
    if (byId !== -1) return byId;
  }
  const targetCode = String(body.lot_code || '').trim().toUpperCase();
  if (targetCode) {
    const byCode = lots.findIndex((l) => getLotCode(l) === targetCode);
    if (byCode !== -1) return byCode;
  }
  if (body.lot_no !== undefined && body.lot_no !== '') {
    const targetSeries = body.series ? normalizeSeries(body.series) : null;
    const byNo = lots.findIndex((l) => {
      const sameNo = Number(l.lot_seq ?? l.lot_no) === Number(body.lot_no);
      if (!sameNo) return false;
      return targetSeries ? normalizeSeries(l.series) === targetSeries : true;
    });
    if (byNo !== -1) return byNo;
  }
  return -1;
}

function getNextLotSeqForSeries(lots: any[], series: LotSeries): number {
  return (
    lots
      .filter((l) => normalizeSeries(l.series) === series)
      .reduce((m, l) => Math.max(m, Number(l.lot_seq ?? l.lot_no) || 0), 0) + 1
  );
}

function generateUniqueLotId(lots: any[], series: LotSeries, seq: number): string {
  const existing = new Set(lots.map((l) => String(l.id)));
  let candidate = `LOT-${series}-${String(seq).padStart(3, '0')}`;
  if (!existing.has(candidate)) return candidate;
  let bump = 1;
  while (existing.has(`${candidate}-${bump}`)) bump += 1;
  return `${candidate}-${bump}`;
}

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'issue_lot') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: FABRICS_KEY, fileName: FABRICS_FILE, defaultVal: [] },
        { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
        { key: 'mfg:workers', fileName: 'workers.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const fabrics: any[] = storeMap[FABRICS_KEY] || [];
      const materials: any[] = storeMap['mfg:materials'] || [];
      const workers: any[] = storeMap['mfg:workers'] || [];

      const productName = String(body.product_name || body.article_name || '').trim();
      if (!productName) {
        return NextResponse.json({ success: false, error: 'Product Name is required' }, { status: 400 });
      }
      const productDetails = String(body.product_details || '').trim();
      const artNo = String(body.art_no || '').trim(); // Optional & non-unique
      const wholesaleRate = Math.max(0, Number(body.wholesale_rate) || 0);
      const series: LotSeries = normalizeSeries(body.series);
      const lotSeq = getNextLotSeqForSeries(lots, series);
      const lotCode = `${series}-${lotSeq}`;
      const lotId = generateUniqueLotId(lots, series, lotSeq);
      const date = String(body.date || new Date().toISOString().slice(0, 10));

      // Parse register-style line items (Qty, Color, Size, Worker, optional Rate)
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const items: LotLineItem[] = [];
      for (let i = 0; i < rawItems.length; i++) {
        const r = rawItems[i];
        const qty = Math.max(0, Number(r.qty) || 0);
        if (qty <= 0) continue;
        const w = r.worker_id ? workers.find((x) => x.id === r.worker_id) : undefined;
        items.push({
          id: String(r.id || `ROW-${i + 1}`),
          qty,
          color: String(r.color || '').trim(),
          size: String(r.size || '').trim() || 'STD',
          worker_id: w?.id || '',
          worker_name: w?.name || String(r.worker_name || '').trim(),
          rate_per_pc: r.rate_per_pc !== undefined && r.rate_per_pc !== ''
            ? Math.max(0, Number(r.rate_per_pc) || 0)
            : Number(w?.default_rate ?? body.cutting_rate ?? 0) || 0,
        });
      }

      const issuedQty =
        items.length > 0
          ? items.reduce((s, r) => s + r.qty, 0)
          : Math.max(0, Number(body.issued_qty) || 0);
      if (issuedQty <= 0) {
        return NextResponse.json({ success: false, error: 'Add at least 1 size/color row with qty > 0' }, { status: 400 });
      }

      // Fabrics: support inline creation + negative stock + master return
      const reqFabs = Array.isArray(body.fabrics_used) ? body.fabrics_used : [];
      const fabricsUsed: any[] = [];
      let fabricsChanged = false;
      let nextFabSerial = fabrics.reduce((m, f) => Math.max(m, Number(f.serial_no) || 0), 0);

      for (const rf of reqFabs) {
        const issuedFab = Math.max(0, Number(rf.issued_qty ?? rf.qty) || 0);
        const rawName = String(rf.fabric_name || '').trim();
        if (issuedFab <= 0 && !rawName && !rf.fabric_id) continue;
        if (issuedFab <= 0) continue;

        let fab = rf.fabric_id ? fabrics.find((f) => f.id === rf.fabric_id) : undefined;
        if (!fab && rawName) {
          // Case-insensitive lookup before auto-creating to prevent duplicates
          fab = fabrics.find((f) => String(f.fabric_name || '').trim().toLowerCase() === rawName.toLowerCase());
        }
        if (!fab && rawName) {
          nextFabSerial += 1;
          const unit = ['mtr', 'kg', 'yards'].includes(rf.unit) ? rf.unit : 'mtr';
          const rate = Math.max(0, Number(rf.rate) || 0);
          fab = {
            id: `FAB-${String(nextFabSerial).padStart(3, '0')}`,
            serial_no: nextFabSerial,
            bill_no: '',
            date,
            due_date: date,
            credit_days: 0,
            vendor_id: 'VND-INLINE',
            vendor_name: 'Direct (Pending Purchase Bill)',
            fabric_name: rawName,
            gsm: String(rf.gsm || '').trim(),
            color: String(rf.color || '').trim(),
            unit,
            qty: 0,
            rate,
            total_amount: 0,
            status: 'in_stock',
            received_date: date,
            notes: `Auto-created while issuing ${lotCode}`,
          };
          fabrics.unshift(fab);
          fabricsChanged = true;
        }
        if (!fab) continue;

        const returnedFab = Math.min(issuedFab, Math.max(0, Number(rf.returned_qty) || 0));
        const rate = rf.rate !== undefined && rf.rate !== '' ? Math.max(0, Number(rf.rate) || 0) : Number(fab.rate) || 0;
        fabricsUsed.push(
          normalizeFabricUsage({
            fabric_id: fab.id,
            fabric_name: fab.fabric_name,
            unit: fab.unit || 'mtr',
            issued_qty: issuedFab,
            returned_qty: returnedFab,
            rate,
          })
        );
      }

      // Raw materials (allow optional usage without blocking issue)
      const reqMats = Array.isArray(body.materials_used) ? body.materials_used : [];
      const materialsUsed: any[] = [];
      for (const rm of reqMats) {
        const q = Number(rm.qty) || 0;
        if (!rm.material_id || q <= 0) continue;
        const mat = materials.find((m) => m.id === rm.material_id);
        if (!mat) return NextResponse.json({ success: false, error: 'Selected raw material not found' }, { status: 400 });
        materialsUsed.push({
          material_id: mat.id,
          item_name: mat.item_name,
          category: mat.category,
          unit: mat.unit,
          qty: q,
          rate: Number(mat.rate) || 0,
          cost: Number((q * (Number(mat.rate) || 0)).toFixed(2)),
        });
      }

      // Operations selection (editable in Issue Lot)
      const requestedOps: StageKey[] =
        Array.isArray(body.operations) && body.operations.length > 0
          ? body.operations
          : STAGE_DEFINITIONS.map((d) => d.key);
      const activeDefs = STAGE_DEFINITIONS.filter((d) => requestedOps.includes(d.key));
      const finalDefs = activeDefs.length > 0 ? activeDefs : STAGE_DEFINITIONS;
      const firstDef = finalDefs[0];

      const rowWorkersAssigned = items.some((it) => Boolean(it.worker_id));
      const fallbackWorker = workers.find((w) => w.id === body.cutting_worker_id);
      const fallbackRate = Math.max(0, Number(body.cutting_rate ?? fallbackWorker?.default_rate ?? 0) || 0);

      const initialAllocations =
        items.length > 0
          ? items.map((it) => {
              const r = it.rate_per_pc ?? fallbackRate;
              const wid = it.worker_id || fallbackWorker?.id || '';
              const wname = it.worker_name || fallbackWorker?.name || '';
              return {
                row_id: it.id,
                worker_id: wid,
                worker_name: wname,
                color: it.color,
                size: it.size,
                input_qty: it.qty,
                output_qty: it.qty,
                rejection_qty: 0,
                shortage_qty: 0,
                rate_per_pc: r,
                wage_amount: Number((it.qty * r).toFixed(2)),
              };
            })
          : undefined;

      const firstWorkerSummary =
        initialAllocations && initialAllocations.length > 0
          ? Array.from(new Set(initialAllocations.map((a) => a.worker_name).filter(Boolean))).join(', ') ||
            firstDef.roleLabel
          : fallbackWorker?.name || firstDef.roleLabel;

      const firstStageWage =
        initialAllocations && initialAllocations.length > 0
          ? Number(initialAllocations.reduce((s, a) => s + a.wage_amount, 0).toFixed(2))
          : Number((issuedQty * fallbackRate).toFixed(2));
      const firstStageAvgRate = issuedQty > 0 ? Number((firstStageWage / issuedQty).toFixed(2)) : fallbackRate;

      // Carry forward exact (color, size, qty) rows into the immediately unlocked next stage
      const carryForwardRows =
        initialAllocations && initialAllocations.length > 0
          ? initialAllocations.map((a) => ({
              row_id: a.row_id,
              worker_id: '',
              worker_name: '',
              color: a.color || '',
              size: a.size || '',
              input_qty: a.output_qty,
              output_qty: a.output_qty,
              rejection_qty: 0,
              shortage_qty: 0,
              rate_per_pc: 0,
              wage_amount: 0,
            }))
          : undefined;

      const nextDef = finalDefs[1];

      // Auto-complete the first stage (e.g. Cutting) and unlock the next stage on Issue Lot
      const stages: LotStageEntry[] = finalDefs.map((def, idx) => {
        if (idx === 0) {
          return {
            stage: def.key,
            label: def.label,
            optional: def.optional,
            status: 'completed',
            worker_id: (rowWorkersAssigned ? initialAllocations?.[0]?.worker_id : fallbackWorker?.id) || '',
            worker_name: firstWorkerSummary,
            workers: initialAllocations,
            rate_per_pc: firstStageAvgRate,
            input_qty: issuedQty,
            output_qty: issuedQty,
            rejection_qty: 0,
            shortage_qty: 0,
            shortage_pct: 0,
            wage_amount: firstStageWage,
            date_in: date,
            date_out: date,
          };
        }
        if (idx === 1) {
          return {
            stage: def.key,
            label: def.label,
            optional: def.optional,
            status: 'in_progress',
            worker_id: '',
            worker_name: '',
            workers: carryForwardRows,
            rate_per_pc: 0,
            input_qty: issuedQty,
            output_qty: 0,
            rejection_qty: 0,
            shortage_qty: 0,
            shortage_pct: 0,
            wage_amount: 0,
            date_in: date,
          };
        }
        return {
          stage: def.key,
          label: def.label,
          optional: def.optional,
          status: 'pending',
          worker_id: '',
          worker_name: '',
          rate_per_pc: 0,
          input_qty: 0,
          output_qty: 0,
          rejection_qty: 0,
          shortage_qty: 0,
          shortage_pct: 0,
          wage_amount: 0,
        };
      });

      const newLot = computeLotCostsAndShortage({
        id: lotId,
        series,
        lot_seq: lotSeq,
        lot_no: lotSeq,
        lot_code: lotCode,
        date,
        product_name: productName,
        product_details: productDetails,
        art_no: artNo,
        article_code: artNo || lotCode,
        article_name: productName,
        wholesale_rate: wholesaleRate,
        sizes: items.length > 0
          ? Array.from(new Set(items.map((r) => r.size).filter(Boolean))).join(', ')
          : String(body.sizes || ''),
        items: items.length > 0 ? items : undefined,
        issued_qty: issuedQty,
        fabrics_used: fabricsUsed,
        materials_used: materialsUsed,
        stages,
        current_stage: nextDef ? nextDef.key : 'completed',
        status: nextDef ? 'in_production' : 'completed',
        image_count: 0,
        notes: String(body.notes || '').trim(),
      });

      lots.unshift(newLot);
      if (fabricsChanged) {
        await writeStore(FABRICS_KEY, FABRICS_FILE, fabrics);
      }
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'lot',
        entity_id: lotId,
        label: `Lot ${lotCode} · ${artNo ? `Art ${artNo} · ` : ''}${productName} (${issuedQty} pcs)`,
        details: `${firstDef.label} completed${nextDef ? ` → ${nextDef.label} unlocked` : ''} · ${items.length} row(s) · Cost ₹${newLot.total_cost_per_pc}/pc`,
      });
      return NextResponse.json({ success: true, lot: newLot, fabricsCreated: fabricsChanged });
    }

    if (action === 'update_stage') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: 'mfg:workers', fileName: 'workers.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const workers: any[] = storeMap['mfg:workers'] || [];
      const idx = findLotIndex(lots, body);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const lotCode = getLotCode(lot);
      const stageKey = body.stage as StageKey;
      const stIdx = (lot.stages || []).findIndex((s: any) => s.stage === stageKey);
      if (stIdx === -1) return NextResponse.json({ success: false, error: 'Stage not found' }, { status: 404 });

      const stage = lot.stages[stIdx];
      const mode = body.mode as 'assign' | 'complete' | 'skip';

      const incompletePrior = (lot.stages || [])
        .slice(0, stIdx)
        .find((s: any) => s.status !== 'completed' && s.status !== 'skipped');
      if (incompletePrior) {
        return NextResponse.json(
          { success: false, error: `Complete or skip "${incompletePrior.label}" first before updating "${stage.label}".` },
          { status: 400 }
        );
      }

      const dateStamp = String(body.date || new Date().toISOString().slice(0, 10));

      if (mode === 'skip') {
        if (!stage.optional) {
          return NextResponse.json({ success: false, error: `${stage.label} is a required stage and cannot be skipped` }, { status: 400 });
        }
        const carryQty = stage.input_qty || lot.issued_qty;
        const carryRows = Array.isArray(stage.workers) && stage.workers.length > 0
          ? stage.workers.map((w: any) => ({
              row_id: w.row_id,
              worker_id: '',
              worker_name: '',
              color: w.color || '',
              size: w.size || '',
              input_qty: Number(w.input_qty) || 0,
              output_qty: Number(w.input_qty) || 0,
              rejection_qty: 0,
              shortage_qty: 0,
              rate_per_pc: 0,
              wage_amount: 0,
            }))
          : undefined;

        lot.stages[stIdx] = {
          ...stage,
          status: 'skipped',
          input_qty: carryQty,
          output_qty: carryQty,
          shortage_qty: 0,
          shortage_pct: 0,
          wage_amount: 0,
          date_out: dateStamp,
        };
        const nextIdx = lot.stages.findIndex((s: any, i: number) => i > stIdx && s.status === 'pending');
        if (nextIdx !== -1) {
          lot.stages[nextIdx].status = 'in_progress';
          lot.stages[nextIdx].input_qty = carryQty;
          lot.stages[nextIdx].date_in = dateStamp;
          if (carryRows && (!Array.isArray(lot.stages[nextIdx].workers) || lot.stages[nextIdx].workers.length === 0)) {
            lot.stages[nextIdx].workers = carryRows;
          }
          lot.current_stage = lot.stages[nextIdx].stage;
        }
        const updated = computeLotCostsAndShortage(lot);
        lots[idx] = updated;
        await writeStore(LOTS_KEY, LOTS_FILE, lots);
        await logAudit(req, {
          action: 'STAGE',
          entity_type: 'lot',
          entity_id: lot.id,
          label: `Lot ${lotCode} · Skipped ${stage.label}`,
          details: `Carried ${carryQty} pcs forward`,
        });
        return NextResponse.json({ success: true, lot: updated });
      }

      let stageMaxQty = Math.max(1, Number(lot.issued_qty) || 1);
      for (let i = stIdx - 1; i >= 0; i--) {
        if (lot.stages[i].status === 'completed' || lot.stages[i].status === 'skipped') {
          stageMaxQty = Math.max(0, Number(lot.stages[i].output_qty) || 0);
          break;
        }
      }

      // Multi-row / size-color / multi-worker allocation
      if (Array.isArray(body.workers) && body.workers.length > 0) {
        const allocs: any[] = [];
        for (let rIdx = 0; rIdx < body.workers.length; rIdx++) {
          const row = body.workers[rIdx];
          const w = workers.find((x) => x.id === row.worker_id);
          const wIn = Math.max(0, Number(row.input_qty ?? row.output_qty) || 0);
          if (!w) {
            return NextResponse.json({ success: false, error: `Row #${rIdx + 1}: Please select a valid worker` }, { status: 400 });
          }
          if (wIn <= 0 && mode === 'assign') {
            return NextResponse.json({ success: false, error: `${w.name}: Input Qty must be > 0` }, { status: 400 });
          }
          const wRate = row.rate_per_pc !== undefined && row.rate_per_pc !== ''
            ? Math.max(0, Number(row.rate_per_pc) || 0)
            : Number(w.default_rate) || 0;
          const wOut = mode === 'complete' ? Math.max(0, Number(row.output_qty) || 0) : 0;
          const wRej = mode === 'complete' ? Math.max(0, Number(row.rejection_qty) || 0) : 0;
          if (mode === 'complete' && wOut + wRej > wIn) {
            return NextResponse.json(
              { success: false, error: `${w.name}${row.size ? ` (${row.size})` : ''}: Output (${wOut}) + Rejection (${wRej}) cannot exceed Input (${wIn})` },
              { status: 400 }
            );
          }
          const wShort = mode === 'complete' ? Math.max(0, wIn - (wOut + wRej)) : 0;
          allocs.push({
            row_id: row.row_id || `ROW-${rIdx + 1}`,
            worker_id: w.id,
            worker_name: w.name,
            color: String(row.color || '').trim(),
            size: String(row.size || '').trim(),
            input_qty: wIn,
            output_qty: wOut,
            rejection_qty: wRej,
            shortage_qty: wShort,
            rate_per_pc: wRate,
            wage_amount: Number((wOut * wRate).toFixed(2)),
          });
        }

        const totalIn = allocs.reduce((s, a) => s + a.input_qty, 0);
        const totalOut = allocs.reduce((s, a) => s + a.output_qty, 0);
        const totalRej = allocs.reduce((s, a) => s + a.rejection_qty, 0);
        if (totalIn > stageMaxQty) {
          return NextResponse.json(
            { success: false, error: `Total allocated (${totalIn} pcs) cannot exceed available lot pieces (${stageMaxQty} pcs)` },
            { status: 400 }
          );
        }
        if (mode === 'complete' && totalOut + totalRej > stageMaxQty) {
          return NextResponse.json(
            { success: false, error: `Total output + rejection (${totalOut + totalRej} pcs) cannot exceed available lot pieces (${stageMaxQty} pcs)` },
            { status: 400 }
          );
        }

        const totalWage = Number(allocs.reduce((s, a) => s + a.wage_amount, 0).toFixed(2));
        const avgRate = totalOut > 0 ? Number((totalWage / totalOut).toFixed(2)) : allocs[0].rate_per_pc;
        // Group summary nicely by unique worker name
        const workerTotals = new Map<string, number>();
        for (const a of allocs) {
          workerTotals.set(a.worker_name, (workerTotals.get(a.worker_name) || 0) + (mode === 'complete' ? a.output_qty : a.input_qty));
        }
        const summaryNames = Array.from(workerTotals.entries())
          .map(([name, q]) => `${name} (${q})`)
          .join(', ');

        if (mode === 'assign') {
          lot.stages[stIdx] = {
            ...stage,
            status: 'in_progress',
            worker_id: allocs[0].worker_id,
            worker_name: summaryNames,
            workers: allocs,
            rate_per_pc: avgRate,
            input_qty: totalIn,
            date_in: stage.date_in || dateStamp,
            notes: body.notes !== undefined ? String(body.notes) : stage.notes,
          };
          lot.current_stage = stageKey;
          const updated = computeLotCostsAndShortage(lot);
          lots[idx] = updated;
          await writeStore(LOTS_KEY, LOTS_FILE, lots);
          await logAudit(req, {
            action: 'STAGE',
            entity_type: 'lot',
            entity_id: lot.id,
            label: `Lot ${lotCode} · ${stage.label} assigned (${allocs.length} row(s))`,
            details: summaryNames,
          });
          return NextResponse.json({ success: true, lot: updated });
        }

        const stageShort = Math.max(0, stageMaxQty - (totalOut + totalRej));
        lot.stages[stIdx] = {
          ...stage,
          status: 'completed',
          worker_id: allocs[0].worker_id,
          worker_name: summaryNames,
          workers: allocs,
          rate_per_pc: avgRate,
          input_qty: stageMaxQty,
          output_qty: totalOut,
          rejection_qty: totalRej,
          shortage_qty: stageShort,
          shortage_pct: stageMaxQty > 0 ? Number(((stageShort / stageMaxQty) * 100).toFixed(2)) : 0,
          wage_amount: totalWage,
          date_in: stage.date_in || dateStamp,
          date_out: dateStamp,
          notes: body.notes !== undefined ? String(body.notes) : stage.notes,
        };

        // Auto-carry color/size rows forward to the next pending stage!
        const carryForwardRows = allocs
          .filter((a) => a.output_qty > 0)
          .map((a) => ({
            row_id: a.row_id,
            worker_id: '',
            worker_name: '',
            color: a.color || '',
            size: a.size || '',
            input_qty: a.output_qty,
            output_qty: a.output_qty,
            rejection_qty: 0,
            shortage_qty: 0,
            rate_per_pc: 0,
            wage_amount: 0,
          }));

        const nextIdx = lot.stages.findIndex((s: any, i: number) => i > stIdx && s.status === 'pending');
        if (nextIdx !== -1) {
          lot.stages[nextIdx].status = 'in_progress';
          lot.stages[nextIdx].input_qty = totalOut;
          lot.stages[nextIdx].date_in = dateStamp;
          if (carryForwardRows.length > 0 && (!Array.isArray(lot.stages[nextIdx].workers) || lot.stages[nextIdx].workers.length === 0)) {
            lot.stages[nextIdx].workers = carryForwardRows;
          }
          lot.current_stage = lot.stages[nextIdx].stage;
        } else {
          lot.current_stage = 'completed';
          lot.status = 'completed'; // FIX: previously omitted in multi-worker completion!
        }

        const updated = computeLotCostsAndShortage(lot);
        lots[idx] = updated;
        await writeStore(LOTS_KEY, LOTS_FILE, lots);
        await logAudit(req, {
          action: 'STAGE',
          entity_type: 'lot',
          entity_id: lot.id,
          label: `Lot ${lotCode} · Completed ${stage.label} (${allocs.length} row(s))`,
          details: `${summaryNames} · Total Out: ${totalOut} · Wages: ₹${totalWage}`,
        });
        return NextResponse.json({ success: true, lot: updated });
      }

      // Single worker fallback mode
      const worker = workers.find((w) => w.id === body.worker_id);
      const workerName = worker?.name || stage.worker_name || '';
      const workerId = worker?.id || stage.worker_id || '';
      const rate = body.rate_per_pc !== undefined ? Math.max(0, Number(body.rate_per_pc) || 0) : stage.rate_per_pc;
      const inputQty = Math.max(1, Number(body.input_qty ?? stage.input_qty ?? lot.issued_qty) || 1);
      if (inputQty > stageMaxQty) {
        return NextResponse.json(
          { success: false, error: `Stage input (${inputQty} pcs) cannot exceed available lot pieces (${stageMaxQty} pcs)` },
          { status: 400 }
        );
      }

      if (mode === 'assign') {
        if (!workerId) return NextResponse.json({ success: false, error: 'Please select a Worker / Karigar' }, { status: 400 });
        lot.stages[stIdx] = {
          ...stage,
          status: 'in_progress',
          worker_id: workerId,
          worker_name: workerName,
          workers: undefined,
          rate_per_pc: rate,
          input_qty: inputQty,
          date_in: stage.date_in || dateStamp,
          notes: body.notes !== undefined ? String(body.notes) : stage.notes,
        };
        lot.current_stage = stageKey;
        const updated = computeLotCostsAndShortage(lot);
        lots[idx] = updated;
        await writeStore(LOTS_KEY, LOTS_FILE, lots);
        await logAudit(req, {
          action: 'STAGE',
          entity_type: 'lot',
          entity_id: lot.id,
          label: `Lot ${lotCode} · ${stage.label} assigned to ${workerName}`,
          details: `${inputQty} pcs @ ₹${rate}/pc`,
        });
        return NextResponse.json({ success: true, lot: updated });
      }

      if (!workerId) {
        return NextResponse.json({ success: false, error: 'Please select a Worker / Karigar before completing this stage' }, { status: 400 });
      }
      const outputQty = Math.max(0, Number(body.output_qty) || 0);
      const rejectionQty = Math.max(0, Number(body.rejection_qty) || 0);
      if (outputQty + rejectionQty > inputQty) {
        return NextResponse.json(
          { success: false, error: `Output (${outputQty}) + Rejection (${rejectionQty}) cannot exceed Input (${inputQty})` },
          { status: 400 }
        );
      }
      const shortageQty = Math.max(0, inputQty - (outputQty + rejectionQty));
      const shortagePct = Number(((shortageQty / inputQty) * 100).toFixed(2));
      const wageAmount = Number((outputQty * rate).toFixed(2));

      lot.stages[stIdx] = {
        ...stage,
        status: 'completed',
        worker_id: workerId,
        worker_name: workerName,
        workers: undefined,
        rate_per_pc: rate,
        input_qty: inputQty,
        output_qty: outputQty,
        rejection_qty: rejectionQty,
        shortage_qty: shortageQty,
        shortage_pct: shortagePct,
        wage_amount: wageAmount,
        date_in: stage.date_in || dateStamp,
        date_out: dateStamp,
        notes: body.notes !== undefined ? String(body.notes) : stage.notes,
      };

      const nextIdx = lot.stages.findIndex((s: any, i: number) => i > stIdx && s.status === 'pending');
      if (nextIdx !== -1) {
        lot.stages[nextIdx].status = 'in_progress';
        lot.stages[nextIdx].input_qty = outputQty;
        lot.stages[nextIdx].date_in = dateStamp;
        lot.current_stage = lot.stages[nextIdx].stage;
      } else {
        lot.current_stage = 'completed';
        lot.status = 'completed';
      }

      const updated = computeLotCostsAndShortage(lot);
      lots[idx] = updated;
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'STAGE',
        entity_type: 'lot',
        entity_id: lot.id,
        label: `Lot ${lotCode} · Completed ${stage.label}`,
        details: `By ${workerName || 'Staff'} · Out: ${outputQty}, Rej: ${rejectionQty}, Short: ${shortageQty} (${shortagePct}%) · Wage ₹${wageAmount}`,
      });
      return NextResponse.json({ success: true, lot: updated });
    }

    if (action === 'update_fabric_usage') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: FABRICS_KEY, fileName: FABRICS_FILE, defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const fabrics: any[] = storeMap[FABRICS_KEY] || [];
      const idx = findLotIndex(lots, body);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const lotCode = getLotCode(lot);
      const reqFabs = Array.isArray(body.fabrics_used) ? body.fabrics_used : [];
      const nextFabrics: any[] = [];
      let fabricsChanged = false;
      let nextFabSerial = fabrics.reduce((m, f) => Math.max(m, Number(f.serial_no) || 0), 0);
      const date = new Date().toISOString().slice(0, 10);

      for (const rf of reqFabs) {
        const issuedFab = Math.max(0, Number(rf.issued_qty ?? rf.qty) || 0);
        const rawName = String(rf.fabric_name || '').trim();
        if (issuedFab <= 0) continue;

        let fab = rf.fabric_id ? fabrics.find((f) => f.id === rf.fabric_id) : undefined;
        if (!fab && rawName) {
          fab = fabrics.find((f) => String(f.fabric_name || '').trim().toLowerCase() === rawName.toLowerCase());
        }
        if (!fab && rawName) {
          nextFabSerial += 1;
          const unit = ['mtr', 'kg', 'yards'].includes(rf.unit) ? rf.unit : 'mtr';
          const rate = Math.max(0, Number(rf.rate) || 0);
          fab = {
            id: `FAB-${String(nextFabSerial).padStart(3, '0')}`,
            serial_no: nextFabSerial,
            bill_no: '',
            date,
            due_date: date,
            credit_days: 0,
            vendor_id: 'VND-INLINE',
            vendor_name: 'Direct (Pending Purchase Bill)',
            fabric_name: rawName,
            gsm: String(rf.gsm || '').trim(),
            color: String(rf.color || '').trim(),
            unit,
            qty: 0,
            rate,
            total_amount: 0,
            status: 'in_stock',
            received_date: date,
            notes: `Auto-created on Lot ${lotCode}`,
          };
          fabrics.unshift(fab);
          fabricsChanged = true;
        }
        if (!fab) continue;

        const returnedFab = Math.max(0, Number(rf.returned_qty) || 0);
        if (returnedFab > issuedFab + 0.001) {
          return NextResponse.json(
            { success: false, error: `${fab.fabric_name}: Returned fabric (${returnedFab}) cannot exceed issued (${issuedFab})` },
            { status: 400 }
          );
        }
        const rate = rf.rate !== undefined && rf.rate !== '' ? Math.max(0, Number(rf.rate) || 0) : Number(fab.rate) || 0;
        nextFabrics.push(
          normalizeFabricUsage({
            fabric_id: fab.id,
            fabric_name: fab.fabric_name,
            unit: fab.unit || 'mtr',
            issued_qty: issuedFab,
            returned_qty: returnedFab,
            rate,
          })
        );
      }

      lot.fabrics_used = nextFabrics;
      lots[idx] = computeLotCostsAndShortage(lot);
      if (fabricsChanged) {
        await writeStore(FABRICS_KEY, FABRICS_FILE, fabrics);
      }
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'EDIT',
        entity_type: 'lot',
        entity_id: lot.id,
        label: `Updated Fabric Issue/Return on Lot ${lotCode}`,
        details: `Issued: ${lots[idx].total_fabric_issued_qty} · Returned: ${lots[idx].total_fabric_returned_qty} · Consumed: ${lots[idx].total_fabric_qty}`,
      });
      return NextResponse.json({ success: true, lot: lots[idx], fabricsCreated: fabricsChanged });
    }

    if (action === 'update_operations') {
      const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
      const idx = findLotIndex(lots, body);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const lotCode = getLotCode(lot);
      const requestedOps: StageKey[] = Array.isArray(body.operations) ? body.operations : [];
      if (requestedOps.length === 0) {
        return NextResponse.json({ success: false, error: 'Select at least 1 operation' }, { status: 400 });
      }

      const existingMap = new Map<StageKey, LotStageEntry>();
      for (const st of lot.stages || []) existingMap.set(st.stage, st);

      // Protect already-completed stages so worker passbook wages can never be silently dropped
      const lockedCompleted = (lot.stages || []).filter((s: any) => s.status === 'completed').map((s: any) => s.stage);
      const mergedSet = new Set<StageKey>([...requestedOps, ...lockedCompleted]);
      const nextDefs = STAGE_DEFINITIONS.filter((d) => mergedSet.has(d.key));

      let activeAssigned = false;
      let nextCurrent: StageKey | 'completed' = 'completed';
      let lastCompletedQty = Number(lot.issued_qty) || 0;
      const nextStages: LotStageEntry[] = nextDefs.map((def) => {
        const prev = existingMap.get(def.key);
        if (prev && (prev.status === 'completed' || prev.status === 'skipped')) {
          lastCompletedQty = Number(prev.output_qty) || lastCompletedQty;
          return prev;
        }
        if (!activeAssigned) {
          activeAssigned = true;
          nextCurrent = def.key;
          if (prev) {
            return { ...prev, status: 'in_progress', input_qty: prev.input_qty || lastCompletedQty };
          }
          return {
            stage: def.key,
            label: def.label,
            optional: def.optional,
            status: 'in_progress',
            worker_id: '',
            worker_name: '',
            rate_per_pc: 0,
            input_qty: lastCompletedQty,
            output_qty: 0,
            rejection_qty: 0,
            shortage_qty: 0,
            shortage_pct: 0,
            wage_amount: 0,
            date_in: new Date().toISOString().slice(0, 10),
          };
        }
        if (prev) return { ...prev, status: 'pending' };
        return {
          stage: def.key,
          label: def.label,
          optional: def.optional,
          status: 'pending',
          worker_id: '',
          worker_name: '',
          rate_per_pc: 0,
          input_qty: 0,
          output_qty: 0,
          rejection_qty: 0,
          shortage_qty: 0,
          shortage_pct: 0,
          wage_amount: 0,
        };
      });

      lot.stages = nextStages;
      lot.current_stage = nextCurrent;
      lot.status = nextCurrent === 'completed' ? 'completed' : 'in_production';
      lots[idx] = computeLotCostsAndShortage(lot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'EDIT',
        entity_type: 'lot',
        entity_id: lot.id,
        label: `Edited Operations on Lot ${lotCode}`,
        details: nextStages.map((s) => s.label).join(' → '),
      });
      return NextResponse.json({ success: true, lot: lots[idx] });
    }

    if (action === 'split_lot') {
      const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
      const idx = findLotIndex(lots, body);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });
      const parent = lots[idx];
      if (parent.status === 'completed') {
        return NextResponse.json({ success: false, error: 'Cannot split an already completed lot' }, { status: 400 });
      }
      const splitQty = Math.floor(Number(body.split_qty) || 0);
      if (splitQty <= 0 || splitQty >= Number(parent.issued_qty)) {
        return NextResponse.json(
          { success: false, error: `Split qty must be between 1 and ${Math.max(1, Number(parent.issued_qty) - 1)}` },
          { status: 400 }
        );
      }

      const series: LotSeries = normalizeSeries(parent.series);
      const nextSeq = getNextLotSeqForSeries(lots, series);
      const childCode = `${series}-${nextSeq}`;
      const childId = generateUniqueLotId(lots, series, nextSeq);
      const parentCode = getLotCode(parent);
      const ratio = splitQty / Number(parent.issued_qty);
      const remainQty = Number(parent.issued_qty) - splitQty;

      const curIdx = parent.stages.findIndex((s: any) => s.stage === parent.current_stage);
      if (curIdx !== -1 && parent.stages[curIdx].input_qty > splitQty) {
        parent.stages[curIdx].input_qty = Math.max(1, parent.stages[curIdx].input_qty - splitQty);
      }

      const childFabrics = (parent.fabrics_used || []).map((rawF: any) => {
        const f = normalizeFabricUsage(rawF);
        const cIss = Number((f.issued_qty * ratio).toFixed(2));
        const cRet = Number((f.returned_qty * ratio).toFixed(2));
        rawF.issued_qty = Number((f.issued_qty - cIss).toFixed(2));
        rawF.returned_qty = Number((f.returned_qty - cRet).toFixed(2));
        return normalizeFabricUsage({ ...f, issued_qty: cIss, returned_qty: cRet });
      });

      const childMaterials = (parent.materials_used || []).map((m: any) => {
        const q = Number((m.qty * ratio).toFixed(2));
        m.qty = Number((m.qty - q).toFixed(2));
        m.cost = Number((m.qty * m.rate).toFixed(2));
        return { ...m, qty: q, cost: Number((q * m.rate).toFixed(2)) };
      });

      parent.issued_qty = remainQty;
      lots[idx] = computeLotCostsAndShortage(parent);

      const childStages = (parent.stages || []).map((s: any, sIdx: number) => ({
        ...s,
        workers: undefined,
        input_qty: sIdx === curIdx ? splitQty : s.status === 'completed' ? Math.round((s.input_qty || 0) * ratio) : 0,
        output_qty: s.status === 'completed' ? Math.round((s.output_qty || 0) * ratio) : 0,
        rejection_qty: 0,
        shortage_qty: 0,
        wage_amount: s.status === 'completed' ? Math.round((s.output_qty || 0) * ratio) * (s.rate_per_pc || 0) : 0,
      }));

      const childLot = computeLotCostsAndShortage({
        ...parent,
        id: childId,
        series,
        lot_seq: nextSeq,
        lot_no: nextSeq,
        lot_code: childCode,
        parent_lot_id: parent.id,
        parent_lot_no: parent.lot_no,
        parent_lot_code: parentCode,
        split_label: `Split from ${parentCode}`,
        issued_qty: splitQty,
        fabrics_used: childFabrics,
        materials_used: childMaterials,
        stages: childStages,
        image_count: 0,
        notes: String(body.notes || `Split ${splitQty} pcs from Lot ${parentCode}`).trim(),
      });

      lots.unshift(childLot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'lot',
        entity_id: childId,
        label: `Split Lot ${parentCode} → New Sub-Lot ${childCode} (${splitQty} pcs)`,
        details: `Parent Lot ${parentCode} remaining: ${remainQty} pcs`,
      });
      return NextResponse.json({ success: true, lot: childLot });
    }

    if (action === 'add_lot_material' || action === 'set_lot_materials') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const materials: any[] = storeMap['mfg:materials'] || [];
      const idx = findLotIndex(lots, body);
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const lotCode = getLotCode(lot);
      const rawItems = Array.isArray(body.items) ? body.items : [];

      if (action === 'set_lot_materials') {
        const mergedMap = new Map<string, number>();
        for (const item of rawItems) {
          const q = Number(item.qty) || 0;
          if (!item.material_id || q <= 0) continue;
          mergedMap.set(item.material_id, (mergedMap.get(item.material_id) || 0) + q);
        }

        const nextMaterials: any[] = [];
        for (const [matId, qty] of mergedMap.entries()) {
          const mat = materials.find((m) => m.id === matId);
          if (!mat) return NextResponse.json({ success: false, error: 'Selected raw material not found' }, { status: 400 });
          nextMaterials.push({
            material_id: mat.id,
            item_name: mat.item_name,
            category: mat.category,
            unit: mat.unit,
            qty: Number(qty.toFixed(2)),
            rate: Number(mat.rate) || 0,
            cost: Number((qty * (Number(mat.rate) || 0)).toFixed(2)),
          });
        }
        lot.materials_used = nextMaterials;
      } else {
        const existing = Array.isArray(lot.materials_used) ? [...lot.materials_used] : [];
        for (const item of rawItems) {
          const mat = materials.find((m) => m.id === item.material_id);
          const qty = Number(item.qty) || 0;
          if (!mat || qty <= 0) continue;
          const prevIdx = existing.findIndex((x) => x.material_id === mat.id);
          if (prevIdx !== -1) {
            const nextQty = Number((Number(existing[prevIdx].qty) + qty).toFixed(2));
            existing[prevIdx] = {
              ...existing[prevIdx],
              qty: nextQty,
              cost: Number((nextQty * (Number(existing[prevIdx].rate) || Number(mat.rate) || 0)).toFixed(2)),
            };
          } else {
            existing.push({
              material_id: mat.id,
              item_name: mat.item_name,
              category: mat.category,
              unit: mat.unit,
              qty,
              rate: Number(mat.rate) || 0,
              cost: Number((qty * (Number(mat.rate) || 0)).toFixed(2)),
            });
          }
        }
        lot.materials_used = existing;
      }

      lots[idx] = computeLotCostsAndShortage(lot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'EDIT',
        entity_type: 'lot',
        entity_id: lot.id,
        label: `Updated Raw Materials on Lot ${lotCode}`,
        details: (lot.materials_used || []).map((a: any) => `${a.item_name} (${a.qty} ${a.unit})`).join(', ') || 'Cleared',
      });
      return NextResponse.json({ success: true, lot: lots[idx] });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const storeMap = await readStoresBatch([
      { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
      { key: FABRICS_KEY, fileName: FABRICS_FILE, defaultVal: [] },
      { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
      { key: 'mfg:workers', fileName: 'workers.json', defaultVal: [] },
    ]);
    const lots: any[] = storeMap[LOTS_KEY] || [];
    const fabrics: any[] = storeMap[FABRICS_KEY] || [];
    const materials: any[] = storeMap['mfg:materials'] || [];
    const workers: any[] = storeMap['mfg:workers'] || [];

    const idx = findLotIndex(lots, body);
    if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

    const existing = lots[idx];
    const lotCode = getLotCode(existing);
    const nextDate = body.date ? String(body.date).trim() : existing.date;
    const nextProductName = body.product_name !== undefined ? String(body.product_name).trim() : existing.product_name;
    if (body.product_name !== undefined && !nextProductName) {
      return NextResponse.json({ success: false, error: 'Product Name cannot be empty' }, { status: 400 });
    }
    const nextArtNo = body.art_no !== undefined ? String(body.art_no).trim() : existing.art_no;
    const nextBarcode = body.barcode !== undefined ? String(body.barcode).trim() || existing.barcode : existing.barcode;

    // 1. Line items (Qty, Color, Size, Worker, Rate)
    let nextItems = existing.items;
    let nextQty = body.issued_qty !== undefined ? Math.max(1, Number(body.issued_qty) || 1) : existing.issued_qty;
    let nextSizes = body.sizes !== undefined ? String(body.sizes).trim() : existing.sizes;
    let itemsUpdated = false;
    if (Array.isArray(body.items)) {
      const cleaned = body.items
        .map((r: any, i: number) => {
          const w = r.worker_id ? workers.find((x) => x.id === r.worker_id) : undefined;
          return {
            id: String(r.id || `ROW-${i + 1}`),
            qty: Math.max(0, Number(r.qty) || 0),
            color: String(r.color || '').trim(),
            size: String(r.size || '').trim() || 'STD',
            worker_id: w?.id || String(r.worker_id || ''),
            worker_name: w?.name || String(r.worker_name || '').trim(),
            rate_per_pc:
              r.rate_per_pc !== undefined && r.rate_per_pc !== ''
                ? Math.max(0, Number(r.rate_per_pc) || 0)
                : Number(w?.default_rate ?? 0) || 0,
          };
        })
        .filter((r: any) => r.qty > 0);
      if (cleaned.length === 0) {
        return NextResponse.json({ success: false, error: 'Keep at least 1 size/color row with qty > 0' }, { status: 400 });
      }
      nextItems = cleaned;
      nextQty = cleaned.reduce((s: number, r: any) => s + r.qty, 0);
      itemsUpdated = true;
      if (body.sizes === undefined || !String(body.sizes).trim()) {
        nextSizes = Array.from(new Set(cleaned.map((r: any) => r.size).filter(Boolean))).join(' / ') || 'STD';
      }
    }

    // 2. Fabrics used (supports existing master OR inline auto-creation)
    let nextFabrics = existing.fabrics_used || [];
    let fabricsChanged = false;
    if (Array.isArray(body.fabrics_used)) {
      const rebuiltFabs: any[] = [];
      let nextFabSerial = fabrics.reduce((m, f) => Math.max(m, Number(f.serial_no) || 0), 0);
      for (const rf of body.fabrics_used) {
        const issuedFab = Math.max(0, Number(rf.issued_qty ?? rf.qty) || 0);
        const rawName = String(rf.fabric_name || '').trim();
        if (issuedFab <= 0) continue;

        let fab = rf.fabric_id ? fabrics.find((f) => f.id === rf.fabric_id) : undefined;
        if (!fab && rawName) {
          fab = fabrics.find((f) => String(f.fabric_name || '').trim().toLowerCase() === rawName.toLowerCase());
        }
        if (!fab && rawName) {
          nextFabSerial += 1;
          const unit = ['mtr', 'kg', 'yards'].includes(rf.unit) ? rf.unit : 'mtr';
          const rate = Math.max(0, Number(rf.rate) || 0);
          fab = {
            id: `FAB-${String(nextFabSerial).padStart(3, '0')}`,
            serial_no: nextFabSerial,
            bill_no: '',
            date: nextDate,
            due_date: nextDate,
            credit_days: 0,
            vendor_id: 'VND-INLINE',
            vendor_name: 'Direct (Pending Purchase Bill)',
            fabric_name: rawName,
            gsm: String(rf.gsm || '').trim(),
            color: String(rf.color || '').trim(),
            unit,
            qty: 0,
            rate,
            total_amount: 0,
            status: 'in_stock',
            received_date: nextDate,
            notes: `Auto-created while editing Lot ${lotCode}`,
          };
          fabrics.unshift(fab);
          fabricsChanged = true;
        }
        if (!fab) continue;
        const returnedFab = Math.min(issuedFab, Math.max(0, Number(rf.returned_qty) || 0));
        const rate = rf.rate !== undefined && rf.rate !== '' ? Math.max(0, Number(rf.rate) || 0) : Number(fab.rate) || 0;
        rebuiltFabs.push(
          normalizeFabricUsage({
            fabric_id: fab.id,
            fabric_name: fab.fabric_name,
            unit: rf.unit || fab.unit || 'mtr',
            issued_qty: issuedFab,
            returned_qty: returnedFab,
            rate,
          })
        );
      }
      nextFabrics = rebuiltFabs;
    }

    // 3. Raw materials used
    let nextMaterials = existing.materials_used || [];
    if (Array.isArray(body.materials_used)) {
      const rebuiltMats: any[] = [];
      for (const rm of body.materials_used) {
        const q = Math.max(0, Number(rm.qty) || 0);
        if (!rm.material_id || q <= 0) continue;
        const mat = materials.find((m) => m.id === rm.material_id);
        if (!mat) {
          return NextResponse.json({ success: false, error: 'Selected raw material not found' }, { status: 400 });
        }
        const rate = rm.rate !== undefined && rm.rate !== '' ? Math.max(0, Number(rm.rate) || 0) : Number(mat.rate) || 0;
        rebuiltMats.push({
          material_id: mat.id,
          item_name: mat.item_name,
          category: mat.category,
          unit: mat.unit,
          qty: Number(q.toFixed(2)),
          rate,
          cost: Number((q * rate).toFixed(2)),
        });
      }
      nextMaterials = rebuiltMats;
    }

    // 4. Operations / stages pipeline (preserves existing completed/in_progress stage data)
    let nextStages: LotStageEntry[] = Array.isArray(existing.stages) ? [...existing.stages] : [];
    let nextCurrentStage = existing.current_stage;
    let nextStatus = existing.status;

    if (itemsUpdated && nextStages.length > 0 && body.sync_first_stage !== false) {
      const first = nextStages[0];
      const allocs = (nextItems || []).map((it: any) => {
        const r = Number(it.rate_per_pc ?? first.rate_per_pc ?? 0) || 0;
        return {
          row_id: it.id,
          worker_id: it.worker_id || first.worker_id || '',
          worker_name: it.worker_name || first.worker_name || '',
          color: it.color || '',
          size: it.size || 'STD',
          input_qty: it.qty,
          output_qty: it.qty,
          rejection_qty: 0,
          shortage_qty: 0,
          rate_per_pc: r,
          wage_amount: Number((it.qty * r).toFixed(2)),
        };
      });
      const totalWage = Number(allocs.reduce((s: number, a: any) => s + a.wage_amount, 0).toFixed(2));
      const avgRate = nextQty > 0 ? Number((totalWage / nextQty).toFixed(2)) : first.rate_per_pc;
      const summaryNames = Array.from(new Set(allocs.map((a: any) => a.worker_name).filter(Boolean))).join(', ') || first.worker_name;
      nextStages[0] = {
        ...first,
        worker_name: summaryNames,
        workers: allocs,
        rate_per_pc: avgRate,
        input_qty: nextQty,
        output_qty: first.status === 'completed' ? nextQty : first.output_qty,
        wage_amount: first.status === 'completed' ? totalWage : first.wage_amount,
      };
    }

    if (Array.isArray(body.operations) && body.operations.length > 0) {
      const allowedDefs = STAGE_DEFINITIONS.filter((d) => body.operations.includes(d.key));
      if (allowedDefs.length === 0) {
        return NextResponse.json({ success: false, error: 'Select at least 1 operation' }, { status: 400 });
      }
      const existingByKey = new Map(nextStages.map((s) => [s.stage, s]));
      nextStages = allowedDefs.map((def) => {
        const prev = existingByKey.get(def.key);
        if (prev) return prev;
        return {
          stage: def.key,
          label: def.label,
          optional: def.optional,
          status: 'pending',
          worker_id: '',
          worker_name: '',
          rate_per_pc: 0,
          input_qty: 0,
          output_qty: 0,
          rejection_qty: 0,
          shortage_qty: 0,
          shortage_pct: 0,
          wage_amount: 0,
        } as LotStageEntry;
      });
      const firstOpen = nextStages.find((s) => s.status !== 'completed' && s.status !== 'skipped');
      if (firstOpen) {
        if (firstOpen.status === 'pending') {
          firstOpen.status = 'in_progress';
          const prevDone = [...nextStages]
            .slice(0, nextStages.indexOf(firstOpen))
            .reverse()
            .find((s) => s.status === 'completed' || s.status === 'skipped');
          firstOpen.input_qty = prevDone ? prevDone.output_qty : nextQty;
          firstOpen.date_in = firstOpen.date_in || nextDate;
        }
        nextCurrentStage = firstOpen.stage;
        nextStatus = 'in_production';
      } else {
        nextCurrentStage = 'completed';
        nextStatus = 'completed';
      }
    }

    lots[idx] = computeLotCostsAndShortage({
      ...existing,
      date: nextDate,
      product_name: nextProductName || existing.product_name || existing.article_name,
      article_name: nextProductName || existing.article_name,
      product_details: body.product_details !== undefined ? String(body.product_details).trim() : existing.product_details,
      art_no: nextArtNo,
      article_code: nextArtNo || lotCode,
      barcode: nextBarcode,
      wholesale_rate: body.wholesale_rate !== undefined ? Math.max(0, Number(body.wholesale_rate) || 0) : existing.wholesale_rate,
      issued_qty: nextQty,
      items: nextItems,
      sizes: nextSizes,
      fabrics_used: nextFabrics,
      materials_used: nextMaterials,
      stages: nextStages,
      current_stage: nextCurrentStage,
      status: nextStatus,
      notes: body.notes !== undefined ? String(body.notes).trim() : existing.notes,
    });

    if (fabricsChanged) {
      await Promise.all([
        writeStore(LOTS_KEY, LOTS_FILE, lots),
        writeStore(FABRICS_KEY, FABRICS_FILE, fabrics),
      ]);
    } else {
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
    }

    await logAudit(req, {
      action: 'EDIT',
      entity_type: 'lot',
      entity_id: lots[idx].id,
      label: `Edited Lot ${lots[idx].lot_code}${lots[idx].art_no ? ` · Art ${lots[idx].art_no}` : ''}`,
      details: `${lots[idx].product_name} · ${nextQty} pcs · ${nextFabrics.length} fabric(s) · ${nextMaterials.length} material(s) · Wholesale ₹${lots[idx].wholesale_rate || 0}`,
    });
    return NextResponse.json({ success: true, lot: lots[idx] });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, { requireDelete: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const lotNo = searchParams.get('lot_no');
    if (!id && !lotNo) return NextResponse.json({ success: false, error: 'Missing id or lot_no' }, { status: 400 });

    const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
    const target = id
      ? lots.find((l) => String(l.id) === String(id))
      : lots.find((l) => String(l.lot_no) === String(lotNo));
    if (!target) {
      return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });
    }

    const targetCode = getLotCode(target);
    // Keep mfg:lot_images:<id> intact so Undo / Restore from Trash preserves all sample photos!
    await moveToTrash(req, {
      entity_type: 'lot',
      entity_id: target.id,
      label: `Lot ${targetCode}${target.art_no ? ` · Art ${target.art_no}` : ''} · ${target.product_name || target.article_name} (${target.issued_qty} pcs)`,
      store_key: LOTS_KEY,
      store_file: LOTS_FILE,
      data: target,
    });
    await writeStore(LOTS_KEY, LOTS_FILE, lots.filter((l) => l.id !== target.id));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
