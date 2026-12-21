import { NextResponse } from 'next/server';
import { readStore, readStoresBatch, writeStore } from '@/lib/storage';
import { logAudit, moveToTrash } from '@/lib/audit';
import { requireAuth } from '@/lib/session';
import { STAGE_DEFINITIONS, StageKey, LotStageEntry } from '@/types/erp';

const LOTS_KEY = 'mfg:lots';
const LOTS_FILE = 'lots.json';

function computeLotCostsAndShortage(lot: any) {
  const issued = Math.max(1, Number(lot.issued_qty) || 1);
  const totalFabCost = (lot.fabrics_used || []).reduce((s: number, f: any) => s + (Number(f.cost) || 0), 0);
  const totalMatCost = (lot.materials_used || []).reduce((s: number, m: any) => s + (Number(m.cost) || 0), 0);
  const totalFabQty = (lot.fabrics_used || []).reduce((s: number, f: any) => s + (Number(f.qty) || 0), 0);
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

  const fabPerPc = Number((totalFabQty / issued).toFixed(3));
  const fabCostPerPc = Number((totalFabCost / effectiveGoodQty).toFixed(2));
  const matCostPerPc = Number((totalMatCost / effectiveGoodQty).toFixed(2));
  const labourCostPerPc = Number((totalLabour / effectiveGoodQty).toFixed(2));
  const totalCostPerPc = Number((fabCostPerPc + matCostPerPc + labourCostPerPc).toFixed(2));

  const totalShortageQty = (finalPacked > 0 || latestCompletedQty > 0) ? Math.max(0, issued - effectiveGoodQty) : 0;
  const totalShortagePct = totalShortageQty > 0 ? Number(((totalShortageQty / issued) * 100).toFixed(2)) : 0;
  const baseTotalCost = totalFabCost + totalMatCost + totalLabour;
  const baseCostPerPc = baseTotalCost / issued;
  const shortageCostPerPc = totalShortageQty > 0 ? Number(Math.max(0, totalCostPerPc - baseCostPerPc).toFixed(2)) : 0;
  const shortageLossAmount = totalShortageQty > 0 ? Number((totalShortageQty * baseCostPerPc).toFixed(2)) : 0;

  return {
    ...lot,
    total_fabric_qty: Number(totalFabQty.toFixed(2)),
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

export async function POST(req: Request) {
  const auth = requireAuth(req, { requireEdit: true });
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'issue_lot') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: 'mfg:articles', fileName: 'articles.json', defaultVal: [] },
        { key: 'mfg:fabrics', fileName: 'fabrics.json', defaultVal: [] },
        { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
        { key: 'mfg:workers', fileName: 'workers.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const articles: any[] = storeMap['mfg:articles'] || [];
      const fabrics: any[] = storeMap['mfg:fabrics'] || [];
      const materials: any[] = storeMap['mfg:materials'] || [];
      const workers: any[] = storeMap['mfg:workers'] || [];

      const article = articles.find((a) => a.id === body.article_id);
      if (!article) return NextResponse.json({ success: false, error: 'Please select an Article' }, { status: 400 });

      const issuedQty = Math.max(1, Number(body.issued_qty) || 0);
      if (issuedQty <= 0) return NextResponse.json({ success: false, error: 'Issued Qty must be > 0' }, { status: 400 });

      const lotNo = lots.reduce((m, l) => Math.max(m, Number(l.lot_no) || 0), 0) + 1;

      // Validate & compute fabric consumption
      const reqFabs = Array.isArray(body.fabrics_used) ? body.fabrics_used : [];
      const fabricsUsed: any[] = [];
      for (const rf of reqFabs) {
        const q = Number(rf.qty) || 0;
        if (!rf.fabric_id || q <= 0) continue;
        const fab = fabrics.find((f) => f.id === rf.fabric_id);
        if (!fab) return NextResponse.json({ success: false, error: 'Selected fabric not found' }, { status: 400 });
        if (fab.status === 'upcoming') {
          return NextResponse.json({ success: false, error: `Fabric "${fab.fabric_name}" is still Upcoming (not received in stock)` }, { status: 400 });
        }
        const already = lots.reduce(
          (s, l) => s + (l.fabrics_used || []).filter((x: any) => x.fabric_id === fab.id).reduce((xs: number, x: any) => xs + (Number(x.qty) || 0), 0),
          0
        );
        const rem = Math.max(0, (Number(fab.qty) || 0) - already);
        if (q > rem + 0.01) {
          return NextResponse.json({ success: false, error: `Insufficient fabric "${fab.fabric_name}": only ${rem} ${fab.unit} left` }, { status: 400 });
        }
        fabricsUsed.push({
          fabric_id: fab.id,
          fabric_name: fab.fabric_name,
          unit: fab.unit,
          qty: q,
          rate: Number(fab.rate) || 0,
          cost: q * (Number(fab.rate) || 0),
        });
      }

      // Validate & compute raw material consumption
      const reqMats = Array.isArray(body.materials_used) ? body.materials_used : [];
      const materialsUsed: any[] = [];
      for (const rm of reqMats) {
        const q = Number(rm.qty) || 0;
        if (!rm.material_id || q <= 0) continue;
        const mat = materials.find((m) => m.id === rm.material_id);
        if (!mat) return NextResponse.json({ success: false, error: 'Selected raw material not found' }, { status: 400 });
        const already = lots.reduce(
          (s, l) => s + (l.materials_used || []).filter((x: any) => x.material_id === mat.id).reduce((xs: number, x: any) => xs + (Number(x.qty) || 0), 0),
          0
        );
        const rem = Math.max(0, (Number(mat.qty) || 0) - already);
        if (q > rem + 0.01) {
          return NextResponse.json({ success: false, error: `Insufficient raw material "${mat.item_name}": only ${rem} ${mat.unit} left` }, { status: 400 });
        }
        materialsUsed.push({
          material_id: mat.id,
          item_name: mat.item_name,
          category: mat.category,
          unit: mat.unit,
          qty: q,
          rate: Number(mat.rate) || 0,
          cost: q * (Number(mat.rate) || 0),
        });
      }

      const date = body.date || new Date().toISOString().slice(0, 10);
      const requestedOps: StageKey[] =
        Array.isArray(body.operations) && body.operations.length > 0
          ? body.operations
          : Array.isArray(article.operations) && article.operations.length > 0
            ? article.operations
            : STAGE_DEFINITIONS.map((d) => d.key);
      const activeDefs = STAGE_DEFINITIONS.filter((d) => requestedOps.includes(d.key));
      const finalDefs = activeDefs.length > 0 ? activeDefs : STAGE_DEFINITIONS;
      const firstDef = finalDefs[0];

      const firstWorker = workers.find((w) => w.id === body.cutting_worker_id);
      const firstRate = Number(body.cutting_rate ?? firstWorker?.default_rate ?? article.stage_rates?.[firstDef.key] ?? 0) || 0;

      const stages: LotStageEntry[] = finalDefs.map((def, idx) => {
        if (idx === 0) {
          return {
            stage: def.key,
            label: def.label,
            optional: def.optional,
            status: 'in_progress',
            worker_id: firstWorker?.id || '',
            worker_name: firstWorker?.name || firstDef.roleLabel,
            rate_per_pc: firstRate,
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
          rate_per_pc: Number(article.stage_rates?.[def.key] || 0) || 0,
          input_qty: 0,
          output_qty: 0,
          rejection_qty: 0,
          shortage_qty: 0,
          shortage_pct: 0,
          wage_amount: 0,
        };
      });

      let newLot: any = {
        id: `LOT-${String(lotNo).padStart(3, '0')}`,
        lot_no: lotNo,
        date,
        article_id: article.id,
        article_code: article.code,
        article_name: article.name,
        barcode: article.barcode,
        sizes: String(body.sizes || article.sizes || 'M / L / XL'),
        issued_qty: issuedQty,
        fabrics_used: fabricsUsed,
        materials_used: materialsUsed,
        stages,
        current_stage: firstDef.key,
        status: 'in_production',
        notes: String(body.notes || '').trim(),
      };
      newLot = computeLotCostsAndShortage(newLot);

      lots.unshift(newLot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'lot',
        entity_id: lotNo,
        label: `Lot #${lotNo} · ${article.code} (${issuedQty} pcs)`,
        details: `${firstDef.label}: ${firstWorker?.name || 'Unassigned'} · Fabric/pc: ${newLot.fabric_per_pc}`,
      });
      return NextResponse.json({ success: true, lot: newLot });
    }

    if (action === 'update_stage') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: 'mfg:workers', fileName: 'workers.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const workers: any[] = storeMap['mfg:workers'] || [];
      const idx = lots.findIndex((l) => Number(l.lot_no) === Number(body.lot_no));
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const stageKey = body.stage as StageKey;
      const stIdx = (lot.stages || []).findIndex((s: any) => s.stage === stageKey);
      if (stIdx === -1) return NextResponse.json({ success: false, error: 'Stage not found' }, { status: 404 });

      const stage = lot.stages[stIdx];
      const mode = body.mode as 'assign' | 'complete' | 'skip';

      // Enforce sequential order: all prior stages must be completed or skipped
      const incompletePrior = (lot.stages || []).slice(0, stIdx).find((s: any) => s.status !== 'completed' && s.status !== 'skipped');
      if (incompletePrior) {
        return NextResponse.json(
          { success: false, error: `Complete or skip "${incompletePrior.label}" first before updating "${stage.label}".` },
          { status: 400 }
        );
      }

      if (mode === 'skip') {
        if (!stage.optional) {
          return NextResponse.json({ success: false, error: `${stage.label} is a required stage and cannot be skipped` }, { status: 400 });
        }
        const carryQty = stage.input_qty || lot.issued_qty;
        lot.stages[stIdx] = {
          ...stage,
          status: 'skipped',
          input_qty: carryQty,
          output_qty: carryQty,
          shortage_qty: 0,
          shortage_pct: 0,
          wage_amount: 0,
          date_out: body.date || new Date().toISOString().slice(0, 10),
        };
        // Advance next pending stage
        const nextIdx = lot.stages.findIndex((s: any, i: number) => i > stIdx && s.status === 'pending');
        if (nextIdx !== -1) {
          lot.stages[nextIdx].status = 'in_progress';
          lot.stages[nextIdx].input_qty = carryQty;
          lot.stages[nextIdx].date_in = body.date || new Date().toISOString().slice(0, 10);
          lot.current_stage = lot.stages[nextIdx].stage;
        }
        const updated = computeLotCostsAndShortage(lot);
        lots[idx] = updated;
        await writeStore(LOTS_KEY, LOTS_FILE, lots);
        await logAudit(req, {
          action: 'STAGE',
          entity_type: 'lot',
          entity_id: lot.lot_no,
          label: `Lot #${lot.lot_no} · Skipped ${stage.label}`,
          details: `Carried ${carryQty} pcs forward`,
        });
        return NextResponse.json({ success: true, lot: updated });
      }

      // Compute maximum allowed pieces for this stage (previous completed/skipped stage output, or lot.issued_qty)
      let stageMaxQty = Math.max(1, Number(lot.issued_qty) || 1);
      for (let i = stIdx - 1; i >= 0; i--) {
        if (lot.stages[i].status === 'completed' || lot.stages[i].status === 'skipped') {
          stageMaxQty = Math.max(0, Number(lot.stages[i].output_qty) || 0);
          break;
        }
      }

      // Multi-worker / multi-tailor allocation inside the same lot
      if (Array.isArray(body.workers) && body.workers.length > 0) {
        const allocs: any[] = [];
        for (const row of body.workers) {
          const w = workers.find((x) => x.id === row.worker_id);
          const wIn = Math.max(0, Number(row.input_qty) || 0);
          if (!w || wIn <= 0) {
            return NextResponse.json({ success: false, error: 'Each worker row needs a valid Worker and Input Qty > 0' }, { status: 400 });
          }
          const wRate = row.rate_per_pc !== undefined ? Math.max(0, Number(row.rate_per_pc) || 0) : Number(w.default_rate) || 0;
          const wOut = mode === 'complete' ? Math.max(0, Number(row.output_qty) || 0) : 0;
          const wRej = mode === 'complete' ? Math.max(0, Number(row.rejection_qty) || 0) : 0;
          if (mode === 'complete' && wOut + wRej > wIn) {
            return NextResponse.json(
              { success: false, error: `${w.name}: Output (${wOut}) + Rejection (${wRej}) cannot exceed Input (${wIn})` },
              { status: 400 }
            );
          }
          const wShort = mode === 'complete' ? Math.max(0, wIn - (wOut + wRej)) : 0;
          allocs.push({
            worker_id: w.id,
            worker_name: w.name,
            input_qty: wIn,
            output_qty: wOut,
            rejection_qty: wRej,
            shortage_qty: wShort,
            rate_per_pc: wRate,
            wage_amount: wOut * wRate,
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
        const totalShort = allocs.reduce((s, a) => s + a.shortage_qty, 0);
        const totalWage = allocs.reduce((s, a) => s + a.wage_amount, 0);
        const avgRate = totalOut > 0 ? Number((totalWage / totalOut).toFixed(2)) : allocs[0].rate_per_pc;
        const summaryNames = allocs
          .map((a) => `${a.worker_name} (${mode === 'complete' ? a.output_qty : a.input_qty})`)
          .join(', ');
        const dateStamp = body.date || new Date().toISOString().slice(0, 10);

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
            entity_id: lot.lot_no,
            label: `Lot #${lot.lot_no} · ${stage.label} split across ${allocs.length} workers`,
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

        const nextIdx = lot.stages.findIndex((s: any, i: number) => i > stIdx && s.status === 'pending');
        if (nextIdx !== -1) {
          lot.stages[nextIdx].status = 'in_progress';
          lot.stages[nextIdx].input_qty = totalOut;
          lot.stages[nextIdx].date_in = dateStamp;
          lot.current_stage = lot.stages[nextIdx].stage;
        } else {
          lot.current_stage = 'completed';
        }
        const updated = computeLotCostsAndShortage(lot);
        lots[idx] = updated;
        await writeStore(LOTS_KEY, LOTS_FILE, lots);
        await logAudit(req, {
          action: 'STAGE',
          entity_type: 'lot',
          entity_id: lot.lot_no,
          label: `Lot #${lot.lot_no} · Completed ${stage.label} (${allocs.length} workers)`,
          details: `${summaryNames} · Total Out: ${totalOut} · Wages: ₹${totalWage}`,
        });
        return NextResponse.json({ success: true, lot: updated });
      }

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
          rate_per_pc: rate,
          input_qty: inputQty,
          date_in: body.date || stage.date_in || new Date().toISOString().slice(0, 10),
          notes: body.notes !== undefined ? String(body.notes) : stage.notes,
        };
        lot.current_stage = stageKey;
        const updated = computeLotCostsAndShortage(lot);
        lots[idx] = updated;
        await writeStore(LOTS_KEY, LOTS_FILE, lots);
        await logAudit(req, {
          action: 'STAGE',
          entity_type: 'lot',
          entity_id: lot.lot_no,
          label: `Lot #${lot.lot_no} · ${stage.label} assigned to ${workerName}`,
          details: `${inputQty} pcs @ ₹${rate}/pc`,
        });
        return NextResponse.json({ success: true, lot: updated });
      }

      // mode === 'complete'
      if (!workerId) return NextResponse.json({ success: false, error: 'Please select a Worker / Karigar before completing this stage' }, { status: 400 });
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
      const wageAmount = outputQty * rate;
      const dateOut = body.date || new Date().toISOString().slice(0, 10);

      lot.stages[stIdx] = {
        ...stage,
        status: 'completed',
        worker_id: workerId,
        worker_name: workerName,
        rate_per_pc: rate,
        input_qty: inputQty,
        output_qty: outputQty,
        rejection_qty: rejectionQty,
        shortage_qty: shortageQty,
        shortage_pct: shortagePct,
        wage_amount: wageAmount,
        date_in: stage.date_in || dateOut,
        date_out: dateOut,
        notes: body.notes !== undefined ? String(body.notes) : stage.notes,
      };

      const nextIdx = lot.stages.findIndex((s: any, i: number) => i > stIdx && s.status === 'pending');
      if (nextIdx !== -1) {
        lot.stages[nextIdx].status = 'in_progress';
        lot.stages[nextIdx].input_qty = outputQty;
        lot.stages[nextIdx].date_in = dateOut;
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
        entity_id: lot.lot_no,
        label: `Lot #${lot.lot_no} · Completed ${stage.label}`,
        details: `By ${workerName || 'Staff'} · Out: ${outputQty}, Rej: ${rejectionQty}, Short: ${shortageQty} (${shortagePct}%) · Wage ₹${wageAmount}`,
      });
      return NextResponse.json({ success: true, lot: updated });
    }

    if (action === 'split_lot') {
      const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
      const idx = lots.findIndex((l) => Number(l.lot_no) === Number(body.lot_no));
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

      const nextLotNo = lots.reduce((m, l) => Math.max(m, Number(l.lot_no) || 0), 0) + 1;
      const ratio = splitQty / Number(parent.issued_qty);
      const remainQty = Number(parent.issued_qty) - splitQty;

      // Adjust parent current active stage input_qty & fabrics_used proportionally
      const curIdx = parent.stages.findIndex((s: any) => s.stage === parent.current_stage);
      if (curIdx !== -1 && parent.stages[curIdx].input_qty > splitQty) {
        parent.stages[curIdx].input_qty = Math.max(1, parent.stages[curIdx].input_qty - splitQty);
      }
      const childFabrics = (parent.fabrics_used || []).map((f: any) => {
        const q = Number((f.qty * ratio).toFixed(2));
        f.qty = Number((f.qty - q).toFixed(2));
        f.cost = Number((f.qty * f.rate).toFixed(2));
        return { ...f, qty: q, cost: Number((q * f.rate).toFixed(2)) };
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
        id: `LOT-${String(nextLotNo).padStart(3, '0')}`,
        lot_no: nextLotNo,
        parent_lot_no: parent.lot_no,
        split_label: `Split from #${parent.lot_no}`,
        issued_qty: splitQty,
        fabrics_used: childFabrics,
        materials_used: childMaterials,
        stages: childStages,
        notes: String(body.notes || `Split ${splitQty} pcs from Lot #${parent.lot_no}`).trim(),
      });

      lots.unshift(childLot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'CREATE',
        entity_type: 'lot',
        entity_id: nextLotNo,
        label: `Split Lot #${parent.lot_no} → New Sub-Lot #${nextLotNo} (${splitQty} pcs)`,
        details: `Parent Lot #${parent.lot_no} remaining: ${remainQty} pcs`,
      });
      return NextResponse.json({ success: true, lot: childLot });
    }

    if (action === 'add_lot_material') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const materials: any[] = storeMap['mfg:materials'] || [];
      const idx = lots.findIndex((l) => Number(l.lot_no) === Number(body.lot_no));
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const rawItems = Array.isArray(body.items) ? body.items : [];
      const added: any[] = [];
      for (const item of rawItems) {
        const mat = materials.find((m) => m.id === item.material_id);
        const qty = Number(item.qty) || 0;
        if (!mat || qty <= 0) continue;
        added.push({
          material_id: mat.id,
          item_name: mat.item_name,
          category: mat.category,
          unit: mat.unit,
          qty,
          rate: Number(mat.rate) || 0,
          cost: Number((qty * (Number(mat.rate) || 0)).toFixed(2)),
        });
      }
      if (added.length === 0) {
        return NextResponse.json({ success: false, error: 'Select at least 1 raw material with qty > 0' }, { status: 400 });
      }

      const lot = lots[idx];
      const existing = Array.isArray(lot.materials_used) ? [...lot.materials_used] : [];
      for (const a of added) {
        const prevIdx = existing.findIndex((x) => x.material_id === a.material_id);
        if (prevIdx !== -1) {
          const nextQty = Number((Number(existing[prevIdx].qty) + a.qty).toFixed(2));
          existing[prevIdx] = {
            ...existing[prevIdx],
            qty: nextQty,
            cost: Number((nextQty * (Number(existing[prevIdx].rate) || a.rate)).toFixed(2)),
          };
        } else {
          existing.push(a);
        }
      }
      lot.materials_used = existing;
      lots[idx] = computeLotCostsAndShortage(lot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'EDIT',
        entity_type: 'lot',
        entity_id: lot.lot_no,
        label: `Added Raw Material to Lot #${lot.lot_no}`,
        details: added.map((a) => `${a.item_name} (${a.qty} ${a.unit})`).join(', '),
      });
      return NextResponse.json({ success: true, lot: lots[idx] });
    }

    if (action === 'set_lot_materials') {
      const storeMap = await readStoresBatch([
        { key: LOTS_KEY, fileName: LOTS_FILE, defaultVal: [] },
        { key: 'mfg:materials', fileName: 'materials.json', defaultVal: [] },
      ]);
      const lots: any[] = storeMap[LOTS_KEY] || [];
      const materials: any[] = storeMap['mfg:materials'] || [];
      const idx = lots.findIndex((l) => Number(l.lot_no) === Number(body.lot_no));
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const rawItems = Array.isArray(body.items) ? body.items : [];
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
        const usedInOtherLots = lots
          .filter((l) => Number(l.lot_no) !== Number(lot.lot_no))
          .reduce(
            (s, l) => s + (l.materials_used || []).filter((x: any) => x.material_id === mat.id).reduce((xs: number, x: any) => xs + (Number(x.qty) || 0), 0),
            0
          );
        const rem = Math.max(0, (Number(mat.qty) || 0) - usedInOtherLots);
        if (qty > rem + 0.01) {
          return NextResponse.json({ success: false, error: `Insufficient raw material "${mat.item_name}": only ${rem} ${mat.unit} available` }, { status: 400 });
        }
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
      lots[idx] = computeLotCostsAndShortage(lot);
      await writeStore(LOTS_KEY, LOTS_FILE, lots);
      await logAudit(req, {
        action: 'EDIT',
        entity_type: 'lot',
        entity_id: lot.lot_no,
        label: `Updated Raw Materials on Lot #${lot.lot_no}`,
        details: nextMaterials.length > 0 ? nextMaterials.map((a) => `${a.item_name} (${a.qty} ${a.unit})`).join(', ') : 'Cleared all raw materials',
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
    const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
    const idx = lots.findIndex((l) => Number(l.lot_no) === Number(body.lot_no));
    if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

    const nextQty = body.issued_qty !== undefined ? Math.max(1, Number(body.issued_qty) || 1) : lots[idx].issued_qty;
    lots[idx] = computeLotCostsAndShortage({
      ...lots[idx],
      date: body.date || lots[idx].date,
      issued_qty: nextQty,
      sizes: body.sizes !== undefined ? String(body.sizes).trim() : lots[idx].sizes,
      notes: body.notes !== undefined ? String(body.notes).trim() : lots[idx].notes,
    });
    await writeStore(LOTS_KEY, LOTS_FILE, lots);
    await logAudit(req, {
      action: 'EDIT',
      entity_type: 'lot',
      entity_id: lots[idx].lot_no,
      label: `Edited Lot #${lots[idx].lot_no} (${lots[idx].article_code})`,
      details: `Issued: ${nextQty} pcs · Date: ${lots[idx].date}`,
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
    const lotNo = searchParams.get('lot_no');
    if (!lotNo) return NextResponse.json({ success: false, error: 'Missing lot_no' }, { status: 400 });

    const lots = await readStore<any[]>(LOTS_KEY, LOTS_FILE, []);
    const target = lots.find((l) => String(l.lot_no) === String(lotNo));
    if (target) {
      await moveToTrash(req, {
        entity_type: 'lot',
        entity_id: target.lot_no,
        label: `Lot #${target.lot_no} · ${target.article_code} (${target.issued_qty} pcs)`,
        store_key: LOTS_KEY,
        store_file: LOTS_FILE,
        data: target,
      });
    }
    await writeStore(LOTS_KEY, LOTS_FILE, lots.filter((l) => String(l.lot_no) !== String(lotNo)));
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
