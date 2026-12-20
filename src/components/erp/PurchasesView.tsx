'use client';

import React, { useState } from 'react';
import { Plus, Trash2, CheckCircle2, Truck, Layers, Box, Users, IndianRupee, X, RotateCcw, Download, Edit3 } from 'lucide-react';
import { FabricPurchase, MaterialPurchase, RAW_MATERIAL_CATEGORIES, Vendor } from '@/types/erp';
import { downloadCsv } from '@/lib/exportCsv';
import BulkActionBar from '@/components/erp/BulkActionBar';

export default function PurchasesView({
  vendors,
  fabrics,
  materials,
  vendorPayments,
  fabricGr = [],
  canDelete,
  canPay,
  onRefresh,
  onToast,
}: {
  vendors: Vendor[];
  fabrics: FabricPurchase[];
  materials: MaterialPurchase[];
  vendorPayments: any[];
  fabricGr?: any[];
  canDelete: boolean;
  canPay: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'all' | 'fabric' | 'material' | 'vendors'>('all');
  const [saving, setSaving] = useState(false);

  // Add Vendor Modal
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [vName, setVName] = useState('');
  const [vType, setVType] = useState<'Fabric' | 'Raw Material' | 'Both'>('Both');
  const [vPhone, setVPhone] = useState('');
  const [vCity, setVCity] = useState('');
  const [vGstin, setVGstin] = useState('');
  const [vCreditDays, setVCreditDays] = useState('30');

  // Add Fabric Bill Modal
  const [showFabricModal, setShowFabricModal] = useState(false);
  const [fVendorId, setFVendorId] = useState('');
  const [fBillNo, setFBillNo] = useState('');
  const [fDate, setFDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fCreditDays, setFCreditDays] = useState('30');
  const [fStatus, setFStatus] = useState<'in_stock' | 'upcoming'>('in_stock');
  const [fItems, setFItems] = useState([{ fabric_name: '', gsm: '260 GSM', color: '', unit: 'mtr', qty: '', rate: '' }]);

  // Mark Fabric Received Modal
  const [recTarget, setRecTarget] = useState<FabricPurchase | null>(null);
  const [recQty, setRecQty] = useState('');
  const [recRate, setRecRate] = useState('');

  // Add Raw Material Bill Modal
  const [showMatModal, setShowMatModal] = useState(false);
  const [mVendorId, setMVendorId] = useState('');
  const [mBillNo, setMBillNo] = useState('');
  const [mDate, setMDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [mCreditDays, setMCreditDays] = useState('30');
  const [mItems, setMItems] = useState([{ category: 'Packing Box', item_name: '', unit: 'pcs', qty: '', rate: '' }]);

  // Pay Vendor Modal
  const [payVendorTarget, setPayVendorTarget] = useState<Vendor | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMode, setPayMode] = useState('Bank Transfer');
  const [payNotes, setPayNotes] = useState('');

  // Fabric GR (Goods Return) Modal
  const [grTarget, setGrTarget] = useState<FabricPurchase | null>(null);
  const [grQty, setGrQty] = useState('');
  const [grNotes, setGrNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editItem, setEditItem] = useState<{ type: 'vendor' | 'fabric' | 'material'; data: any } | null>(null);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    const res = await fetch('/api/erp/purchases', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: editItem.type, ...editItem.data }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Updated ${editItem.type}`);
      setEditItem(null);
      await onRefresh();
    } else {
      onToast(json.error || 'Update failed');
    }
  };

  const handleSaveFabricGr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grTarget) return;
    const res = await fetch('/api/erp/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_fabric_gr',
        fabric_id: grTarget.id,
        qty: Number(grQty) || 0,
        rate: grTarget.rate,
        notes: grNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Recorded Fabric GR ${json.gr.id} (-${json.gr.qty} ${json.gr.unit})`);
      setGrTarget(null);
      setGrQty('');
      setGrNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed to record GR');
    }
  };

  const allPurchases = [
    ...fabrics.map((f) => ({
      kind: 'fabric' as const,
      id: f.id,
      date: f.date,
      bill_no: f.bill_no,
      vendor_id: f.vendor_id,
      vendor_name: f.vendor_name,
      category: 'Fabric',
      item_label: `${f.fabric_name}${f.color ? ` (${f.color})` : ''}${f.gsm ? ` · ${f.gsm}` : ''}`,
      qty: f.qty,
      remaining_qty: f.remaining_qty,
      unit: f.unit,
      rate: f.rate,
      total_amount: f.total_amount,
      raw: f,
    })),
    ...materials.map((m) => ({
      kind: 'material' as const,
      id: m.id,
      date: m.date,
      bill_no: m.bill_no,
      vendor_id: m.vendor_id,
      vendor_name: m.vendor_name,
      category: m.category || 'Raw Material',
      item_label: m.item_name,
      qty: m.qty,
      remaining_qty: m.remaining_qty,
      unit: m.unit,
      rate: m.rate,
      total_amount: m.total_amount,
      raw: m,
    })),
  ].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const handleExportCsv = () => {
    if (subTab === 'all') {
      downloadCsv(
        `all-purchases-${new Date().toISOString().slice(0, 10)}.csv`,
        ['Type', 'ID', 'Date', 'Bill No', 'Vendor', 'Category', 'Item', 'Purchased', 'Remaining', 'Unit', 'Rate', 'Total Bill'],
        allPurchases.map((p) => [p.kind === 'fabric' ? 'Fabric' : 'Raw Material', p.id, p.date, p.bill_no, p.vendor_name, p.category, p.item_label, p.qty, p.remaining_qty, p.unit, p.rate, p.total_amount])
      );
    } else if (subTab === 'fabric') {
      downloadCsv(
        `fabric-purchases-${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Date', 'Bill No', 'Vendor', 'Fabric', 'GSM', 'Color', 'Purchased', 'Remaining', 'Unit', 'Rate', 'Total Bill', 'Status'],
        fabrics.map((f) => [f.id, f.date, f.bill_no, f.vendor_name, f.fabric_name, f.gsm, f.color, f.qty, f.remaining_qty, f.unit, f.rate, f.total_amount, f.status])
      );
    } else if (subTab === 'material') {
      downloadCsv(
        `raw-materials-${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Date', 'Bill No', 'Vendor', 'Category', 'Item', 'Purchased', 'Remaining', 'Unit', 'Rate', 'Total Bill'],
        materials.map((m) => [m.id, m.date, m.bill_no, m.vendor_name, m.category, m.item_name, m.qty, m.remaining_qty, m.unit, m.rate, m.total_amount])
      );
    } else {
      downloadCsv(
        `vendors-${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Vendor', 'Type', 'Phone', 'City', 'Total Billed', 'Total Paid', 'Balance Due'],
        vendors.map((v) => [v.id, v.name, v.type, v.phone, v.city, v.total_billed || 0, v.total_paid || 0, v.balance_due || 0])
      );
    }
    onToast('CSV exported!');
  };

  const handleSaveVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/erp/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_vendor',
        name: vName,
        type: vType,
        phone: vPhone,
        city: vCity,
        gstin: vGstin,
        credit_days: Number(vCreditDays) || 30,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Added vendor ${json.vendor.name}`);
      setShowVendorModal(false);
      setVName(''); setVPhone(''); setVCity(''); setVGstin('');
      await onRefresh();
    } else {
      onToast(json.error || 'Could not add vendor');
    }
  };

  const handleSaveFabricBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_fabric',
          vendor_id: fVendorId,
          bill_no: fBillNo,
          date: fDate,
          credit_days: Number(fCreditDays) || 30,
          status: fStatus,
          items: fItems,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Saved ${json.fabrics.length} fabric item(s)`);
        setShowFabricModal(false);
        setFBillNo('');
        setFItems([{ fabric_name: '', gsm: '260 GSM', color: '', unit: 'mtr', qty: '', rate: '' }]);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to save fabric');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReceiveFabric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recTarget) return;
    const res = await fetch('/api/erp/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'mark_fabric_received',
        id: recTarget.id,
        qty: Number(recQty) || 0,
        rate: Number(recRate) || 0,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Moved ${recTarget.fabric_name} to In Stock`);
      setRecTarget(null);
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

  const handleSaveMatBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_material',
          vendor_id: mVendorId,
          bill_no: mBillNo,
          date: mDate,
          credit_days: Number(mCreditDays) || 30,
          items: mItems,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Saved ${json.materials.length} raw material item(s)`);
        setShowMatModal(false);
        setMBillNo('');
        setMItems([{ category: 'Packing Box', item_name: '', unit: 'pcs', qty: '', rate: '' }]);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to save raw material');
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePayVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !payVendorTarget) return;
    setSaving(true);
    try {
      const res = await fetch('/api/erp/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pay_vendor',
          vendor_id: payVendorTarget.id,
          amount: Number(payAmt) || 0,
          mode: payMode,
          notes: payNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Recorded ${json.payment.id} to ${payVendorTarget.name}`);
        setPayVendorTarget(null);
        setPayAmt(''); setPayNotes('');
        await onRefresh();
      } else {
        onToast(json.error || 'Payment failed');
      }
    } finally {
      setSaving(false);
    }
  };

  const openPayForBill = (vendorId: string, billAmount: number, note: string) => {
    const v = vendors.find((x) => x.id === vendorId) || vendors[0];
    if (!v) {
      onToast('Vendor not found');
      return;
    }
    setPayVendorTarget(v);
    setPayAmt(String(Math.max(0, billAmount || v.balance_due || 0)));
    setPayNotes(note);
  };

  const handleDelete = async (type: 'fabric' | 'material' | 'vendor' | 'vendor_payment', id: string, label: string) => {
    if (!canDelete) return;
    if (!window.confirm(`Move ${label} to Trash?`)) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/erp/purchases?type=${type}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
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

  const activeList = subTab === 'all' ? allPurchases : subTab === 'fabric' ? fabrics : subTab === 'material' ? materials : vendors;
  const handleBulkDelete = async () => {
    if (subTab === 'all') {
      for (const id of selectedIds) {
        const item = allPurchases.find((p) => p.id === id);
        if (item) {
          await fetch(`/api/erp/purchases?type=${item.kind}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        }
      }
      onToast(`Moved ${selectedIds.length} purchase(s) to Trash`);
    } else {
      const delType = subTab === 'fabric' ? 'fabric' : subTab === 'material' ? 'material' : 'vendor';
      for (const id of selectedIds) {
        await fetch(`/api/erp/purchases?type=${delType}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      }
      onToast(`Moved ${selectedIds.length} ${delType}(s) to Trash`);
    }
    setSelectedIds([]);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs & Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => { setSubTab('all'); setSelectedIds([]); }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'all' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border text-slate-600'
            }`}
          >
            All Purchases ({allPurchases.length})
          </button>
          <button
            onClick={() => { setSubTab('fabric'); setSelectedIds([]); }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'fabric' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border text-slate-600'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Fabric Purchases ({fabrics.length})
          </button>
          <button
            onClick={() => { setSubTab('material'); setSelectedIds([]); }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'material' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border text-slate-600'
            }`}
          >
            <Box className="w-3.5 h-3.5" /> Raw Materials &amp; Packing ({materials.length})
          </button>
          <button
            onClick={() => { setSubTab('vendors'); setSelectedIds([]); }}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'vendors' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border text-slate-600'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Vendors &amp; Accounts ({vendors.length})
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={() => setShowVendorModal(true)}
            className="px-3.5 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Add Vendor
          </button>
          <button
            onClick={() => {
              if (vendors.length === 0) { onToast('Please add a Vendor first before adding Fabric.'); setShowVendorModal(true); return; }
              setFVendorId(vendors[0].id);
              setShowFabricModal(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Purchase Fabric
          </button>
          <button
            onClick={() => {
              if (vendors.length === 0) { onToast('Please add a Vendor first before adding Raw Material.'); setShowVendorModal(true); return; }
              setMVendorId(vendors[0].id);
              setShowMatModal(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Purchase Raw Material
          </button>
          {canPay && vendors.length > 0 && (
            <button
              onClick={() => {
                const v = vendors.find((x) => (x.balance_due || 0) > 0) || vendors[0];
                setPayVendorTarget(v);
                setPayAmt(String(Math.max(0, v.balance_due || 0)));
                setPayNotes('');
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
            >
              <IndianRupee className="w-3.5 h-3.5" /> Pay Vendor
            </button>
          )}
        </div>
      </div>

      <BulkActionBar
        count={selectedIds.length}
        itemLabel={subTab === 'all' ? 'purchase' : subTab === 'fabric' ? 'fabric' : subTab === 'material' ? 'material' : 'vendor'}
        canDelete={canDelete}
        totalCount={activeList.length}
        allSelected={selectedIds.length === activeList.length && activeList.length > 0}
        onSelectAll={() => setSelectedIds(selectedIds.length === activeList.length ? [] : activeList.map((x: any) => x.id))}
        onClear={() => setSelectedIds([])}
        onExportSelected={handleExportCsv}
        onBulkDelete={handleBulkDelete}
      />

      {/* ALL PURCHASES TABLE */}
      {subTab === 'all' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-3 py-3 w-8">
                    <input
                      type="checkbox"
                      checked={allPurchases.length > 0 && selectedIds.length === allPurchases.length}
                      onChange={() => setSelectedIds(selectedIds.length === allPurchases.length ? [] : allPurchases.map((p) => p.id))}
                      className="w-3.5 h-3.5 accent-indigo-600"
                    />
                  </th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-left">ID / Date</th>
                  <th className="px-4 py-3 text-left">Vendor</th>
                  <th className="px-4 py-3 text-left">Item</th>
                  <th className="px-4 py-3 text-right">Purchased</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-right">Rate</th>
                  <th className="px-4 py-3 text-right">Total Bill</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allPurchases.map((p) => (
                  <tr key={`${p.kind}-${p.id}`} className={deletingId === p.id ? 'erp-deleting' : selectedIds.includes(p.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50/70'}>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onChange={() => setSelectedIds((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]))}
                        className="w-3.5 h-3.5 accent-indigo-600"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        p.kind === 'fabric' ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'
                      }`}>
                        {p.kind === 'fabric' ? 'Fabric' : p.category}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-indigo-700">{p.id}</div>
                      <div className="text-[11px] text-slate-400">{p.date}{p.bill_no ? ` · ${p.bill_no}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700">{p.vendor_name}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">{p.item_label}</td>
                    <td className="px-4 py-3 text-right font-semibold">{p.qty} {p.unit}</td>
                    <td className="px-4 py-3 text-right font-black text-emerald-600">{p.remaining_qty} {p.unit}</td>
                    <td className="px-4 py-3 text-right">₹{p.rate}</td>
                    <td className="px-4 py-3 text-right font-bold">₹{Number(p.total_amount || 0).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      {canPay && (
                        <button
                          onClick={() => openPayForBill(p.vendor_id, p.total_amount, `Against ${p.bill_no || p.id} (${p.item_label})`)}
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                          title="Pay Vendor"
                        >
                          <IndianRupee className="w-3 h-3" /> Pay
                        </button>
                      )}
                      <button
                        onClick={() => {
                          if (p.kind === 'fabric') {
                            const f = p.raw;
                            setEditItem({ type: 'fabric', data: { id: f.id, bill_no: f.bill_no, date: f.date, fabric_name: f.fabric_name, gsm: f.gsm, color: f.color, unit: f.unit, qty: f.qty, rate: f.rate, notes: f.notes } });
                          } else {
                            const m = p.raw;
                            setEditItem({ type: 'material', data: { id: m.id, bill_no: m.bill_no, date: m.date, category: m.category, item_name: m.item_name, unit: m.unit, qty: m.qty, rate: m.rate, notes: m.notes } });
                          }
                        }}
                        title="Edit"
                        className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {canDelete && (
                        <button onClick={() => handleDelete(p.kind, p.id, p.item_label)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {allPurchases.length === 0 && (
                  <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-400">No purchases yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FABRIC TABLE */}
      {subTab === 'fabric' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-3 py-3 w-8">
                    <input
                      type="checkbox"
                      checked={fabrics.length > 0 && selectedIds.length === fabrics.length}
                      onChange={() => setSelectedIds(selectedIds.length === fabrics.length ? [] : fabrics.map((f) => f.id))}
                      className="w-3.5 h-3.5 accent-indigo-600"
                    />
                  </th>
                  <th className="px-4 py-3 text-left">ID / Date</th>
                  <th className="px-4 py-3 text-left">Vendor</th>
                  <th className="px-4 py-3 text-left">Fabric / GSM / Color</th>
                  <th className="px-4 py-3 text-right">Purchased</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-right">Rate</th>
                  <th className="px-4 py-3 text-right">Total Bill</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fabrics.map((f) => (
                  <tr key={f.id} className={deletingId === f.id ? 'erp-deleting' : selectedIds.includes(f.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(f.id)}
                        onChange={() => setSelectedIds((p) => (p.includes(f.id) ? p.filter((x) => x !== f.id) : [...p, f.id]))}
                        className="w-3.5 h-3.5 accent-indigo-600"
                      />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-indigo-700">{f.id}</div>
                      <div className="text-[10px] text-slate-400">{f.date} {f.bill_no ? `· #${f.bill_no}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-800">{f.vendor_name}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{f.fabric_name}</div>
                      <div className="text-[10px] text-slate-500">{f.gsm} {f.color ? `· ${f.color}` : ''}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{f.qty} {f.unit}</td>
                    <td className="px-4 py-3 text-right font-black text-emerald-600">{f.remaining_qty} {f.unit}</td>
                    <td className="px-4 py-3 text-right">₹{f.rate}</td>
                    <td className="px-4 py-3 text-right font-bold">₹{f.total_amount.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-center">
                      {f.status === 'upcoming' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-700">
                          <Truck className="w-3 h-3" /> Upcoming
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                          <CheckCircle2 className="w-3 h-3" /> In Stock
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                      {f.status === 'upcoming' && (
                        <button
                          onClick={() => { setRecTarget(f); setRecQty(String(f.qty)); setRecRate(String(f.rate)); }}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold"
                        >
                          Mark Received
                        </button>
                      )}
                      {f.status === 'in_stock' && f.remaining_qty > 0 && (
                        <button
                          onClick={() => { setGrTarget(f); setGrQty(String(f.remaining_qty)); setGrNotes(''); }}
                          className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold inline-flex items-center gap-1"
                          title="Return fabric to vendor (GR)"
                        >
                          <RotateCcw className="w-3 h-3" /> GR
                        </button>
                      )}
                      {canPay && (
                        <button
                          onClick={() => openPayForBill(f.vendor_id, f.total_amount, `Against ${f.bill_no || f.id} (${f.fabric_name})`)}
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                          title="Pay Vendor for this Fabric Bill"
                        >
                          <IndianRupee className="w-3 h-3" /> Pay
                        </button>
                      )}
                      <button
                        onClick={() => setEditItem({ type: 'fabric', data: { id: f.id, bill_no: f.bill_no, date: f.date, fabric_name: f.fabric_name, gsm: f.gsm, color: f.color, unit: f.unit, qty: f.qty, rate: f.rate, notes: f.notes } })}
                        title="Edit Fabric"
                        className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {canDelete && (
                        <button onClick={() => handleDelete('fabric', f.id, f.fabric_name)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {fabrics.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No fabric purchases yet. Add a Vendor and record your first fabric bill.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {fabricGr.length > 0 && (
            <div className="border-t bg-amber-50/40 p-4 space-y-2">
              <div className="text-xs font-black text-amber-900">Fabric Goods Return (GR) History ({fabricGr.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-amber-200/60">
                    {fabricGr.map((g) => (
                      <tr key={g.id}>
                        <td className="py-2 pr-3 font-mono font-bold text-amber-800">{g.id}</td>
                        <td className="py-2 pr-3 text-slate-500">{g.date}</td>
                        <td className="py-2 pr-3 font-bold">{g.fabric_name} → {g.vendor_name}</td>
                        <td className="py-2 pr-3 font-black text-rose-600">-{g.qty} {g.unit}</td>
                        <td className="py-2 pr-3 text-right font-bold">₹{Number(g.amount).toLocaleString('en-IN')}</td>
                        <td className="py-2 text-right">
                          {canDelete && (
                            <button onClick={() => handleDelete('fabric_gr' as any, g.id, g.id)} className="p-1 text-rose-600">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* RAW MATERIAL TABLE */}
      {subTab === 'material' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-3 py-3 w-8">
                    <input
                      type="checkbox"
                      checked={materials.length > 0 && selectedIds.length === materials.length}
                      onChange={() => setSelectedIds(selectedIds.length === materials.length ? [] : materials.map((m) => m.id))}
                      className="w-3.5 h-3.5 accent-indigo-600"
                    />
                  </th>
                  <th className="px-4 py-3 text-left">ID / Date</th>
                  <th className="px-4 py-3 text-left">Vendor</th>
                  <th className="px-4 py-3 text-left">Category</th>
                  <th className="px-4 py-3 text-left">Item Name</th>
                  <th className="px-4 py-3 text-right">Purchased</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-right">Rate</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {materials.map((m) => (
                  <tr key={m.id} className={deletingId === m.id ? 'erp-deleting' : selectedIds.includes(m.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(m.id)}
                        onChange={() => setSelectedIds((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]))}
                        className="w-3.5 h-3.5 accent-indigo-600"
                      />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-indigo-700">{m.id}</div>
                      <div className="text-[10px] text-slate-400">{m.date}</div>
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-800">{m.vendor_name}</td>
                    <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[10px]">{m.category}</span></td>
                    <td className="px-4 py-3 font-bold text-slate-900">{m.item_name}</td>
                    <td className="px-4 py-3 text-right font-semibold">{m.qty} {m.unit}</td>
                    <td className="px-4 py-3 text-right font-black text-emerald-600">{m.remaining_qty} {m.unit}</td>
                    <td className="px-4 py-3 text-right">₹{m.rate}</td>
                    <td className="px-4 py-3 text-right font-bold">₹{m.total_amount.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      {canPay && (
                        <button
                          onClick={() => openPayForBill(m.vendor_id, m.total_amount, `Against ${m.bill_no || m.id} (${m.item_name})`)}
                          className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                          title="Pay Vendor for this Material Bill"
                        >
                          <IndianRupee className="w-3 h-3" /> Pay
                        </button>
                      )}
                      <button
                        onClick={() => setEditItem({ type: 'material', data: { id: m.id, bill_no: m.bill_no, date: m.date, category: m.category, item_name: m.item_name, unit: m.unit, qty: m.qty, rate: m.rate, notes: m.notes } })}
                        title="Edit Raw Material"
                        className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {canDelete && (
                        <button onClick={() => handleDelete('material', m.id, m.item_name)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {materials.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No raw material purchases yet (Packing Boxes, Buttons, Zips, Labels, etc.).</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {fabricGr.length > 0 && (
            <div className="border-t bg-amber-50/40 p-4 space-y-2">
              <div className="text-xs font-black text-amber-900">Fabric Goods Return (GR) History ({fabricGr.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-amber-200/60">
                    {fabricGr.map((g) => (
                      <tr key={g.id}>
                        <td className="py-2 pr-3 font-mono font-bold text-amber-800">{g.id}</td>
                        <td className="py-2 pr-3 text-slate-500">{g.date}</td>
                        <td className="py-2 pr-3 font-bold">{g.fabric_name} → {g.vendor_name}</td>
                        <td className="py-2 pr-3 font-black text-rose-600">-{g.qty} {g.unit}</td>
                        <td className="py-2 pr-3 text-right font-bold">₹{Number(g.amount).toLocaleString('en-IN')}</td>
                        <td className="py-2 text-right">
                          {canDelete && (
                            <button onClick={() => handleDelete('fabric_gr' as any, g.id, g.id)} className="p-1 text-rose-600">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VENDORS & PAYMENTS */}
      {subTab === 'vendors' && (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                    <th className="px-3 py-3 w-8">
                      <input
                        type="checkbox"
                        checked={vendors.length > 0 && selectedIds.length === vendors.length}
                        onChange={() => setSelectedIds(selectedIds.length === vendors.length ? [] : vendors.map((v) => v.id))}
                        className="w-3.5 h-3.5 accent-indigo-600"
                      />
                    </th>
                    <th className="px-4 py-3 text-left">Vendor</th>
                    <th className="px-4 py-3 text-left">Type / City</th>
                    <th className="px-4 py-3 text-right">Total Billed</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Balance Due</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vendors.map((v) => (
                    <tr key={v.id} className={deletingId === v.id ? 'erp-deleting' : selectedIds.includes(v.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(v.id)}
                          onChange={() => setSelectedIds((p) => (p.includes(v.id) ? p.filter((x) => x !== v.id) : [...p, v.id]))}
                          className="w-3.5 h-3.5 accent-indigo-600"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{v.name}</div>
                        <div className="text-[10px] text-slate-400">{v.id} {v.gstin ? `· GST: ${v.gstin}` : ''}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{v.type} · {v.city || '—'} {v.phone ? `· ${v.phone}` : ''}</td>
                      <td className="px-4 py-3 text-right font-semibold">₹{(v.total_billed || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 text-right text-emerald-600 font-semibold">₹{(v.total_paid || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 text-right font-black text-rose-600">₹{(v.balance_due || 0).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {canPay && (
                          <button
                            onClick={() => { setPayVendorTarget(v); setPayAmt(String(Math.max(0, v.balance_due || 0))); }}
                            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                          >
                            <IndianRupee className="w-3 h-3" /> Pay
                          </button>
                        )}
                        <button
                          onClick={() => setEditItem({ type: 'vendor', data: { id: v.id, name: v.name, vendor_type: v.type, phone: v.phone, city: v.city, gstin: v.gstin, credit_days: v.credit_days } })}
                          title="Edit Vendor"
                          className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button onClick={() => handleDelete('vendor', v.id, v.name)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {vendorPayments.length > 0 && (
            <div className="rounded-2xl border bg-white overflow-hidden">
              <div className="px-4 py-3 border-b text-xs font-bold text-slate-800 bg-slate-50">Vendor Payment History</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {vendorPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{p.id}</td>
                        <td className="px-4 py-2.5 text-slate-500">{p.date}</td>
                        <td className="px-4 py-2.5 font-bold text-slate-800">{p.vendor_name}</td>
                        <td className="px-4 py-2.5 text-slate-600">{p.mode} · {p.notes}</td>
                        <td className="px-4 py-2.5 text-right font-black text-emerald-600">₹{Number(p.amount).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-2.5 text-right">
                          {canDelete && (
                            <button onClick={() => handleDelete('vendor_payment', p.id, p.id)} className="text-rose-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ADD VENDOR MODAL */}
      {showVendorModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Add Fabric / Material Vendor</span>
              <button onClick={() => setShowVendorModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveVendor} className="p-5 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Vendor / Mill Name *</label>
                <input required value={vName} onChange={(e) => setVName(e.target.value)} placeholder="e.g. Shree Balaji Mills" className="w-full px-3 py-2 rounded-xl border" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Supplies</label>
                  <select value={vType} onChange={(e) => setVType(e.target.value as any)} className="w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                    <option value="Both">Both Fabric &amp; Raw Material</option>
                    <option value="Fabric">Fabric Only</option>
                    <option value="Raw Material">Raw Material Only</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Credit Days</label>
                  <input type="number" min={0} value={vCreditDays} onChange={(e) => setVCreditDays(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input value={vPhone} onChange={(e) => setVPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border" />
                <input value={vCity} onChange={(e) => setVCity(e.target.value)} placeholder="City" className="px-3 py-2 rounded-xl border" />
              </div>
              <input value={vGstin} onChange={(e) => setVGstin(e.target.value)} placeholder="GSTIN (optional)" className="w-full px-3 py-2 rounded-xl border uppercase" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowVendorModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold">Save Vendor</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PURCHASE FABRIC MODAL */}
      {showFabricModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Purchase Fabric Bill</span>
              <button onClick={() => setShowFabricModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveFabricBill} className="p-5 space-y-3.5 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">Select Vendor *</label>
                  <select required value={fVendorId} onChange={(e) => setFVendorId(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-bold">
                    {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Bill No</label>
                  <input value={fBillNo} onChange={(e) => setFBillNo(e.target.value)} placeholder="INV-88" className="w-full px-3 py-2 rounded-xl border" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Date</label>
                  <input type="date" value={fDate} onChange={(e) => setFDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => setFStatus('in_stock')} className={`py-2 rounded-xl border font-bold ${fStatus === 'in_stock' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700'}`}>
                  ✓ Received in Godown
                </button>
                <button type="button" onClick={() => setFStatus('upcoming')} className={`py-2 rounded-xl border font-bold ${fStatus === 'upcoming' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700'}`}>
                  🚚 Upcoming (In Transit)
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Fabric Items ({fItems.length})</span>
                  <button
                    type="button"
                    onClick={() => setFItems((p) => [...p, { fabric_name: '', gsm: '260 GSM', color: '', unit: p[0]?.unit || 'mtr', qty: '', rate: '' }])}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold"
                  >
                    + Add Roll / Set
                  </button>
                </div>
                {fItems.map((it, idx) => (
                  <div key={idx} className="p-3 rounded-xl border bg-slate-50 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                      <input
                        required
                        value={it.fabric_name}
                        onChange={(e) => setFItems((p) => p.map((r, i) => (i === idx ? { ...r, fabric_name: e.target.value } : r)))}
                        placeholder="Fabric Name *"
                        className="col-span-2 px-2.5 py-1.5 rounded-lg border bg-white"
                      />
                      <input
                        value={it.color}
                        onChange={(e) => setFItems((p) => p.map((r, i) => (i === idx ? { ...r, color: e.target.value } : r)))}
                        placeholder="Color"
                        className="px-2.5 py-1.5 rounded-lg border bg-white"
                      />
                      <select
                        value={it.unit}
                        onChange={(e) => setFItems((p) => p.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))}
                        className="px-2 py-1.5 rounded-lg border bg-white font-bold"
                      >
                        <option value="mtr">mtr</option>
                        <option value="kg">kg</option>
                        <option value="yards">yards</option>
                      </select>
                      <input
                        required
                        type="number"
                        step="any"
                        min={0.1}
                        value={it.qty}
                        onChange={(e) => setFItems((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Qty *"
                        className="px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                      />
                      <input
                        required
                        type="number"
                        step="any"
                        min={0}
                        value={it.rate}
                        onChange={(e) => setFItems((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))}
                        placeholder="Rate ₹ *"
                        className="px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                      />
                    </div>
                    {fItems.length > 1 && (
                      <div className="flex justify-end">
                        <button type="button" onClick={() => setFItems((p) => p.filter((_, i) => i !== idx))} className="text-[11px] font-bold text-rose-600 hover:underline">
                          Remove Row
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-between px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 font-bold text-emerald-900">
                <span>Bill Total</span>
                <span>₹{fItems.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0).toLocaleString('en-IN')}</span>
              </div>

              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowFabricModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold">Save Fabric Purchase</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MARK UPCOMING FABRIC RECEIVED */}
      {recTarget && (
        <div className="fixed inset-0 z-[225] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Receive {recTarget.fabric_name}</span>
              <button onClick={() => setRecTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleConfirmReceiveFabric} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Actual Qty ({recTarget.unit})</label>
                  <input type="number" step="any" required value={recQty} onChange={(e) => setRecQty(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Actual Rate (₹)</label>
                  <input type="number" step="any" required value={recRate} onChange={(e) => setRecRate(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setRecTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-sky-600 text-white font-bold">Confirm &amp; Stock</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PURCHASE RAW MATERIAL MODAL */}
      {showMatModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Purchase Raw Material (Boxes, Buttons, Zips, Labels)</span>
              <button onClick={() => setShowMatModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveMatBill} className="p-5 space-y-3.5 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">Select Vendor *</label>
                  <select required value={mVendorId} onChange={(e) => setMVendorId(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-bold">
                    {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Bill No</label>
                  <input value={mBillNo} onChange={(e) => setMBillNo(e.target.value)} placeholder="RM-12" className="w-full px-3 py-2 rounded-xl border" />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Date</label>
                  <input type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border" />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Raw Material Items ({mItems.length})</span>
                  <button
                    type="button"
                    onClick={() => setMItems((p) => [...p, { category: 'Button', item_name: '', unit: 'pcs', qty: '', rate: '' }])}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold"
                  >
                    + Add Material
                  </button>
                </div>
                {mItems.map((it, idx) => (
                  <div key={idx} className="p-3 rounded-xl border bg-slate-50 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                      <select
                        value={it.category}
                        onChange={(e) => setMItems((p) => p.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)))}
                        className="px-2 py-1.5 rounded-lg border bg-white font-bold"
                      >
                        {RAW_MATERIAL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <input
                        required
                        value={it.item_name}
                        onChange={(e) => setMItems((p) => p.map((r, i) => (i === idx ? { ...r, item_name: e.target.value } : r)))}
                        placeholder="Item Name (e.g. 5-inch Black Zip) *"
                        className="col-span-2 px-2.5 py-1.5 rounded-lg border bg-white"
                      />
                      <select
                        value={it.unit}
                        onChange={(e) => setMItems((p) => p.map((r, i) => (i === idx ? { ...r, unit: e.target.value } : r)))}
                        className="px-2 py-1.5 rounded-lg border bg-white font-bold"
                      >
                        <option value="pcs">pcs</option>
                        <option value="box">box</option>
                        <option value="pkt">pkt</option>
                        <option value="roll">roll</option>
                        <option value="kg">kg</option>
                      </select>
                      <input
                        required
                        type="number"
                        step="any"
                        min={0.1}
                        value={it.qty}
                        onChange={(e) => setMItems((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Qty *"
                        className="px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                      />
                      <input
                        required
                        type="number"
                        step="any"
                        min={0}
                        value={it.rate}
                        onChange={(e) => setMItems((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))}
                        placeholder="Rate ₹ *"
                        className="px-2.5 py-1.5 rounded-lg border bg-white font-bold"
                      />
                    </div>
                    {mItems.length > 1 && (
                      <div className="flex justify-end">
                        <button type="button" onClick={() => setMItems((p) => p.filter((_, i) => i !== idx))} className="text-[11px] font-bold text-rose-600 hover:underline">
                          Remove Row
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-between px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 font-bold text-indigo-900">
                <span>Bill Total</span>
                <span>₹{mItems.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0).toLocaleString('en-IN')}</span>
              </div>

              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowMatModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 disabled:opacity-50 text-white font-bold">
                  {saving ? 'Saving...' : 'Save Raw Materials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PAY VENDOR MODAL */}
      {payVendorTarget && (
        <div className="fixed inset-0 z-[225] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Pay Vendor — {payVendorTarget.name}</span>
              <button onClick={() => setPayVendorTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handlePayVendor} className="p-5 space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Vendor</label>
                <select
                  value={payVendorTarget.id}
                  onChange={(e) => {
                    const v = vendors.find((x) => x.id === e.target.value);
                    if (v) {
                      setPayVendorTarget(v);
                      setPayAmt(String(Math.max(0, v.balance_due || 0)));
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border bg-white font-bold"
                >
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} (Due: ₹{Math.max(0, v.balance_due || 0).toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Amount (₹)</label>
                <input type="number" required min={1} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-black text-base" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Payment Mode</label>
                <select value={payMode} onChange={(e) => setPayMode(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                  <option value="Bank Transfer">Bank Transfer / NEFT</option>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              <input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Bill ref / notes" className="w-full px-3 py-2 rounded-xl border" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setPayVendorTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-white font-bold">
                  {saving ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {editItem && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold capitalize">Edit {editItem.type}</span>
              <button onClick={() => setEditItem(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3 text-xs">
              {editItem.type === 'vendor' && (
                <>
                  <input required value={editItem.data.name || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, name: e.target.value } })} placeholder="Vendor Name *" className="w-full px-3 py-2 rounded-xl border" />
                  <div className="grid grid-cols-2 gap-3">
                    <input value={editItem.data.phone || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, phone: e.target.value } })} placeholder="Phone" className="px-3 py-2 rounded-xl border" />
                    <input value={editItem.data.city || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, city: e.target.value } })} placeholder="City" className="px-3 py-2 rounded-xl border" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input value={editItem.data.gstin || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, gstin: e.target.value } })} placeholder="GSTIN" className="px-3 py-2 rounded-xl border" />
                    <input type="number" value={editItem.data.credit_days ?? 30} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, credit_days: e.target.value } })} placeholder="Credit Days" className="px-3 py-2 rounded-xl border" />
                  </div>
                </>
              )}
              {editItem.type === 'fabric' && (
                <>
                  <input required value={editItem.data.fabric_name || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, fabric_name: e.target.value } })} placeholder="Fabric Name *" className="w-full px-3 py-2 rounded-xl border font-bold" />
                  <div className="grid grid-cols-2 gap-3">
                    <input value={editItem.data.gsm || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, gsm: e.target.value } })} placeholder="GSM" className="px-3 py-2 rounded-xl border" />
                    <input value={editItem.data.color || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, color: e.target.value } })} placeholder="Color" className="px-3 py-2 rounded-xl border" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input type="number" step="any" required value={editItem.data.qty ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, qty: e.target.value } })} placeholder="Qty" className="px-3 py-2 rounded-xl border font-bold" />
                    <input type="number" step="any" required value={editItem.data.rate ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, rate: e.target.value } })} placeholder="Rate" className="px-3 py-2 rounded-xl border font-bold" />
                  </div>
                </>
              )}
              {editItem.type === 'material' && (
                <>
                  <input required value={editItem.data.item_name || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, item_name: e.target.value } })} placeholder="Item Name *" className="w-full px-3 py-2 rounded-xl border font-bold" />
                  <div className="grid grid-cols-2 gap-3">
                    <input type="number" step="any" required value={editItem.data.qty ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, qty: e.target.value } })} placeholder="Qty" className="px-3 py-2 rounded-xl border font-bold" />
                    <input type="number" step="any" required value={editItem.data.rate ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, rate: e.target.value } })} placeholder="Rate" className="px-3 py-2 rounded-xl border font-bold" />
                  </div>
                </>
              )}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setEditItem(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-bold">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FABRIC GR MODAL */}
      {grTarget && (
        <div className="fixed inset-0 z-[225] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Fabric Goods Return (GR) — {grTarget.fabric_name}</span>
              <button onClick={() => setGrTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveFabricGr} className="p-5 space-y-3 text-xs">
              <div className="text-[11px] text-slate-500">
                Vendor: <b>{grTarget.vendor_name}</b> · Available: <b>{grTarget.remaining_qty} {grTarget.unit}</b> @ ₹{grTarget.rate}
              </div>
              <div>
                <label className="font-semibold block mb-1">Return Qty ({grTarget.unit}) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  min={0.01}
                  max={grTarget.remaining_qty}
                  value={grQty}
                  onChange={(e) => setGrQty(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border font-black text-base"
                />
              </div>
              <input
                value={grNotes}
                onChange={(e) => setGrNotes(e.target.value)}
                placeholder="Reason (e.g. shade mismatch, damage)"
                className="w-full px-3 py-2 rounded-xl border"
              />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setGrTarget(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-amber-600 text-white font-bold">Record GR</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
