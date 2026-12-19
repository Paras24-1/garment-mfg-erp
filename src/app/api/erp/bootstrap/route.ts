import { NextResponse } from 'next/server';
import { readStore } from '@/lib/storage';
import { requireAuth } from '@/lib/session';

export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;
  try {
    const [
      vendors,
      fabrics,
      materials,
      articles,
      workers,
      lots,
      vendorPayments,
      workerPayments,
      customers,
      sales,
      customerPayments,
      users,
      warehouseEntries,
    ] = await Promise.all([
      readStore<any[]>('mfg:vendors', 'vendors.json', []),
      readStore<any[]>('mfg:fabrics', 'fabrics.json', []),
      readStore<any[]>('mfg:materials', 'materials.json', []),
      readStore<any[]>('mfg:articles', 'articles.json', []),
      readStore<any[]>('mfg:workers', 'workers.json', []),
      readStore<any[]>('mfg:lots', 'lots.json', []),
      readStore<any[]>('mfg:vendor_payments', 'vendor_payments.json', []),
      readStore<any[]>('mfg:worker_payments', 'worker_payments.json', []),
      readStore<any[]>('mfg:customers', 'customers.json', []),
      readStore<any[]>('mfg:sales', 'sales.json', []),
      readStore<any[]>('mfg:customer_payments', 'customer_payments.json', []),
      readStore<any[]>('mfg:users', 'users.json', []),
      readStore<any[]>('mfg:warehouse_entries', 'warehouse_entries.json', []),
    ]);

    const fabConsumedMap = new Map<string, number>();
    const matConsumedMap = new Map<string, number>();
    const articleProducedMap = new Map<string, number>();
    const workerStatsMap = new Map<string, { lots: Set<number>; pcs: number; shortage: number; earned: number }>();

    for (const lot of lots) {
      for (const f of lot.fabrics_used || []) {
        fabConsumedMap.set(f.fabric_id, (fabConsumedMap.get(f.fabric_id) || 0) + (Number(f.qty) || 0));
      }
      for (const m of lot.materials_used || []) {
        matConsumedMap.set(m.material_id, (matConsumedMap.get(m.material_id) || 0) + (Number(m.qty) || 0));
      }
      if (lot.status === 'completed' || Number(lot.final_packed_qty) > 0) {
        const key = lot.article_id || lot.article_code;
        articleProducedMap.set(key, (articleProducedMap.get(key) || 0) + (Number(lot.final_packed_qty) || 0));
      }
      for (const st of lot.stages || []) {
        if (st.worker_id && st.status === 'completed') {
          const cur = workerStatsMap.get(st.worker_id) || { lots: new Set(), pcs: 0, shortage: 0, earned: 0 };
          cur.lots.add(Number(lot.lot_no));
          cur.pcs += Number(st.output_qty) || 0;
          cur.shortage += Number(st.shortage_qty) || 0;
          cur.earned += Number(st.wage_amount) || 0;
          workerStatsMap.set(st.worker_id, cur);
        }
      }
    }

    const enrichedFabrics = fabrics.map((f) => {
      const consumed = fabConsumedMap.get(f.id) || 0;
      const qty = Number(f.qty) || 0;
      return {
        ...f,
        consumed_qty: Number(consumed.toFixed(2)),
        remaining_qty: Math.max(0, Number((qty - consumed).toFixed(2))),
      };
    });

    const enrichedMaterials = materials.map((m) => {
      const consumed = matConsumedMap.get(m.id) || 0;
      const qty = Number(m.qty) || 0;
      return {
        ...m,
        consumed_qty: Number(consumed.toFixed(2)),
        remaining_qty: Math.max(0, Number((qty - consumed).toFixed(2))),
      };
    });

    const articleSoldMap = new Map<string, number>();
    for (const inv of sales) {
      for (const it of inv.items || []) {
        const key = it.article_id || it.article_code;
        articleSoldMap.set(key, (articleSoldMap.get(key) || 0) + (Number(it.qty) || 0));
      }
    }

    const articleDirectMap = new Map<string, number>();
    for (const we of warehouseEntries) {
      const key = we.article_id || we.article_code;
      articleDirectMap.set(key, (articleDirectMap.get(key) || 0) + (Number(we.qty) || 0));
    }

    const enrichedArticles = articles.map((a) => {
      const lotProduced = articleProducedMap.get(a.id) || articleProducedMap.get(a.code) || 0;
      const directAdded = articleDirectMap.get(a.id) || articleDirectMap.get(a.code) || 0;
      const produced = lotProduced + directAdded;
      const sold = articleSoldMap.get(a.id) || articleSoldMap.get(a.code) || 0;
      return {
        ...a,
        lot_produced_qty: lotProduced,
        direct_stock_qty: directAdded,
        produced_qty: produced,
        sold_qty: sold,
        ready_stock: Math.max(0, produced - sold),
      };
    });

    const enrichedVendors = vendors.map((v) => {
      const fabBilled = fabrics.filter((f) => f.vendor_id === v.id).reduce((s, f) => s + (Number(f.total_amount) || 0), 0);
      const matBilled = materials.filter((m) => m.vendor_id === v.id).reduce((s, m) => s + (Number(m.total_amount) || 0), 0);
      const totalBilled = fabBilled + matBilled;
      const totalPaid = vendorPayments.filter((p) => p.vendor_id === v.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
      return {
        ...v,
        total_billed: totalBilled,
        total_paid: totalPaid,
        balance_due: totalBilled - totalPaid,
      };
    });

    const enrichedWorkers = workers.map((w) => {
      const st = workerStatsMap.get(w.id);
      const totalEarned = st ? st.earned : 0;
      const totalPaid = workerPayments.filter((p) => p.worker_id === w.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
      return {
        ...w,
        lots_count: st ? st.lots.size : 0,
        pcs_completed: st ? st.pcs : 0,
        shortage_pcs: st ? st.shortage : 0,
        total_earned: totalEarned,
        total_paid: totalPaid,
        balance_due: totalEarned - totalPaid,
      };
    });

    const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const enrichedSales = sales.map((inv) => {
      const paidOnInv =
        (Number(inv.paid_amount) || 0) +
        customerPayments.filter((cp) => cp.invoice_id === inv.id).reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
      const net = Number(inv.net_amount) || 0;
      const bal = Math.max(0, net - paidOnInv);
      const dueMs = inv.due_date ? new Date(inv.due_date).getTime() : todayMs;
      const daysOverdue = bal > 0 ? Math.max(0, Math.floor((todayMs - dueMs) / 86400000)) : 0;
      return {
        ...inv,
        paid_amount: paidOnInv,
        balance_due: bal,
        status: bal <= 0 ? 'Paid' : paidOnInv > 0 ? 'Partial' : 'Pending',
        days_overdue: daysOverdue,
      };
    });

    const enrichedCustomers = customers.map((c) => {
      const custSales = enrichedSales.filter((s) => s.customer_id === c.id);
      const totalSales = custSales.reduce((s, i) => s + (Number(i.net_amount) || 0), 0);
      const totalDirectPaid = custSales.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
      const unlinkedReceipts = customerPayments
        .filter((cp) => cp.customer_id === c.id && !cp.invoice_id)
        .reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
      const totalReceived = totalDirectPaid + unlinkedReceipts;
      const balanceDue = Math.max(0, totalSales - totalReceived);
      const overdueInvoices = custSales.filter((s) => s.balance_due > 0 && (s.days_overdue || 0) > 0);
      const overdueAmount = overdueInvoices.reduce((s, i) => s + i.balance_due, 0);
      const maxDaysOverdue = overdueInvoices.reduce((m, i) => Math.max(m, i.days_overdue || 0), 0);
      return {
        ...c,
        total_sales: totalSales,
        total_received: totalReceived,
        balance_due: balanceDue,
        overdue_amount: overdueAmount,
        max_days_overdue: maxDaysOverdue,
      };
    });

    const safeUsers =
      auth.user.role === 'owner'
        ? users.map(({ passwordHash, password, pin, ...u }: any) => ({
            ...u,
            hasPassword: Boolean(passwordHash || password),
            hasPin: Boolean(pin),
          }))
        : [];

    return NextResponse.json({
      success: true,
      vendors: enrichedVendors,
      fabrics: enrichedFabrics,
      materials: enrichedMaterials,
      articles: enrichedArticles,
      workers: enrichedWorkers,
      lots,
      vendorPayments,
      workerPayments,
      customers: enrichedCustomers,
      sales: enrichedSales,
      customerPayments,
      users: safeUsers,
      warehouseEntries,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
