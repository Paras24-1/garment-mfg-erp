import { NextResponse } from 'next/server';
import { readStore } from '@/lib/storage';
import { requireAuth } from '@/lib/session';
import { STAGE_DEFINITIONS } from '@/types/erp';
import { computeArtStockCatalog, getLotCode, normalizeFabricUsage, normalizeLot } from '@/lib/lotUtils';

function buildDeterministicReply(
  query: string,
  data: {
    lots: any[];
    fabrics: any[];
    materials: any[];
    articles: any[];
    warehouseEntries: any[];
    salesReturns: any[];
    workers: any[];
    vendors: any[];
    customers: any[];
    sales: any[];
  }
): { reply: string; navigateTo?: string; actionLabel?: string } {
  const q = query.toLowerCase().trim();
  const { fabrics, materials, articles, warehouseEntries, salesReturns, workers, vendors, customers, sales } = data;
  const lots = (data.lots || []).map(normalizeLot);

  const activeLots = lots.filter((l) => l.status !== 'completed');
  const completedLots = lots.filter((l) => l.status === 'completed');

  const fabConsumed = new Map<string, number>();
  const matConsumed = new Map<string, number>();
  for (const lot of lots) {
    for (const rawF of lot.fabrics_used || []) {
      const f = normalizeFabricUsage(rawF);
      fabConsumed.set(f.fabric_id, (fabConsumed.get(f.fabric_id) || 0) + f.consumed_qty);
    }
    for (const m of lot.materials_used || []) {
      matConsumed.set(m.material_id, (matConsumed.get(m.material_id) || 0) + (Number(m.qty) || 0));
    }
  }

  const enrichedArticles = computeArtStockCatalog({
    lots,
    warehouseEntries,
    sales,
    salesReturns,
    legacyArticles: articles,
  }).map((s) => ({
    ...s,
    produced: s.produced_qty,
    sold: s.sold_qty,
    revenue: s.sold_qty * (s.wholesale_rate || 0),
    ready: s.ready_stock,
  }));

  // 1. Specific worker / customer name check
  const matchedWorker = workers.find((w) => w.name && q.includes(String(w.name).toLowerCase()));
  if (matchedWorker) {
    const earned = lots.reduce((sum, l) => {
      let stageTotal = 0;
      for (const st of l.stages || []) {
        if (st.status !== 'completed') continue;
        if (Array.isArray(st.workers) && st.workers.length > 0) {
          stageTotal += st.workers
            .filter((wa: any) => wa.worker_id === matchedWorker.id)
            .reduce((x: number, wa: any) => x + (Number(wa.wage_amount) || 0), 0);
        } else if (st.worker_id === matchedWorker.id) {
          stageTotal += Number(st.wage_amount) || 0;
        }
      }
      return sum + stageTotal;
    }, 0);
    return {
      reply: `Worker ${matchedWorker.name} (${matchedWorker.stage}):\n• Total Earned: ₹${earned.toLocaleString('en-IN')}\n• Default Rate: ₹${matchedWorker.default_rate}/pc\n• Phone: ${matchedWorker.phone || '—'}`,
      navigateTo: 'workers',
      actionLabel: 'Open Worker Accounts',
    };
  }

  const matchedCustomer = customers.find((c) => c.name && q.includes(String(c.name).toLowerCase()));
  if (matchedCustomer) {
    const custSales = sales.filter((s) => s.customer_id === matchedCustomer.id);
    const totalBilled = custSales.reduce((s, inv) => s + (Number(inv.net_amount) || 0), 0);
    const totalPaid = custSales.reduce((s, inv) => s + (Number(inv.paid_amount) || 0), 0);
    const due = Math.max(0, totalBilled - totalPaid);
    return {
      reply: `Customer ${matchedCustomer.name} (${matchedCustomer.city || '—'}):\n• Invoices: ${custSales.length}\n• Total Billed: ₹${totalBilled.toLocaleString('en-IN')}\n• Pending Due: ₹${due.toLocaleString('en-IN')}`,
      navigateTo: 'customers',
      actionLabel: 'Open Customer Accounts',
    };
  }

  // 2. Overdue / Customer Payments / Receivables / Udhar
  if (q.includes('payment') || q.includes('overdue') || q.includes('due') || q.includes('pending') || q.includes('receivable') || q.includes('udhar') || q.includes('customer') || q.includes('party')) {
    const dues = customers
      .map((c) => {
        const invs = sales.filter((s) => s.customer_id === c.id);
        const billed = invs.reduce((s, x) => s + (Number(x.net_amount) || 0), 0);
        const paid = invs.reduce((s, x) => s + (Number(x.paid_amount) || 0), 0);
        return { name: c.name, city: c.city, due: Math.max(0, billed - paid) };
      })
      .filter((x) => x.due > 0)
      .sort((a, b) => b.due - a.due);

    const totalDue = dues.reduce((s, x) => s + x.due, 0);
    if (dues.length === 0) {
      return {
        reply: 'All customer accounts are cleared! Total pending receivable is ₹0.',
        navigateTo: 'customers',
        actionLabel: 'View Customer Accounts',
      };
    }
    const lines = dues.slice(0, 6).map((d, i) => `${i + 1}. ${d.name}${d.city ? ` (${d.city})` : ''} — ₹${d.due.toLocaleString('en-IN')}`);
    return {
      reply: `Total Customer Receivables: ₹${totalDue.toLocaleString('en-IN')} across ${dues.length} party(s):\n${lines.join('\n')}`,
      navigateTo: 'customers',
      actionLabel: 'Open Customer Accounts',
    };
  }

  // 3. Low Stock / Restock / Khatam
  if (q.includes('low') || q.includes('stock') || (q.includes('short') && !q.includes('shortage')) || q.includes('khatam') || q.includes('restock') || q.includes('fabric') || q.includes('trim') || q.includes('material')) {
    const lowArts = enrichedArticles.filter((a) => a.ready < 25).sort((a, b) => a.ready - b.ready);
    const lowFabs = fabrics
      .map((f) => ({ ...f, rem: (Number(f.qty) || 0) - (fabConsumed.get(f.id) || 0) }))
      .filter((f) => f.status === 'in_stock' && f.rem < 50);
    const lowMats = materials
      .map((m) => ({ ...m, rem: (Number(m.qty) || 0) - (matConsumed.get(m.id) || 0) }))
      .filter((m) => m.rem < 100);

    const lines: string[] = [];
    lowArts.slice(0, 4).forEach((a) => lines.push(`• Art ${a.code} (${a.name}): ${a.ready} pcs ready`));
    lowFabs.slice(0, 4).forEach((f) => lines.push(`• Fabric ${f.fabric_name}: ${f.rem.toFixed(1)} ${f.unit} ${f.rem < 0 ? '(MINUS)' : 'left'}`));
    lowMats.slice(0, 4).forEach((m) => lines.push(`• ${m.category} ${m.item_name}: ${m.rem.toFixed(1)} ${m.unit} left`));

    if (lines.length === 0) {
      return {
        reply: 'All art numbers, fabrics, and trims are well stocked right now.',
        navigateTo: 'purchases',
        actionLabel: 'View Inventory',
      };
    }
    return {
      reply: `Low Stock Alert (${lowArts.length} art nos., ${lowFabs.length} fabrics, ${lowMats.length} trims):\n${lines.join('\n')}`,
      navigateTo: lowArts.length > 0 ? 'lots' : 'purchases',
      actionLabel: lowArts.length > 0 ? 'Issue Production Lot' : 'Restock Purchases',
    };
  }

  // 4. High Selling / Top Sellers / Demand
  if (q.includes('sell') || q.includes('top') || q.includes('best') || q.includes('demand') || q.includes('fast') || q.includes('bik') || q.includes('revenue')) {
    const top = [...enrichedArticles].filter((a) => a.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 5);
    if (top.length === 0) {
      return {
        reply: 'No sales invoices recorded yet. Create a Barcode POS invoice to start tracking top sellers.',
        navigateTo: 'sales',
        actionLabel: 'Open Barcode POS',
      };
    }
    const totalRev = sales.reduce((s, x) => s + (Number(x.net_amount) || 0), 0);
    const lines = top.map((a, i) => `${i + 1}. ${a.code} (${a.name}) — ${a.sold} pcs sold (₹${a.revenue.toLocaleString('en-IN')}) · ${a.ready} ready`);
    return {
      reply: `Top Selling Articles (Total Sales: ₹${totalRev.toLocaleString('en-IN')}):\n${lines.join('\n')}`,
      navigateTo: 'invoices',
      actionLabel: 'Open Sales Invoices',
    };
  }

  // 5. Shortage / Loss report
  if (q.includes('shortage') || q.includes('loss') || q.includes('nuksan')) {
    const withShort = lots
      .filter((l) => (Number(l.total_shortage_qty) || 0) > 0)
      .sort((a, b) => (Number(b.total_shortage_qty) || 0) - (Number(a.total_shortage_qty) || 0));
    if (withShort.length === 0) {
      return { reply: 'Zero piece shortages recorded across production lots so far!', navigateTo: 'lots', actionLabel: 'View Lots' };
    }
    const totalShort = withShort.reduce((s, l) => s + (Number(l.total_shortage_qty) || 0), 0);
    const lines = withShort.slice(0, 5).map((l) => `• Lot ${getLotCode(l)} (${l.art_no || l.product_name}): ${l.total_shortage_qty} pcs short (${l.total_shortage_pct || 0}%)`);
    return {
      reply: `Piece Shortage Summary (Total ${totalShort} pcs across ${withShort.length} lots):\n${lines.join('\n')}`,
      navigateTo: 'lots',
      actionLabel: 'Inspect Production Lots',
    };
  }

  // 6. WIP / Lots / Stages
  if (q.includes('lot') || q.includes('wip') || q.includes('stage') || q.includes('cutting') || q.includes('stitch') || q.includes('packing') || q.includes('production')) {
    const stageLines = STAGE_DEFINITIONS.map((st) => {
      const count = activeLots.filter((l) => l.current_stage === st.key).length;
      return count > 0 ? `• ${st.label}: ${count} lot(s)` : null;
    }).filter(Boolean);

    return {
      reply: `Production Summary:\n• Active WIP Lots: ${activeLots.length}\n• Completed Lots: ${completedLots.length}\n${
        stageLines.length > 0 ? stageLines.join('\n') : '• No lots currently in WIP stages.'
      }`,
      navigateTo: 'lots',
      actionLabel: 'Manage Production Lots',
    };
  }

  // 7. Workers / Karigar / Vendor summary
  if (q.includes('worker') || q.includes('karigar') || q.includes('master') || q.includes('tailor') || q.includes('hisaab') || q.includes('vendor')) {
    return {
      reply: `Factory Workforce & Vendors:\n• Registered Stage Workers: ${workers.length}\n• Registered Vendors: ${vendors.length}\nAsk by a specific worker name or open Worker Accounts for stage-wise balances.`,
      navigateTo: 'workers',
      actionLabel: 'Open Worker Accounts',
    };
  }

  // Default executive snapshot
  const totalSalesAmt = sales.reduce((s, x) => s + (Number(x.net_amount) || 0), 0);
  const readyTotal = enrichedArticles.reduce((s, a) => s + a.ready, 0);
  return {
    reply: `Live Factory Snapshot:\n• Active WIP Lots: ${activeLots.length} (${completedLots.length} completed)\n• Ready Stock: ${readyTotal.toLocaleString('en-IN')} pcs across ${enrichedArticles.length} art numbers\n• Sales Invoices: ${sales.length} (₹${totalSalesAmt.toLocaleString('en-IN')})\n• Customers: ${customers.length} · Workers: ${workers.length} · Vendors: ${vendors.length}\n\nTry asking: "pending customer payments", "low stock items", "top selling articles", "WIP stage status", or "shortage report".`,
    navigateTo: 'overview',
    actionLabel: 'Refresh Overview',
  };
}

export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { query } = await req.json();
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery) {
      return NextResponse.json({ success: false, error: 'Please enter a question.' }, { status: 400 });
    }

    const [lots, fabrics, materials, articles, warehouseEntries, salesReturns, workers, vendors, customers, sales] = await Promise.all([
      readStore<any[]>('mfg:lots', 'lots.json', []),
      readStore<any[]>('mfg:fabrics', 'fabrics.json', []),
      readStore<any[]>('mfg:materials', 'materials.json', []),
      readStore<any[]>('mfg:articles', 'articles.json', []),
      readStore<any[]>('mfg:warehouse_entries', 'warehouse_entries.json', []),
      readStore<any[]>('mfg:sales_returns', 'sales_returns.json', []),
      readStore<any[]>('mfg:workers', 'workers.json', []),
      readStore<any[]>('mfg:vendors', 'vendors.json', []),
      readStore<any[]>('mfg:customers', 'customers.json', []),
      readStore<any[]>('mfg:sales', 'sales.json', []),
    ]);

    const result = buildDeterministicReply(cleanQuery, {
      lots,
      fabrics,
      materials,
      articles,
      warehouseEntries,
      salesReturns,
      workers,
      vendors,
      customers,
      sales,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
