'use client';

import React from 'react';
import {
  AlertTriangle,
  IndianRupee,
  Layers,
  Package,
  Scissors,
  TrendingUp,
  Users,
  CheckCircle2,
  ArrowRight,
  MessageSquare,
  Flame,
  Award,
  PackageX,
} from 'lucide-react';
import {
  Customer,
  FabricPurchase,
  MaterialPurchase,
  ProductionLot,
  SalesInvoice,
  STAGE_DEFINITIONS,
  Vendor,
  Worker,
} from '@/types/erp';

export default function DashboardOverview({
  lots,
  fabrics,
  materials,
  articles,
  workers,
  vendors,
  customers,
  sales,
  onNavigate,
  onQuickReceivePayment,
}: {
  lots: ProductionLot[];
  fabrics: FabricPurchase[];
  materials: MaterialPurchase[];
  articles: any[];
  workers: Worker[];
  vendors: Vendor[];
  customers: Customer[];
  sales: SalesInvoice[];
  onNavigate: (tab: string) => void;
  onQuickReceivePayment: (cust: Customer) => void;
}) {
  const activeLots = lots.filter((l) => l.status !== 'completed');
  const wipPcs = activeLots.reduce((s, l) => s + (Number(l.issued_qty) || 0), 0);
  const readyStock = articles.reduce((s, a) => s + (Number(a.ready_stock) || 0), 0);
  const totalReceivable = customers.reduce((s, c) => s + (Number(c.balance_due) || 0), 0);
  const overdueCustomers = customers
    .filter((c) => (Number(c.balance_due) || 0) > 0)
    .sort((a, b) => (b.max_days_overdue || 0) - (a.max_days_overdue || 0));
  const totalVendorPayable = vendors.reduce((s, v) => s + Math.max(0, Number(v.balance_due) || 0), 0);
  const totalWorkerPayable = workers.reduce((s, w) => s + Math.max(0, Number(w.balance_due) || 0), 0);

  const lowFabrics = fabrics.filter((f) => f.status === 'in_stock' && f.remaining_qty < 50);
  const lowMaterials = materials.filter((m) => m.remaining_qty < 100);

  // Article-level sales & demand intelligence
  const salesByArticle = new Map<string, { qty: number; revenue: number; orders: number }>();
  for (const inv of sales) {
    for (const item of inv.items || []) {
      const key = item.article_id || item.article_code;
      const prev = salesByArticle.get(key) || { qty: 0, revenue: 0, orders: 0 };
      salesByArticle.set(key, {
        qty: prev.qty + (Number(item.qty) || 0),
        revenue: prev.revenue + (Number(item.amount) || (Number(item.qty) || 0) * (Number(item.rate) || 0)),
        orders: prev.orders + 1,
      });
    }
  }

  const wipByArticle = new Map<string, number>();
  for (const lot of activeLots) {
    const key = String(lot.art_no || lot.article_code || lot.lot_code || lot.id).trim().toUpperCase();
    wipByArticle.set(key, (wipByArticle.get(key) || 0) + (Number(lot.issued_qty) || 0));
  }

  const articleMetrics = articles.map((a) => {
    const s = salesByArticle.get(a.id) || salesByArticle.get(a.code) || { qty: Number(a.sold_qty) || 0, revenue: 0, orders: 0 };
    const ready = Number(a.ready_stock) || 0;
    const wip = wipByArticle.get(a.id) || 0;
    const soldQty = Math.max(s.qty, Number(a.sold_qty) || 0);
    const revenue = s.revenue || soldQty * (Number(a.wholesale_rate) || 0);
    const shortageGap = soldQty - ready;
    return {
      ...a,
      soldQty,
      revenue,
      orders: s.orders,
      ready,
      wip,
      shortageGap,
    };
  });

  const highSellingItems = [...articleMetrics]
    .filter((a) => a.soldQty > 0)
    .sort((a, b) => b.soldQty - a.soldQty)
    .slice(0, 5);
  const topSellerQty = highSellingItems[0]?.soldQty || 1;

  const highDemandItems = [...articleMetrics]
    .filter((a) => a.soldQty > 0 && (a.ready < 25 || a.soldQty >= a.ready))
    .sort((a, b) => b.shortageGap - a.shortageGap || b.soldQty - a.soldQty)
    .slice(0, 5);

  const lowStockArticles = [...articleMetrics]
    .filter((a) => a.ready < 25)
    .sort((a, b) => a.ready - b.ready)
    .slice(0, 5);

  const kpis = [
    {
      tab: 'lots',
      label: 'Active WIP Lots',
      value: String(activeLots.length),
      sub: `${wipPcs.toLocaleString('en-IN')} pcs in production`,
      icon: Scissors,
      grad: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
      valCls: 'text-indigo-600',
    },
    {
      tab: 'warehouse',
      label: 'Final Ready Stock',
      value: `${readyStock.toLocaleString('en-IN')} pcs`,
      sub: `Across ${articles.length} art numbers`,
      icon: Package,
      grad: 'linear-gradient(135deg,#10b981,#059669)',
      valCls: 'text-emerald-600',
    },
    {
      tab: 'customers',
      label: 'Customer Receivables',
      value: `₹${totalReceivable.toLocaleString('en-IN')}`,
      sub: `${overdueCustomers.length} party payment(s) pending`,
      icon: IndianRupee,
      grad: 'linear-gradient(135deg,#f43f5e,#e11d48)',
      valCls: 'text-rose-600',
    },
    {
      tab: 'workers',
      label: 'Worker Payables',
      value: `₹${totalWorkerPayable.toLocaleString('en-IN')}`,
      sub: `${workers.length} stage operators`,
      icon: Users,
      grad: 'linear-gradient(135deg,#f59e0b,#d97706)',
      valCls: 'text-amber-600',
    },
    {
      tab: 'purchases',
      label: 'Vendor Payables',
      value: `₹${totalVendorPayable.toLocaleString('en-IN')}`,
      sub: 'Fabric & raw material bills',
      icon: Layers,
      grad: 'linear-gradient(135deg,#0ea5e9,#0284c7)',
      valCls: 'text-sky-600',
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <button key={k.tab} onClick={() => onNavigate(k.tab)} className="erp-card erp-card-hover text-left p-3 sm:p-4">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">{k.label}</span>
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0" style={{ background: k.grad }}>
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </div>
              </div>
              <div className={`text-lg sm:text-2xl font-black mt-2 truncate ${k.valCls}`}>{k.value}</div>
              <div className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 font-medium truncate">{k.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Flagged Pending Customer Payments */}
      <div className="erp-card overflow-hidden">
        <div className="px-5 py-3.5 border-b flex items-center justify-between bg-gradient-to-r from-rose-50 via-rose-50/50 to-transparent">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-sm">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-black text-rose-950">Pending &amp; Overdue Customer Payments</div>
              <div className="text-[11px] text-rose-700">Flagged receivables from direct sales invoices</div>
            </div>
          </div>
          <button onClick={() => onNavigate('customers')} className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1">
            Open Accounts <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        {overdueCustomers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" /> All customer payments are cleared!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-4 py-2.5 text-left">Customer</th>
                  <th className="px-4 py-2.5 text-left">City / Phone</th>
                  <th className="px-4 py-2.5 text-right">Total Billed</th>
                  <th className="px-4 py-2.5 text-right">Received</th>
                  <th className="px-4 py-2.5 text-right">Pending Balance</th>
                  <th className="px-4 py-2.5 text-center">Overdue Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overdueCustomers.map((c) => {
                  const isOverdue = (c.max_days_overdue || 0) > 0;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 font-bold">{c.name}</td>
                      <td className="px-4 py-2.5 text-slate-500">{c.city || '—'} {c.phone ? `· ${c.phone}` : ''}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">₹{(c.total_sales || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600 font-semibold">₹{(c.total_received || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-right font-black text-rose-600">₹{(c.balance_due || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                          isOverdue ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {isOverdue ? `${c.max_days_overdue}d OVERDUE` : 'Due Soon'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          onClick={() => onQuickReceivePayment(c)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          Receive
                        </button>
                        {c.phone && (
                          <a
                            href={`https://wa.me/91${c.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                              `Namaste ${c.name}, reminder for pending payment of ₹${(c.balance_due || 0).toLocaleString('en-IN')}. Please clear at your earliest.`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold"
                          >
                            <MessageSquare className="w-3 h-3" /> Remind
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 8-Stage WIP Pipeline */}
      <div className="erp-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-black flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600" /> 8-Stage Factory Pipeline (Live WIP)
            </div>
            <div className="text-[11px] text-slate-500">Cutting → Print/Emb → Tailor Stitching → Overlock → Kaj-Button → Washing → Pressman → Packing</div>
          </div>
          <button onClick={() => onNavigate('lots')} className="text-xs font-bold text-indigo-600 hover:underline">
            Manage Lots →
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {STAGE_DEFINITIONS.map((st, idx) => {
            const lotsAtStage = activeLots.filter((l) => l.current_stage === st.key);
            const pcsAtStage = lotsAtStage.reduce((s, l) => {
              const entry = (l.stages || []).find((x) => x.stage === st.key);
              return s + (Number(entry?.input_qty) || Number(l.issued_qty) || 0);
            }, 0);
            return (
              <button
                key={st.key}
                onClick={() => onNavigate('lots')}
                className="text-left rounded-xl border p-3 bg-gradient-to-b from-slate-50 to-white hover:border-indigo-400 hover:shadow-sm transition"
              >
                <div className="text-[10px] font-black text-indigo-600 uppercase">Stage {idx + 1}</div>
                <div className="text-xs font-bold text-slate-900 mt-0.5 truncate">{st.label}</div>
                <div className="text-xl font-black text-slate-900 mt-1.5">
                  {lotsAtStage.length} <span className="text-[10px] font-semibold text-slate-400">lots</span>
                </div>
                <div className="text-[11px] font-semibold text-slate-500">{pcsAtStage.toLocaleString('en-IN')} pcs</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Merchandising & Inventory Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* High Selling Items */}
        <div className="erp-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-black flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                <Award className="w-4 h-4" />
              </div>
              High Selling Items
            </div>
            <button onClick={() => onNavigate('invoices')} className="text-[11px] font-bold text-indigo-600 hover:underline">
              Invoices →
            </button>
          </div>
          {highSellingItems.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No sales recorded yet. Create a Barcode POS invoice to track top sellers.</div>
          ) : (
            <div className="space-y-2.5">
              {highSellingItems.map((item, idx) => (
                <div key={item.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-black text-[10px] mr-1.5">
                        #{idx + 1}
                      </span>
                      <span className="font-bold text-slate-900">{item.code}</span>
                      <span className="text-slate-500 ml-1 truncate">· {item.name}</span>
                    </div>
                    <span className="font-black text-emerald-700 shrink-0">{item.soldQty} pcs</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500"
                      style={{ width: `${Math.max(12, Math.round((item.soldQty / topSellerQty) * 100))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold">
                    <span>Rev: ₹{item.revenue.toLocaleString('en-IN')}</span>
                    <span>Ready Stock: {item.ready} pcs</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* High Demand / Reorder Watch */}
        <div className="erp-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-black flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-orange-500 text-white flex items-center justify-center">
                <Flame className="w-4 h-4" />
              </div>
              High Demand &amp; Reorder
            </div>
            <button onClick={() => onNavigate('lots')} className="text-[11px] font-bold text-indigo-600 hover:underline">
              Issue Lot →
            </button>
          </div>
          {highDemandItems.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No high-demand stockout risks right now.</div>
          ) : (
            <div className="space-y-2.5">
              {highDemandItems.map((item) => {
                const urgent = item.ready === 0 || item.soldQty > item.ready;
                return (
                  <div key={item.id} className="p-2.5 rounded-xl bg-orange-50/70 border border-orange-200/80 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {item.code} · {item.name}
                      </div>
                      <div className="text-[10px] text-slate-600 font-semibold mt-0.5">
                        Sold: {item.soldQty} pcs · Ready: {item.ready} pcs · WIP: {item.wip} pcs
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                      urgent ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {item.ready === 0 ? 'STOCKOUT' : urgent ? 'HIGH DEMAND' : 'REORDER'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Low Stock Items (Articles, Fabrics & Trims) */}
        <div className="erp-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-black flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center">
                <PackageX className="w-4 h-4" />
              </div>
              Low Stock Items
            </div>
            <button onClick={() => onNavigate('purchases')} className="text-[11px] font-bold text-indigo-600 hover:underline">
              Restock →
            </button>
          </div>
          {lowStockArticles.length === 0 && lowFabrics.length === 0 && lowMaterials.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">All articles, fabrics &amp; trims are well stocked.</div>
          ) : (
            <div className="space-y-2 text-xs">
              {lowStockArticles.map((a) => (
                <div key={a.id} className="flex items-center justify-between p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                  <span className="font-bold text-rose-950 truncate pr-2">Article: {a.code} ({a.name})</span>
                  <span className="font-black text-rose-600 shrink-0">
                    {a.ready === 0 ? '0 pcs (OUT)' : `${a.ready} pcs left`}
                  </span>
                </div>
              ))}
              {lowFabrics.map((f) => (
                <div key={f.id} className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="font-bold text-amber-900 truncate pr-2">Fabric: {f.fabric_name}</span>
                  <span className="font-black text-rose-600 shrink-0">
                    {f.remaining_qty} {f.unit} {Number(f.remaining_qty) < 0 ? '(MINUS)' : 'left'}
                  </span>
                </div>
              ))}
              {lowMaterials.map((m) => (
                <div key={m.id} className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="font-bold text-amber-900 truncate pr-2">{m.category}: {m.item_name}</span>
                  <span className="font-black text-rose-600 shrink-0">{m.remaining_qty} {m.unit} left</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Sales Invoices */}
      <div className="erp-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-black">Recent Sales Invoices ({sales.length})</div>
          <button onClick={() => onNavigate('invoices')} className="text-xs font-bold text-indigo-600 hover:underline">
            All Invoices →
          </button>
        </div>
        {sales.length === 0 ? (
          <div className="text-xs text-slate-400 py-4 text-center">No direct sales invoices yet.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            {sales.slice(0, 6).map((inv) => (
              <div key={inv.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="font-mono font-bold text-indigo-700">{inv.invoice_no}</span>
                  <span className="ml-2 font-bold text-slate-800">{inv.customer_name}</span>
                  <span className="ml-2 text-slate-500">({inv.total_qty} pcs)</span>
                </div>
                <div className="text-right">
                  <span className="font-black text-slate-900">₹{inv.net_amount.toLocaleString('en-IN')}</span>
                  <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    inv.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                  }`}>{inv.status}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
