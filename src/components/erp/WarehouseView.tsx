'use client';

import React, { useState } from 'react';
import { Package, Plus, Trash2, Warehouse, X, ArrowUpRight, ArrowDownRight, Download, Edit3, Clock, Layers } from 'lucide-react';
import { downloadCsv } from '@/lib/exportCsv';
import BulkActionBar from '@/components/erp/BulkActionBar';

export default function WarehouseView({
  articles,
  warehouseEntries,
  lots = [],
  sales = [],
  canDelete,
  onRefresh,
  onToast,
}: {
  articles: any[];
  warehouseEntries: any[];
  lots?: any[];
  sales?: any[];
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [whArtNo, setWhArtNo] = useState('');
  const [whProductName, setWhProductName] = useState('');
  const [whSize, setWhSize] = useState('');
  const [whWholesale, setWhWholesale] = useState('');
  const [qty, setQty] = useState('');
  const [entryType, setEntryType] = useState<'direct_in' | 'opening' | 'adjustment'>('direct_in');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editEntryId, setEditEntryId] = useState<string | null>(null);

  const totalReadyPcs = articles.reduce((s, a) => s + (Number(a.ready_stock) || 0), 0);
  const totalValue = articles.reduce((s, a) => s + (Number(a.ready_stock) || 0) * (Number(a.wholesale_rate) || 0), 0);
  const totalDirectAdded = warehouseEntries.reduce((s, e) => s + (Number(e.qty) || 0), 0);
  const outOfStockCount = articles.filter((a) => (Number(a.ready_stock) || 0) <= 0).length;

  const incomingLots = lots
    .filter((l) => l.status !== 'completed' && !(Number(l.final_packed_qty) > 0))
    .map((l) => {
      const stages = Array.isArray(l.stages) ? l.stages : [];
      const activeStage = stages.find((s: any) => s.status === 'in_progress') || stages.find((s: any) => s.status === 'pending');
      const completedStages = stages.filter((s: any) => s.status === 'completed' && Number(s.output_qty) > 0);
      const lastCompleted = completedStages[completedStages.length - 1];
      const expectedQty = lastCompleted ? Number(lastCompleted.output_qty) : Number(l.issued_qty) || 0;
      return {
        ...l,
        current_stage_label: activeStage?.label || l.current_stage || 'In Production',
        incoming_qty: expectedQty,
      };
    });
  const completedLots = lots.filter((l) => l.status === 'completed' || Number(l.final_packed_qty) > 0);
  const totalIncomingPcs = incomingLots.reduce((s, l) => s + (Number(l.incoming_qty) || 0), 0);

  const stockOutRows = sales.flatMap((inv) =>
    (Array.isArray(inv.items) ? inv.items : []).map((it: any, idx: number) => ({
      key: `${inv.id}-${idx}`,
      date: String(inv.date || '').slice(0, 10),
      invoice_no: inv.invoice_no || inv.id,
      customer_name: inv.customer_name || 'Customer',
      article_code: it.article_code || '',
      article_name: it.article_name || '',
      qty: Number(it.qty) || 0,
      rate: Number(it.rate) || 0,
      amount: Number(it.amount) || (Number(it.qty) || 0) * (Number(it.rate) || 0),
    }))
  );
  const totalStockOutPcs = stockOutRows.reduce((s, r) => s + r.qty, 0);

  const getProductAvgCostPerPc = (a: any) => {
    const prodLots = lots.filter(
      (l) => (l.article_id === a.id || l.article_code === a.code) && (Number(l.total_cost_per_pc ?? l.cost_per_pc) || 0) > 0
    );
    if (prodLots.length === 0) return 0;
    const totalCost = prodLots.reduce((s, l) => {
      const c = Number(l.total_cost_per_pc ?? l.cost_per_pc) || 0;
      const q = Number(l.final_packed_qty || l.issued_qty) || 1;
      return s + c * q;
    }, 0);
    const totalQty = prodLots.reduce((s, l) => s + (Number(l.final_packed_qty || l.issued_qty) || 1), 0);
    return totalQty > 0 ? Number((totalCost / totalQty).toFixed(2)) : 0;
  };

  const filteredArticles = articles.filter((a) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      String(a.code).toLowerCase().includes(q) ||
      String(a.name).toLowerCase().includes(q) ||
      String(a.barcode).toLowerCase().includes(q)
    );
  });

  const handleAddDirectStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whArtNo.trim()) {
      onToast('Enter an Art Number');
      return;
    }
    const res = await fetch('/api/erp/warehouse', {
      method: editEntryId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(editEntryId ? { id: editEntryId } : {}),
        art_no: whArtNo.trim(),
        product_name: whProductName.trim() || whArtNo.trim(),
        size: whSize.trim(),
        wholesale_rate: Number(whWholesale) || 0,
        qty: Number(qty) || 0,
        entry_type: entryType,
        date,
        notes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(editEntryId ? `Updated ${json.entry.id}` : `Added +${json.entry.qty} pcs direct ready stock for Art #${json.entry.art_no || json.entry.article_code}`);
      setShowModal(false);
      setEditEntryId(null);
      setWhArtNo('');
      setWhProductName('');
      setWhSize('');
      setWhWholesale('');
      setQty('');
      setNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed to save ready stock');
    }
  };

  const handleDeleteEntry = async (id: string, label: string) => {
    if (!canDelete) return;
    if (!window.confirm(`Move ${label} to Trash?`)) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/erp/warehouse?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        onToast(`Moved ${label} to Trash`);
        setSelectedIds((p) => p.filter((x) => x !== id));
        await onRefresh();
      } else {
        onToast(json.error || 'Delete failed');
      }
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkDeleteEntries = async () => {
    for (const id of selectedIds) {
      await fetch(`/api/erp/warehouse?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    onToast(`Moved ${selectedIds.length} stock entr(y/ies) to Trash`);
    setSelectedIds([]);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Header & CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
            <Warehouse className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900">Warehouse &amp; Ready Stock</h2>
            <p className="text-[11px] text-slate-500">Live finished inventory from Production Lots + Direct Ready Stock entries</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() =>
              downloadCsv(
                `warehouse-stock-${new Date().toISOString().slice(0, 10)}.csv`,
                ['Product Code', 'Name', 'Barcode', 'From Lots', 'Direct Entry', 'Sold', 'Ready Stock', 'Avg Cost / Pc', 'Wholesale Value'],
                filteredArticles.map((a) => [a.code, a.name, a.barcode, a.lot_produced_qty ?? a.produced_qty ?? 0, a.direct_stock_qty || 0, a.sold_qty || 0, a.ready_stock || 0, getProductAvgCostPerPc(a), (a.ready_stock || 0) * (a.wholesale_rate || 0)])
              )
            }
            className="px-3.5 py-2.5 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={() => {
              setEditEntryId(null);
              setWhArtNo('');
              setWhProductName('');
              setWhSize('');
              setWhWholesale('');
              setQty('');
              setNotes('');
              setShowModal(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" /> Direct Ready Stock Entry
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Total Ready Stock</div>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 mt-1">{totalReadyPcs.toLocaleString('en-IN')} pcs</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Incoming (In Lots)</div>
          <div className="text-lg sm:text-2xl font-black text-sky-600 mt-1">+{totalIncomingPcs.toLocaleString('en-IN')} pcs</div>
          <div className="text-[10px] text-slate-400 mt-0.5">{incomingLots.length} active lot(s)</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Stock Value (Wholesale)</div>
          <div className="text-lg sm:text-2xl font-black text-indigo-600 mt-1">₹{totalValue.toLocaleString('en-IN')}</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Direct Stock Added</div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 mt-1">+{totalDirectAdded.toLocaleString('en-IN')} pcs</div>
        </div>
        <div className="erp-card p-3.5 sm:p-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Out of Stock Products</div>
          <div className="text-lg sm:text-2xl font-black text-rose-600 mt-1">{outOfStockCount}</div>
        </div>
      </div>

      {/* Warehouse Inventory Table */}
      <div className="erp-card overflow-hidden">
        <div className="px-4 py-3 border-b bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
            <Package className="w-4 h-4 text-indigo-600" /> Product-wise Ready Stock ({filteredArticles.length})
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, product or barcode..."
            className="w-full sm:w-64 px-3 py-1.5 rounded-xl border bg-white text-xs"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-2.5 text-left">Product Code</th>
                <th className="px-4 py-2.5 text-left">Name</th>
                <th className="px-4 py-2.5 text-left">Barcode</th>
                <th className="px-4 py-2.5 text-right">From Lots</th>
                <th className="px-4 py-2.5 text-right">Incoming (Lots)</th>
                <th className="px-4 py-2.5 text-right">Direct Entry</th>
                <th className="px-4 py-2.5 text-right">Sold</th>
                <th className="px-4 py-2.5 text-right">Available Ready</th>
                <th className="px-4 py-2.5 text-right">Avg Cost / Pc</th>
                <th className="px-4 py-2.5 text-right">Stock Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredArticles.map((a) => {
                const ready = Number(a.ready_stock) || 0;
                const val = ready * (Number(a.wholesale_rate) || 0);
                const avgCost = getProductAvgCostPerPc(a);
                const artIncomingLots = incomingLots.filter((l) => l.article_id === a.id || l.article_code === a.code);
                const artIncomingQty = artIncomingLots.reduce((s, l) => s + (Number(l.incoming_qty) || 0), 0);
                const artCompletedLots = completedLots.filter((l) => l.article_id === a.id || l.article_code === a.code);
                return (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{a.code}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{a.name}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{a.barcode}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div>{a.lot_produced_qty ?? a.produced_qty ?? 0}</div>
                      {artCompletedLots.length > 0 && (
                        <div className="text-[10px] text-slate-400">
                          {artCompletedLots.map((l) => `Lot #${l.lot_no}`).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {artIncomingQty > 0 ? (
                        <div>
                          <span className="font-bold text-sky-700">+{artIncomingQty} pcs</span>
                          <div className="text-[10px] text-sky-600">
                            {artIncomingLots.map((l) => `Lot #${l.lot_no}`).join(', ')}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-300">0</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right text-emerald-600 font-semibold">+{a.direct_stock_qty || 0}</td>
                    <td className="px-4 py-2.5 text-right text-slate-600">{a.sold_qty || 0}</td>
                    <td className="px-4 py-2.5 text-right">
                      <span className={`px-2 py-0.5 rounded-full font-black text-[11px] ${
                        ready <= 0 ? 'bg-rose-100 text-rose-700' : ready < 25 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                      }`}>
                        {ready} pcs
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-700">
                      {avgCost > 0 ? `₹${avgCost.toLocaleString('en-IN')}` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold">₹{val.toLocaleString('en-IN')}</td>
                  </tr>
                );
              })}
              {filteredArticles.length === 0 && (
                <tr><td colSpan={10} className="p-6 text-center text-slate-400">No products found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Incoming Stock from Production Lots */}
      <div className="erp-card overflow-hidden">
        <div className="px-4 py-3 border-b bg-sky-50/70 text-xs font-black text-sky-950 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-sky-600" /> Incoming Stock from Production Lots ({incomingLots.length})
          </span>
          <span className="text-[11px] font-bold text-sky-700">Total Incoming: +{totalIncomingPcs.toLocaleString('en-IN')} pcs</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-2.5 text-left">Lot #</th>
                <th className="px-4 py-2.5 text-left">Issue Date</th>
                <th className="px-4 py-2.5 text-left">Product</th>
                <th className="px-4 py-2.5 text-left">Current Stage</th>
                <th className="px-4 py-2.5 text-right">Issued Qty</th>
                <th className="px-4 py-2.5 text-right">Incoming Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {incomingLots.map((l) => (
                <tr key={l.lot_no} className="hover:bg-sky-50/40">
                  <td className="px-4 py-2.5 font-mono font-black text-indigo-700">Lot #{l.lot_no}</td>
                  <td className="px-4 py-2.5 text-slate-500">{l.date || '—'}</td>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{l.article_code} · {l.article_name}</td>
                  <td className="px-4 py-2.5">
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">
                      {l.current_stage_label}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-500">{l.issued_qty} pcs</td>
                  <td className="px-4 py-2.5 text-right font-black text-sky-700">+{l.incoming_qty} pcs</td>
                </tr>
              ))}
              {incomingLots.length === 0 && (
                <tr><td colSpan={6} className="p-6 text-center text-slate-400">No incoming stock — all issued lots are completed.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stock Received from Completed Lots */}
      {completedLots.length > 0 && (
        <div className="erp-card overflow-hidden">
          <div className="px-4 py-3 border-b bg-emerald-50/60 text-xs font-black text-emerald-950 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-emerald-600" /> Stock Received from Completed Lots ({completedLots.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-4 py-2.5 text-left">Lot #</th>
                  <th className="px-4 py-2.5 text-left">Date</th>
                  <th className="px-4 py-2.5 text-left">Product</th>
                  <th className="px-4 py-2.5 text-right">Issued</th>
                  <th className="px-4 py-2.5 text-right">Packed / Received</th>
                  <th className="px-4 py-2.5 text-right">Cost / Pc</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completedLots.map((l) => (
                  <tr key={l.lot_no} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono font-black text-indigo-700">Lot #{l.lot_no}</td>
                    <td className="px-4 py-2.5 text-slate-500">{l.date || '—'}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{l.article_code} · {l.article_name}</td>
                    <td className="px-4 py-2.5 text-right text-slate-500">{l.issued_qty} pcs</td>
                    <td className="px-4 py-2.5 text-right font-black text-emerald-600">+{l.final_packed_qty || 0} pcs</td>
                    <td className="px-4 py-2.5 text-right font-bold">₹{Number(l.total_cost_per_pc ?? l.cost_per_pc ?? 0).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Out Entries (Sales / Dispatches) */}
      <div className="erp-card overflow-hidden">
        <div className="px-4 py-3 border-b bg-rose-50/70 text-xs font-black text-rose-950 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <ArrowDownRight className="w-4 h-4 text-rose-600" /> Stock Out Entries — Sales &amp; Dispatches ({stockOutRows.length})
          </span>
          <span className="text-[11px] font-bold text-rose-700">Total Stock Out: -{totalStockOutPcs.toLocaleString('en-IN')} pcs</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Invoice #</th>
                <th className="px-4 py-2.5 text-left">Customer</th>
                <th className="px-4 py-2.5 text-left">Product</th>
                <th className="px-4 py-2.5 text-right">Qty Out</th>
                <th className="px-4 py-2.5 text-right">Rate</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stockOutRows.map((r) => (
                <tr key={r.key} className="hover:bg-rose-50/30">
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{r.date || '—'}</td>
                  <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{r.invoice_no}</td>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{r.customer_name}</td>
                  <td className="px-4 py-2.5 font-semibold text-slate-700">{r.article_code} · {r.article_name}</td>
                  <td className="px-4 py-2.5 text-right font-black text-rose-600 whitespace-nowrap">-{r.qty} pcs</td>
                  <td className="px-4 py-2.5 text-right text-slate-600">₹{r.rate.toLocaleString('en-IN')}</td>
                  <td className="px-4 py-2.5 text-right font-bold">₹{r.amount.toLocaleString('en-IN')}</td>
                </tr>
              ))}
              {stockOutRows.length === 0 && (
                <tr><td colSpan={7} className="p-6 text-center text-slate-400">No stock out entries yet (sales invoices will appear here).</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Direct Ready Stock History */}
      <BulkActionBar
        count={selectedIds.length}
        itemLabel="stock entry"
        canDelete={canDelete}
        totalCount={warehouseEntries.length}
        allSelected={selectedIds.length === warehouseEntries.length && warehouseEntries.length > 0}
        onSelectAll={() => setSelectedIds(selectedIds.length === warehouseEntries.length ? [] : warehouseEntries.map((w) => w.id))}
        onClear={() => setSelectedIds([])}
        onBulkDelete={handleBulkDeleteEntries}
      />
      <div className="erp-card overflow-hidden">
        <div className="px-4 py-3 border-b bg-slate-50 text-xs font-black text-slate-800 flex items-center gap-1.5">
          <ArrowUpRight className="w-4 h-4 text-emerald-600" /> Direct Ready Stock Entries ({warehouseEntries.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                <th className="px-3 py-2.5 w-8">
                  <input
                    type="checkbox"
                    checked={warehouseEntries.length > 0 && selectedIds.length === warehouseEntries.length}
                    onChange={() => setSelectedIds(selectedIds.length === warehouseEntries.length ? [] : warehouseEntries.map((w) => w.id))}
                    className="w-3.5 h-3.5 accent-indigo-600"
                  />
                </th>
                <th className="px-4 py-2.5 text-left">Entry ID</th>
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Product</th>
                <th className="px-4 py-2.5 text-left">Type</th>
                <th className="px-4 py-2.5 text-right">Qty Added</th>
                <th className="px-4 py-2.5 text-left">Notes</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {warehouseEntries.map((we) => (
                <tr key={we.id} className={deletingId === we.id ? 'erp-deleting' : selectedIds.includes(we.id) ? 'bg-indigo-50/60' : ''}>
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(we.id)}
                      onChange={() => setSelectedIds((p) => (p.includes(we.id) ? p.filter((x) => x !== we.id) : [...p, we.id]))}
                      className="w-3.5 h-3.5 accent-indigo-600"
                    />
                  </td>
                  <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{we.id}</td>
                  <td className="px-4 py-2.5 text-slate-500">{we.date}</td>
                  <td className="px-4 py-2.5 font-bold">{we.article_code} · {we.article_name}</td>
                  <td className="px-4 py-2.5 uppercase text-[10px] font-bold text-slate-600">{we.entry_type.replace('_', ' ')}</td>
                  <td className="px-4 py-2.5 text-right font-black text-emerald-600">+{we.qty} pcs</td>
                  <td className="px-4 py-2.5 text-slate-500">{we.notes || '—'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                    <button
                      onClick={() => {
                        setEditEntryId(we.id);
                        setWhArtNo(we.art_no || we.article_code || '');
                        setWhProductName(we.product_name || we.article_name || '');
                        setWhSize(we.size || '');
                        setWhWholesale(String(we.wholesale_rate || ''));
                        setQty(String(we.qty));
                        setEntryType(we.entry_type || 'direct_in');
                        setDate(we.date || new Date().toISOString().slice(0, 10));
                        setNotes(we.notes || '');
                        setShowModal(true);
                      }}
                      title="Edit Entry"
                      className="p-1 text-indigo-600 hover:bg-indigo-50 rounded"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {canDelete && (
                      <button
                        onClick={() => handleDeleteEntry(we.id, `${we.article_code} (+${we.qty})`)}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {warehouseEntries.length === 0 && (
                <tr><td colSpan={7} className="p-6 text-center text-slate-400">No direct ready stock entries yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Direct Ready Stock Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Direct Ready Stock Entry</span>
              <button onClick={() => setShowModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleAddDirectStock} className="p-5 space-y-3 text-xs">
              <datalist id="wh-artno-list">
                {articles.map((a) => (
                  <option key={a.id} value={a.art_no || a.code}>{a.name}</option>
                ))}
              </datalist>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Art Number *</label>
                  <input
                    required
                    list="wh-artno-list"
                    value={whArtNo}
                    onChange={(e) => {
                      const val = e.target.value;
                      setWhArtNo(val);
                      const hit = articles.find((a) => (a.art_no || a.code).toLowerCase() === val.trim().toLowerCase());
                      if (hit) {
                        if (!whProductName) setWhProductName(hit.name);
                        if (!whWholesale && hit.wholesale_rate) setWhWholesale(String(hit.wholesale_rate));
                      }
                    }}
                    placeholder="e.g. 102"
                    className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Size (optional)</label>
                  <input
                    value={whSize}
                    onChange={(e) => setWhSize(e.target.value)}
                    placeholder="e.g. 26/36"
                    className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-semibold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Product Name</label>
                  <input
                    value={whProductName}
                    onChange={(e) => setWhProductName(e.target.value)}
                    placeholder="e.g. Cargo Lower"
                    className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Wholesale Rate (₹)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={whWholesale}
                    onChange={(e) => setWhWholesale(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Ready Qty (pcs) *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    placeholder="e.g. 200"
                    className="mt-1 w-full px-3 py-2 rounded-xl border font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Entry Type</label>
                  <select
                    value={entryType}
                    onChange={(e) => setEntryType(e.target.value as any)}
                    className="mt-1 w-full px-3 py-2 rounded-xl border bg-white"
                  >
                    <option value="direct_in">Direct Ready Stock</option>
                    <option value="opening">Opening Stock</option>
                    <option value="adjustment">Manual Adjustment</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Date</label>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border" />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Notes (optional)</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Rack / Godown / Opening batch..."
                  className="mt-1 w-full px-3 py-2 rounded-xl border"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold">Add Ready Stock</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
