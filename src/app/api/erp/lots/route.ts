import { NextResponse } from 'next/server';
import { readStore, writeStore } from '@/lib/storage';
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
  const finalPacked = packingStage && packingStage.status === 'completed' ? Number(packingStage.output_qty) || 0 : 0;
  const denom = finalPacked > 0 ? finalPacked : issued;

  const fabPerPc = Number((totalFabQty / issued).toFixed(3));
  const fabCostPerPc = Number((totalFabCost / denom).toFixed(2));
  const matCostPerPc = Number((totalMatCost / denom).toFixed(2));
  const labourCostPerPc = Number((totalLabour / denom).toFixed(2));

  const totalShortageQty = finalPacked > 0 ? Math.max(0, issued - finalPacked) : 0;
  const totalShortagePct = finalPacked > 0 ? Number(((totalShortageQty / issued) * 100).toFixed(2)) : 0;

  return {
    ...lot,
    total_fabric_qty: Number(totalFabQty.toFixed(2)),
    fabric_per_pc: fabPerPc,
    fabric_cost_per_pc: fabCostPerPc,
    material_cost_per_pc: matCostPerPc,
    labour_cost_per_pc: labourCostPerPc,
    total_cost_per_pc: Number((fabCostPerPc + matCostPerPc + labourCostPerPc).toFixed(2)),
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
      const [lots, articles, fabrics, materials, workers] = await Promise.all([
        readStore<any[]>(LOTS_KEY, LOTS_FILE, []),
        readStore<any[]>('mfg:articles', 'articles.json', []),
        readStore<any[]>('mfg:fabrics', 'fabrics.json', []),
        readStore<any[]>('mfg:materials', 'materials.json', []),
        readStore<any[]>('mfg:workers', 'workers.json', []),
      ]);

      const article = articles.find((a) => a.id === body.article_id);
      if (!article) return NextResponse.json({ success: false, error: 'Please select an Article' }, { status: 400 });

      const issuedQty = Math.max(1, Number(body.issued_qty) || 0);
      if (issuedQty <= 0) return NextResponse.json({ success: false, error: 'Issued Qty must be > 0' }, { status: 400 });

      const lotNo = Number(body.lot_no) || lots.reduce((m, l) => Math.max(m, Number(l.lot_no) || 0), 0) + 1;
      if (lots.some((l) => Number(l.lot_no) === lotNo)) {
        return NextResponse.json({ success: false, error: `Lot #${lotNo} already exists` }, { status: 400 });
      }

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
      const cuttingMaster = workers.find((w) => w.id === body.cutting_worker_id);
      const cuttingRate = Number(body.cutting_rate ?? cuttingMaster?.default_rate ?? article.stage_rates?.cutting ?? 0) || 0;

      const stages: LotStageEntry[] = STAGE_DEFINITIONS.map((def, idx) => {
        if (idx === 0) {
          return {
            stage: def.key,
            label: def.label,
            optional: def.optional,
            status: 'in_progress',
            worker_id: cuttingMaster?.id || '',
            worker_name: cuttingMaster?.name || 'Cutting Master',
            rate_per_pc: cuttingRate,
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
        current_stage: 'cutting',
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
        details: `Cutting: ${cuttingMaster?.name || 'Unassigned'} · Fabric/pc: ${newLot.fabric_per_pc}`,
      });
      return NextResponse.json({ success: true, lot: newLot });
    }

    if (action === 'update_stage') {
      const [lots, workers] = await Promise.all([
        readStore<any[]>(LOTS_KEY, LOTS_FILE, []),
        readStore<any[]>('mfg:workers', 'workers.json', []),
      ]);
      const idx = lots.findIndex((l) => Number(l.lot_no) === Number(body.lot_no));
      if (idx === -1) return NextResponse.json({ success: false, error: 'Lot not found' }, { status: 404 });

      const lot = lots[idx];
      const stageKey = body.stage as StageKey;
      const stIdx = (lot.stages || []).findIndex((s: any) => s.stage === stageKey);
      if (stIdx === -1) return NextResponse.json({ success: false, error: 'Stage not found' }, { status: 404 });

      const stage = lot.stages[stIdx];
      const mode = body.mode as 'assign' | 'complete' | 'skip';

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

      const worker = workers.find((w) => w.id === body.worker_id);
      const workerName = worker?.name || stage.worker_name || '';
      const workerId = worker?.id || stage.worker_id || '';
      const rate = body.rate_per_pc !== undefined ? Math.max(0, Number(body.rate_per_pc) || 0) : stage.rate_per_pc;
      const inputQty = Math.max(1, Number(body.input_qty ?? stage.input_qty ?? lot.issued_qty) || 1);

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

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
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
