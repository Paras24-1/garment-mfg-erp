'use client';

import React, { useState } from 'react';
import {
  Camera,
  Plus,
  Printer,
  ScanLine,
  Trash2,
  Users,
  IndianRupee,
  AlertTriangle,
  X,
  ShoppingCart,
  RotateCcw,
  Download,
  Edit3,
  BookOpen,
  Search,
  Phone,
  MapPin,
  CheckCircle2,
  LayoutGrid,
  List,
} from 'lucide-react';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';
import { Article, Customer, SalesInvoice } from '@/types/erp';
import { resolveBarcodeScan } from '@/lib/lotUtils';
import { downloadCsv } from '@/lib/exportCsv';
import BulkActionBar from '@/components/erp/BulkActionBar';

export default function SalesBillingView({
  articles,
  lots = [],
  legacyArticles = [],
  customers,
  sales,
  customerPayments,
  salesReturns = [],
  canDelete,
  onRefresh,
  onToast,
  preselectedPayCustomer,
  onClearPreselectedPay,
  activeMode,
}: {
  articles: any[];
  lots?: any[];
  legacyArticles?: any[];
  customers: Customer[];
  sales: SalesInvoice[];
  customerPayments: any[];
  salesReturns?: any[];
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  preselectedPayCustomer?: Customer | null;
  onClearPreselectedPay?: () => void;
  activeMode?: 'pos' | 'customers' | 'invoices';
}) {
  const [subTab, setSubTab] = useState<'pos' | 'customers' | 'invoices'>(activeMode || 'pos');
  const [saving, setSaving] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  // Direct Sales Order / Invoice Cart
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [cart, setCart] = useState<Array<{ article_id: string; code: string; art_no?: string; size?: string; lot_id?: string; lot_code?: string; name: string; barcode: string; qty: number; rate: number; max: number }>>([]);
  const [discount, setDiscount] = useState('0');
  const [tax, setTax] = useState('0');
  const [paidNow, setPaidNow] = useState('0');
  const [payMode, setPayMode] = useState('Credit');
  const [invDate, setInvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invNotes, setInvNotes] = useState('');
  const [printInv, setPrintInv] = useState<SalesInvoice | null>(null);

  // Add Customer Modal
  const [showCustModal, setShowCustModal] = useState(false);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cCity, setCCity] = useState('');
  const [cGstin, setCGstin] = useState('');
  const [cCreditDays, setCCreditDays] = useState('15');

  // Receive Payment Modal
  const [payTarget, setPayTarget] = useState<Customer | null>(preselectedPayCustomer || null);
  const [rcpAmt, setRcpAmt] = useState(preselectedPayCustomer ? String(preselectedPayCustomer.balance_due || 0) : '');
  const [rcpMode, setRcpMode] = useState('Bank / UPI');
  const [rcpNotes, setRcpNotes] = useState('');
  const [rcpInvoiceId, setRcpInvoiceId] = useState('');
  const [rcpInvoiceNo, setRcpInvoiceNo] = useState('');

  // Sales Return / Credit Note Modal
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [retCustId, setRetCustId] = useState(customers[0]?.id || '');
  const [retInvId, setRetInvId] = useState('');
  const [retArtId, setRetArtId] = useState(articles[0]?.id || '');
  const [retQty, setRetQty] = useState('1');
  const [retRate, setRetRate] = useState('');
  const [retNotes, setRetNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editItem, setEditItem] = useState<{ type: 'customer' | 'invoice'; data: any } | null>(null);
  const [passbookCust, setPassbookCust] = useState<Customer | null>(null);
  const [custSearch, setCustSearch] = useState('');
  const [custFilter, setCustFilter] = useState<'ALL' | 'OVERDUE' | 'PENDING' | 'CLEARED'>('ALL');
  const [custSort, setCustSort] = useState<'due_desc' | 'sales_desc' | 'overdue_desc' | 'name_asc'>('due_desc');
  const [custViewMode, setCustViewMode] = useState<'cards' | 'table'>('cards');

  // Manual Sales Invoice Modal (in Sales Invoices section)
  const [showManualSale, setShowManualSale] = useState(false);
  const [msCustId, setMsCustId] = useState(customers[0]?.id || '');
  const [msItems, setMsItems] = useState<Array<{ article_id: string; qty: string; rate: string }>>([]);
  const [msDiscount, setMsDiscount] = useState('0');
  const [msTax, setMsTax] = useState('0');
  const [msPaid, setMsPaid] = useState('0');
  const [msPayMode, setMsPayMode] = useState('Credit');
  const [msDate, setMsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [msNotes, setMsNotes] = useState('');

  const handleManualSaleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cid = msCustId || customers[0]?.id;
    if (!cid) { onToast('Add and select a Customer first'); setShowCustModal(true); return; }
    const cleanItems = msItems
      .map((r) => {
        const art = articles.find((a) => a.id === r.article_id);
        const q = Number(r.qty) || 0;
        const rate = Number(r.rate) || 0;
        if (!art || q <= 0) return null;
        return { article_id: art.id, barcode: art.barcode, qty: q, rate };
      })
      .filter(Boolean);
    if (cleanItems.length === 0) { onToast('Add at least 1 product with qty > 0'); return; }

    setSaving(true);
    try {
      const res = await fetch('/api/erp/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_invoice',
          customer_id: cid,
          date: msDate,
          items: cleanItems,
          discount: Number(msDiscount) || 0,
          tax: Number(msTax) || 0,
          paid_amount: Number(msPaid) || 0,
          payment_mode: msPayMode,
          notes: msNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Created Sales Invoice ${json.invoice.invoice_no}!`);
        setShowManualSale(false);
        setMsItems([]);
        setMsDiscount('0');
        setMsTax('0');
        setMsPaid('0');
        setMsDate(new Date().toISOString().slice(0, 10));
        setMsNotes('');
        setPrintInv(json.invoice);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to create invoice');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    const res = await fetch('/api/erp/sales', {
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

  const handleCreateSalesReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    const cid = retCustId || customers[0]?.id;
    const aid = retArtId || articles[0]?.id;
    if (!cid || !aid) {
      onToast('Select customer and product');
      return;
    }
    const art = articles.find((a) => a.id === aid);
    const res = await fetch('/api/erp/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_sales_return',
        customer_id: cid,
        invoice_id: retInvId || undefined,
        items: [{ article_id: aid, qty: Number(retQty) || 0, rate: Number(retRate || art?.wholesale_rate) || 0 }],
        notes: retNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Recorded Sales Return ${json.salesReturn.id} (+${json.salesReturn.total_qty} pcs back to stock)`);
      setShowReturnModal(false);
      setRetQty('1');
      setRetNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed to record sales return');
    }
  };

  const handleExportCsv = () => {
    if (subTab === 'customers') {
      downloadCsv(
        `customer-accounts-${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Customer', 'City', 'Phone', 'Total Sales', 'Received', 'Balance Due', 'Max Days Overdue'],
        customers.map((c) => [c.id, c.name, c.city, c.phone, c.total_sales || 0, c.total_received || 0, c.balance_due || 0, c.max_days_overdue || 0])
      );
    } else {
      downloadCsv(
        `sales-invoices-${new Date().toISOString().slice(0, 10)}.csv`,
        ['Invoice #', 'Date', 'Due Date', 'Customer', 'Qty', 'Net Amount', 'Balance Due', 'Status'],
        sales.map((i) => [i.invoice_no, i.date, i.due_date, i.customer_name, i.total_qty, i.net_amount, i.balance_due, i.status])
      );
    }
    onToast('CSV exported!');
  };

  React.useEffect(() => {
    if (activeMode) {
      setSubTab(activeMode);
    }
  }, [activeMode]);

  React.useEffect(() => {
    if (preselectedPayCustomer) {
      setPayTarget(preselectedPayCustomer);
      setRcpAmt(String(preselectedPayCustomer.balance_due || 0));
      setSubTab('customers');
    }
  }, [preselectedPayCustomer]);

  const addArticleToCart = (art: any, scanMeta?: { barcode?: string; size?: string; lot_id?: string; lot_code?: string; art_no?: string; wholesale_rate?: number }) => {
    const stock = Number(art.ready_stock) || 0;
    const itemBarcode = scanMeta?.barcode || art.barcode;
    if (stock <= 0) {
      onToast(`${art.code} has 0 Ready Stock! Complete Packing on a lot first.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.barcode === itemBarcode && x.article_id === art.id);
      const usedOtherRows = prev
        .filter((x, i) => x.article_id === art.id && i !== idx)
        .reduce((s, x) => s + x.qty, 0);
      const avail = Math.max(0, stock - usedOtherRows);
      if (avail <= 0) {
        onToast(`Max ready stock (${stock} pcs) already in cart for ${art.code}`);
        return prev;
      }
      if (idx !== -1) {
        const nextQty = Math.min(avail, prev[idx].qty + 1);
        return prev.map((x, i) => (i === idx ? { ...x, qty: nextQty, max: stock } : x));
      }
      return [
        ...prev,
        {
          article_id: art.id,
          code: art.code,
          art_no: scanMeta?.art_no || art.art_no || art.code,
          size: scanMeta?.size || '',
          lot_id: scanMeta?.lot_id || '',
          lot_code: scanMeta?.lot_code || '',
          name: art.name,
          barcode: itemBarcode,
          qty: 1,
          rate: Number(scanMeta?.wholesale_rate ?? art.wholesale_rate) || 0,
          max: stock,
        },
      ];
    });
    onToast(`Added ${art.code}${scanMeta?.size ? ` (Size ${scanMeta.size})` : ''} to Sales Order`);
  };

  const handleBarcodeLookup = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const resolved = resolveBarcodeScan(clean, lots, articles, legacyArticles);
    if (!resolved) {
      onToast(`No Lot+Size barcode or Art # found for "${clean}"`);
      return;
    }
    addArticleToCart(
      {
        id: resolved.stockKey,
        code: resolved.code,
        art_no: resolved.art_no,
        name: resolved.name,
        barcode: resolved.barcode,
        wholesale_rate: resolved.wholesale_rate,
        ready_stock: resolved.ready_stock,
      },
      {
        barcode: resolved.barcode,
        size: resolved.size,
        lot_id: resolved.lot_id,
        lot_code: resolved.lot_code,
        art_no: resolved.art_no,
        wholesale_rate: resolved.wholesale_rate,
      }
    );
    setBarcodeInput('');
  };

  const subtotal = cart.reduce((s, c) => s + c.qty * c.rate, 0);
  const netAmount = Math.max(0, subtotal - (Number(discount) || 0) + (Number(tax) || 0));

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cid = customerId || customers[0]?.id;
    if (!cid) { onToast('Add and select a Customer first'); setShowCustModal(true); return; }
    if (cart.length === 0) { onToast('Scan or select at least 1 article'); return; }

    setSaving(true);
    try {
      const res = await fetch('/api/erp/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_invoice',
          customer_id: cid,
          date: invDate,
          items: cart.map((c) => ({
            article_id: c.article_id,
            art_no: c.art_no || c.code,
            size: c.size || '',
            lot_id: c.lot_id || '',
            lot_code: c.lot_code || '',
            barcode: c.barcode,
            qty: c.qty,
            rate: c.rate,
          })),
          discount: Number(discount) || 0,
          tax: Number(tax) || 0,
          paid_amount: Number(paidNow) || 0,
          payment_mode: payMode,
          notes: invNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(`Created Direct Sales Invoice ${json.invoice.invoice_no}!`);
        setCart([]); setDiscount('0'); setTax('0'); setPaidNow('0'); setInvNotes('');
        setPrintInv(json.invoice);
        await onRefresh();
      } else {
        onToast(json.error || 'Failed to create invoice');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/erp/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_customer',
        name: cName,
        phone: cPhone,
        city: cCity,
        gstin: cGstin,
        credit_days: Number(cCreditDays) || 15,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Added customer ${json.customer.name}`);
      setCustomerId(json.customer.id);
      setShowCustModal(false);
      setCName(''); setCPhone(''); setCCity(''); setCGstin('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

  const handleReceivePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const res = await fetch('/api/erp/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'receive_payment',
        customer_id: payTarget.id,
        invoice_id: rcpInvoiceId || undefined,
        amount: Number(rcpAmt) || 0,
        mode: rcpMode,
        notes: rcpNotes || (rcpInvoiceNo ? `Against ${rcpInvoiceNo}` : ''),
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Received ${json.receipt.id} (₹${json.receipt.amount}) from ${payTarget.name}`);
      setPayTarget(null);
      setRcpInvoiceId('');
      setRcpInvoiceNo('');
      onClearPreselectedPay?.();
      setRcpAmt(''); setRcpNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

  const handleDelete = async (type: 'invoice' | 'customer' | 'customer_payment' | 'sales_return', id: string, label: string) => {
    if (!canDelete) return;
    if (!window.confirm(`Move ${label} to Trash?`)) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/erp/sales?type=${type}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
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

  const handleBulkDelete = async () => {
    const delType = subTab === 'customers' ? 'customer' : 'invoice';
    for (const id of selectedIds) {
      await fetch(`/api/erp/sales?type=${delType}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    onToast(`Moved ${selectedIds.length} ${delType}(s) to Trash`);
    setSelectedIds([]);
    await onRefresh();
  };

  const selectedCustomer = customers.find((c) => c.id === (customerId || customers[0]?.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {activeMode ? (
          <div className="flex items-center gap-2">
            <span className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-black flex items-center gap-1.5">
              {activeMode === 'pos' && <><ScanLine className="w-3.5 h-3.5" /> Barcode Sales Billing</>}
              {activeMode === 'customers' && <><Users className="w-3.5 h-3.5" /> Customer Accounts ({customers.length})</>}
              {activeMode === 'invoices' && <><ShoppingCart className="w-3.5 h-3.5" /> Sales Invoices ({sales.length})</>}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSubTab('pos')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                subTab === 'pos' ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" /> Barcode Sales Billing
            </button>
            <button
              onClick={() => setSubTab('customers')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                subTab === 'customers' ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Customer Accounts ({customers.length})
            </button>
            <button
              onClick={() => setSubTab('invoices')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                subTab === 'invoices' ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" /> Sales Invoices ({sales.length})
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(subTab === 'customers' || subTab === 'invoices') && (
            <button
              onClick={handleExportCsv}
              className="px-3.5 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          {subTab === 'invoices' && (
            <>
              <button
                onClick={() => {
                  const firstArt = articles.find((a) => (a.ready_stock || 0) > 0) || articles[0];
                  setMsCustId(customers[0]?.id || '');
                  setMsItems(firstArt ? [{ article_id: firstArt.id, qty: '1', rate: String(firstArt.wholesale_rate || 0) }] : []);
                  setMsDiscount('0');
                  setMsTax('0');
                  setMsPaid('0');
                  setMsDate(new Date().toISOString().slice(0, 10));
                  setMsNotes('');
                  setShowManualSale(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Sales
              </button>
              <button
                onClick={() => {
                  if (!retCustId && customers[0]?.id) setRetCustId(customers[0].id);
                  if (!retArtId && articles[0]?.id) {
                    setRetArtId(articles[0].id);
                    setRetRate(String(articles[0].wholesale_rate || ''));
                  }
                  setShowReturnModal(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Sales Return
              </button>
            </>
          )}
          <button
            onClick={() => setShowCustModal(true)}
            className="px-4 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Add Customer
          </button>
        </div>
      </div>

      {/* BARCODE POS & DIRECT SALES */}
      {subTab === 'pos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-4">
            {/* Barcode Scanner Input Bar */}
            <div className="rounded-2xl border bg-white p-4 space-y-3">
              <div className="text-xs font-black text-slate-800 uppercase tracking-wider">
                Scan Article Barcode or Select Ready Article
              </div>
              <div className="flex flex-wrap gap-2">
                <form
                  onSubmit={(e) => { e.preventDefault(); handleBarcodeLookup(barcodeInput); }}
                  className="flex-1 min-w-[220px] flex gap-2"
                >
                  <input
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="Scan barcode with USB/Bluetooth scanner or type code + Enter…"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border font-mono text-xs outline-none focus:border-indigo-500"
                  />
                  <button type="submit" className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold">
                    Add
                  </button>
                </form>
                <button
                  type="button"
                  onClick={() => setShowScanner(true)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" /> Camera Scan
                </button>
              </div>

              <div>
                <select
                  value=""
                  onChange={(e) => {
                    const art = articles.find((a) => a.id === e.target.value);
                    if (art) addArticleToCart(art);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border bg-slate-50 text-xs font-bold text-slate-700"
                >
                  <option value="">— Or Select Article from Ready Stock —</option>
                  {articles.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name} (Barcode: {a.barcode} · {a.ready_stock || 0} pcs Ready · ₹{a.wholesale_rate})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Cart Table */}
            <div className="rounded-2xl border bg-white overflow-hidden">
              <div className="px-4 py-3 border-b bg-slate-50 text-xs font-bold text-slate-800">
                Sales Order Items ({cart.length})
              </div>
              {cart.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Scan an article barcode above to automatically generate a sales order.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                        <th className="px-4 py-2.5 text-left">Article</th>
                        <th className="px-4 py-2.5 text-right">Qty</th>
                        <th className="px-4 py-2.5 text-right">Rate (₹)</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                        <th className="px-4 py-2.5 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cart.map((item, idx) => (
                        <tr key={`${item.article_id}-${item.barcode}-${idx}`}>
                          <td className="px-4 py-2.5">
                            <div className="font-bold text-slate-900">
                              {item.code} — {item.name}
                              {item.size ? <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-black">Size {item.size}</span> : null}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {item.barcode}{item.lot_code ? ` · Lot ${item.lot_code}` : ''} · Max {item.max} pcs
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <input
                              type="number"
                              min={1}
                              max={item.max}
                              value={item.qty}
                              onChange={(e) => {
                                const q = Math.max(1, Math.min(item.max, Number(e.target.value) || 1));
                                setCart((p) => p.map((r, i) => (i === idx ? { ...r, qty: q } : r)));
                              }}
                              className="w-16 px-2 py-1 rounded-lg border text-right font-bold"
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              value={item.rate}
                              onChange={(e) => {
                                const rt = Math.max(0, Number(e.target.value) || 0);
                                setCart((p) => p.map((r, i) => (i === idx ? { ...r, rate: rt } : r)));
                              }}
                              className="w-20 px-2 py-1 rounded-lg border text-right font-bold"
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right font-black">₹{(item.qty * item.rate).toLocaleString('en-IN')}</td>
                          <td className="px-4 py-2.5 text-right">
                            <button onClick={() => setCart((p) => p.filter((_, i) => i !== idx))} className="text-rose-600 p-1">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Checkout / Direct Invoice Panel */}
          <form onSubmit={handleCreateInvoice} className="rounded-2xl border bg-white p-5 space-y-3.5 text-xs h-fit">
            <div className="text-sm font-black text-slate-900">Direct Sales Invoice</div>
            <div>
              <label className="font-semibold block mb-1">Select Customer *</label>
              <select
                required
                value={customerId || customers[0]?.id || ''}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border bg-white font-bold"
              >
                {customers.length === 0 && <option value="">No customers — click + Add Customer</option>}
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} {c.city ? `(${c.city})` : ''}</option>
                ))}
              </select>
              {selectedCustomer && (selectedCustomer.balance_due || 0) > 0 && (
                <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Existing Pending Due: ₹{(selectedCustomer.balance_due || 0).toLocaleString('en-IN')}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="font-semibold block mb-1">Discount (₹)</label>
                <input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Tax (₹)</label>
                <input type="number" min={0} value={tax} onChange={(e) => setTax(e.target.value)} placeholder="Manual" className="w-full px-3 py-2 rounded-xl border font-bold" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Paid Now (₹)</label>
                <input type="number" min={0} value={paidNow} onChange={(e) => setPaidNow(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold text-emerald-700" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold block mb-1">Invoice Date *</label>
                <input type="date" required value={invDate} onChange={(e) => setInvDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-bold" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Payment Mode</label>
                <select value={payMode} onChange={(e) => setPayMode(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                  <option value="Credit">Credit (Pay Later)</option>
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
            </div>

            <input value={invNotes} onChange={(e) => setInvNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />

            <div className="p-3 rounded-xl bg-slate-900 text-white space-y-1">
              <div className="flex justify-between text-slate-400"><span>Subtotal</span><span>₹{subtotal.toLocaleString('en-IN')}</span></div>
              {(Number(tax) || 0) > 0 && (
                <div className="flex justify-between text-slate-300"><span>Tax (Manual)</span><span>+₹{(Number(tax) || 0).toLocaleString('en-IN')}</span></div>
              )}
              <div className="flex justify-between text-sm font-black"><span>Net Invoice</span><span>₹{netAmount.toLocaleString('en-IN')}</span></div>
              <div className="flex justify-between text-amber-300 font-bold">
                <span>Balance Due</span>
                <span>₹{Math.max(0, netAmount - (Number(paidNow) || 0)).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={cart.length === 0 || saving}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm disabled:opacity-50"
            >
              Generate Sales Invoice
            </button>
          </form>
        </div>
      )}

      {/* CUSTOMER ACCOUNTS */}
      {subTab === 'customers' && (() => {
        const totalCustSales = customers.reduce((s, c) => s + (Number(c.total_sales) || 0), 0);
        const totalCustRec = customers.reduce((s, c) => s + (Number(c.total_received) || 0), 0);
        const totalCustDue = customers.reduce((s, c) => s + (Number(c.balance_due) || 0), 0);
        const overdueCustCount = customers.filter((c) => (c.balance_due || 0) > 0 && (c.max_days_overdue || 0) > 0).length;
        const pendingCustCount = customers.filter((c) => (c.balance_due || 0) > 0).length;
        const collectPct = totalCustSales > 0 ? Math.min(100, Math.round((totalCustRec / totalCustSales) * 100)) : 0;

        const filteredCusts = customers
          .filter((c) => {
            if (custFilter === 'OVERDUE' && !((c.balance_due || 0) > 0 && (c.max_days_overdue || 0) > 0)) return false;
            if (custFilter === 'PENDING' && !((c.balance_due || 0) > 0)) return false;
            if (custFilter === 'CLEARED' && (c.balance_due || 0) > 0) return false;
            if (custSearch.trim()) {
              const q = custSearch.trim().toLowerCase();
              return (
                String(c.name || '').toLowerCase().includes(q) ||
                String(c.id || '').toLowerCase().includes(q) ||
                String(c.city || '').toLowerCase().includes(q) ||
                String(c.phone || '').toLowerCase().includes(q) ||
                String(c.gstin || '').toLowerCase().includes(q)
              );
            }
            return true;
          })
          .sort((a, b) => {
            if (custSort === 'sales_desc') return (Number(b.total_sales) || 0) - (Number(a.total_sales) || 0);
            if (custSort === 'overdue_desc') return (Number(b.max_days_overdue) || 0) - (Number(a.max_days_overdue) || 0);
            if (custSort === 'name_asc') return String(a.name || '').localeCompare(String(b.name || ''));
            return (Number(b.balance_due) || 0) - (Number(a.balance_due) || 0);
          });

        return (
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="erp-card p-4 bg-gradient-to-br from-slate-900 to-slate-800 text-white border-0">
              <div className="text-[10px] font-bold uppercase text-slate-300">Total Customers</div>
              <div className="text-2xl font-black mt-1">{customers.length}</div>
              <div className="text-[11px] text-slate-300 mt-1">{pendingCustCount} with open balance</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-500">Total Sales Billed</div>
              <div className="text-2xl font-black text-indigo-600 mt-1">₹{totalCustSales.toLocaleString('en-IN')}</div>
              <div className="text-[11px] text-slate-400 mt-1">{sales.length} total invoices</div>
            </div>
            <div className="erp-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-500">Total Collected</div>
              <div className="text-2xl font-black text-emerald-600 mt-1">₹{totalCustRec.toLocaleString('en-IN')}</div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${collectPct}%` }} />
              </div>
              <div className="text-[10px] text-emerald-700 font-bold mt-1">{collectPct}% recovery rate</div>
            </div>
            <div className="erp-card p-4 border-rose-200 bg-rose-50/40">
              <div className="text-[10px] font-bold uppercase text-rose-700">Receivable / Balance Due</div>
              <div className="text-2xl font-black text-rose-600 mt-1">₹{totalCustDue.toLocaleString('en-IN')}</div>
              <div className="text-[11px] text-rose-700 font-semibold mt-1">
                {overdueCustCount > 0 ? `${overdueCustCount} overdue party(s)` : 'No overdue accounts'}
              </div>
            </div>
          </div>

          {/* Search, Filter, Sort & View Toggle Bar */}
          <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  placeholder="Search party, city, phone, GSTIN..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border bg-white text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {([
                  { id: 'ALL', label: `All (${customers.length})` },
                  { id: 'OVERDUE', label: `Overdue (${overdueCustCount})` },
                  { id: 'PENDING', label: `Pending (${pendingCustCount})` },
                  { id: 'CLEARED', label: 'Cleared' },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCustFilter(f.id)}
                    className={`px-2.5 py-1.5 rounded-xl font-bold text-[11px] ${
                      custFilter === f.id ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={custSort}
                onChange={(e) => setCustSort(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-xl border bg-white text-xs font-bold text-slate-700"
              >
                <option value="due_desc">Highest Balance Due</option>
                <option value="overdue_desc">Most Overdue</option>
                <option value="sales_desc">Highest Sales</option>
                <option value="name_asc">Name A → Z</option>
              </select>
              <div className="flex rounded-xl border bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setCustViewMode('cards')}
                  title="Card View"
                  className={`p-1.5 rounded-lg ${custViewMode === 'cards' ? 'bg-white shadow-xs text-indigo-600' : 'text-slate-500'}`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCustViewMode('table')}
                  title="Table View"
                  className={`p-1.5 rounded-lg ${custViewMode === 'table' ? 'bg-white shadow-xs text-indigo-600' : 'text-slate-500'}`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <BulkActionBar
            count={selectedIds.length}
            itemLabel="customer"
            canDelete={canDelete}
            totalCount={filteredCusts.length}
            allSelected={selectedIds.length === filteredCusts.length && filteredCusts.length > 0}
            onSelectAll={() => setSelectedIds(selectedIds.length === filteredCusts.length ? [] : filteredCusts.map((c) => c.id))}
            onClear={() => setSelectedIds([])}
            onExportSelected={handleExportCsv}
            onBulkDelete={handleBulkDelete}
          />

          {custViewMode === 'cards' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredCusts.map((c) => {
                const billed = Number(c.total_sales) || 0;
                const rec = Number(c.total_received) || 0;
                const due = Number(c.balance_due) || 0;
                const pct = billed > 0 ? Math.min(100, Math.round((rec / billed) * 100)) : 100;
                const custInvs = sales.filter((s) => s.customer_id === c.id);
                const initials = String(c.name || 'C').split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
                const isSelected = selectedIds.includes(c.id);
                return (
                  <div
                    key={c.id}
                    className={`erp-card p-4 space-y-3 transition ${
                      deletingId === c.id ? 'erp-deleting' : isSelected ? 'ring-2 ring-indigo-500 bg-indigo-50/30' : 'hover:shadow-md'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => setSelectedIds((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                          className="w-3.5 h-3.5 accent-indigo-600 shrink-0"
                        />
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                          {initials || 'CU'}
                        </div>
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 text-sm truncate">{c.name}</div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                            <span className="font-mono">{c.id}</span>
                            {c.city && <span className="inline-flex items-center gap-0.5"><MapPin className="w-3 h-3" /> {c.city}</span>}
                            {c.phone && (
                              <a href={`tel:${c.phone}`} className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline">
                                <Phone className="w-3 h-3" /> {c.phone}
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                      {due <= 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px] shrink-0 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Cleared
                        </span>
                      ) : (c.max_days_overdue || 0) > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-black text-[10px] shrink-0">
                          {c.max_days_overdue}d Overdue
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px] shrink-0">
                          Pending
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-center">
                      <div>
                        <div className="text-[10px] text-slate-500 font-semibold">Total Sales</div>
                        <div className="font-black text-slate-900 text-xs mt-0.5">₹{billed.toLocaleString('en-IN')}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 font-semibold">Received</div>
                        <div className="font-black text-emerald-600 text-xs mt-0.5">₹{rec.toLocaleString('en-IN')}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 font-semibold">Balance Due</div>
                        <div className={`font-black text-xs mt-0.5 ${due > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                          ₹{due.toLocaleString('en-IN')}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold">
                        <span>{custInvs.length} invoice(s) · {c.credit_days ?? 15}d credit{c.gstin ? ` · ${c.gstin}` : ''}</span>
                        <span className="font-bold text-slate-700">{pct}% paid</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${due <= 0 ? 'bg-emerald-500' : (c.max_days_overdue || 0) > 0 ? 'bg-rose-500' : 'bg-indigo-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setPassbookCust(c)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3 h-3" /> Passbook
                        </button>
                        <button
                          onClick={() => { setPayTarget(c); setRcpInvoiceId(''); setRcpInvoiceNo(''); setRcpAmt(String(Math.max(0, due))); }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <IndianRupee className="w-3 h-3" /> Receive
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setEditItem({ type: 'customer', data: { id: c.id, name: c.name, phone: c.phone, city: c.city, gstin: c.gstin, credit_days: c.credit_days } })}
                          title="Edit Customer"
                          className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button onClick={() => handleDelete('customer', c.id, c.name)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredCusts.length === 0 && (
                <div className="col-span-full erp-card p-8 text-center text-xs text-slate-400">
                  No customers match your filter.
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                      <th className="px-3 py-3 w-8">
                        <input
                          type="checkbox"
                          checked={filteredCusts.length > 0 && selectedIds.length === filteredCusts.length}
                          onChange={() => setSelectedIds(selectedIds.length === filteredCusts.length ? [] : filteredCusts.map((c) => c.id))}
                          className="w-3.5 h-3.5 accent-indigo-600"
                        />
                      </th>
                      <th className="px-4 py-3 text-left">Customer</th>
                      <th className="px-4 py-3 text-left">City / Phone</th>
                      <th className="px-4 py-3 text-right">Total Sales</th>
                      <th className="px-4 py-3 text-right">Received</th>
                      <th className="px-4 py-3 text-right">Balance Due</th>
                      <th className="px-4 py-3 text-center">Flag</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCusts.map((c) => (
                      <tr key={c.id} className={deletingId === c.id ? 'erp-deleting' : selectedIds.includes(c.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}>
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={() => setSelectedIds((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                            className="w-3.5 h-3.5 accent-indigo-600"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{c.name}</div>
                          <div className="text-[10px] text-slate-400">{c.id} {c.gstin ? `· ${c.gstin}` : ''}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{c.city || '—'} {c.phone ? `· ${c.phone}` : ''}</td>
                        <td className="px-4 py-3 text-right font-semibold">₹{(c.total_sales || 0).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 text-right text-emerald-600 font-semibold">₹{(c.total_received || 0).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 text-right font-black text-rose-600">₹{(c.balance_due || 0).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3 text-center">
                          {(c.balance_due || 0) <= 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">Cleared</span>
                          ) : (c.max_days_overdue || 0) > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-black text-[10px]">{c.max_days_overdue}d Overdue</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">Pending</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            onClick={() => setPassbookCust(c)}
                            title="Open Customer Passbook"
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 font-bold inline-flex items-center gap-1"
                          >
                            <BookOpen className="w-3 h-3" /> Passbook
                          </button>
                          <button
                            onClick={() => { setPayTarget(c); setRcpInvoiceId(''); setRcpInvoiceNo(''); setRcpAmt(String(Math.max(0, c.balance_due || 0))); }}
                            className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                          >
                            <IndianRupee className="w-3 h-3" /> Receive
                          </button>
                          <button
                            onClick={() => setEditItem({ type: 'customer', data: { id: c.id, name: c.name, phone: c.phone, city: c.city, gstin: c.gstin, credit_days: c.credit_days } })}
                            title="Edit Customer"
                            className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDelete && (
                            <button onClick={() => handleDelete('customer', c.id, c.name)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50">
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

          {customerPayments.length > 0 && (
            <div className="rounded-2xl border bg-white overflow-hidden">
              <div className="px-4 py-3 border-b bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-between">
                <span>Customer Payment Receipts ({customerPayments.length})</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {customerPayments.map((cp) => (
                      <tr key={cp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{cp.id}</td>
                        <td className="px-4 py-2.5 text-slate-500">{cp.date}</td>
                        <td className="px-4 py-2.5 font-bold text-slate-800">{cp.customer_name}</td>
                        <td className="px-4 py-2.5 text-slate-600">{cp.mode} · {cp.notes}</td>
                        <td className="px-4 py-2.5 text-right font-black text-emerald-600">+₹{Number(cp.amount).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-2.5 text-right">
                          {canDelete && <button onClick={() => handleDelete('customer_payment', cp.id, cp.id)} className="text-rose-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* INVOICES LIST */}
      {subTab === 'invoices' && (
        <div className="space-y-4">
          <BulkActionBar
            count={selectedIds.length}
            itemLabel="invoice"
            canDelete={canDelete}
            totalCount={sales.length}
            allSelected={selectedIds.length === sales.length && sales.length > 0}
            onSelectAll={() => setSelectedIds(selectedIds.length === sales.length ? [] : sales.map((s) => s.id))}
            onClear={() => setSelectedIds([])}
            onExportSelected={handleExportCsv}
            onBulkDelete={handleBulkDelete}
          />
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
                  <th className="px-3 py-3 w-8">
                    <input
                      type="checkbox"
                      checked={sales.length > 0 && selectedIds.length === sales.length}
                      onChange={() => setSelectedIds(selectedIds.length === sales.length ? [] : sales.map((s) => s.id))}
                      className="w-3.5 h-3.5 accent-indigo-600"
                    />
                  </th>
                  <th className="px-4 py-3 text-left">Invoice #</th>
                  <th className="px-4 py-3 text-left">Date / Due</th>
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Net Amount</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sales.map((inv) => (
                  <tr key={inv.id} className={deletingId === inv.id ? 'erp-deleting' : selectedIds.includes(inv.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(inv.id)}
                        onChange={() => setSelectedIds((p) => (p.includes(inv.id) ? p.filter((x) => x !== inv.id) : [...p, inv.id]))}
                        className="w-3.5 h-3.5 accent-indigo-600"
                      />
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-indigo-700">{inv.invoice_no}</td>
                    <td className="px-4 py-3 text-slate-500">{inv.date} (Due {inv.due_date})</td>
                    <td className="px-4 py-3 font-bold text-slate-900">{inv.customer_name}</td>
                    <td className="px-4 py-3 text-right font-semibold">{inv.total_qty} pcs</td>
                    <td className="px-4 py-3 text-right font-bold">₹{inv.net_amount.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-right font-black text-rose-600">₹{inv.balance_due.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        inv.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}>{inv.status}</span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      {inv.balance_due > 0 && (
                        <button
                          onClick={() => {
                            const cust = customers.find((c) => c.id === inv.customer_id) || {
                              id: inv.customer_id,
                              name: inv.customer_name,
                              phone: '',
                              city: '',
                              credit_days: 15,
                            };
                            setPayTarget(cust as Customer);
                            setRcpInvoiceId(inv.id);
                            setRcpInvoiceNo(inv.invoice_no);
                            setRcpAmt(String(inv.balance_due));
                            setRcpNotes(`Against ${inv.invoice_no}`);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                        >
                          <IndianRupee className="w-3 h-3" /> Receive
                        </button>
                      )}
                      <button onClick={() => setPrintInv(inv)} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
                        <Printer className="w-3 h-3 inline mr-1" />Print
                      </button>
                      <button
                        onClick={() => {
                          const linkedRcpts = customerPayments
                            .filter((cp) => cp.invoice_id === inv.id)
                            .reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
                          const directPaid = Math.max(0, (Number(inv.paid_amount) || 0) - linkedRcpts);
                          setEditItem({
                            type: 'invoice',
                            data: {
                              id: inv.id,
                              invoice_no: inv.invoice_no,
                              customer_id: inv.customer_id,
                              date: inv.date,
                              due_date: inv.due_date,
                              items: (inv.items || []).map((it) => ({
                                article_id: it.article_id,
                                qty: String(it.qty),
                                rate: String(it.rate),
                              })),
                              discount: inv.discount,
                              tax: inv.tax ?? 0,
                              paid_amount: directPaid,
                              linked_rcpts: linkedRcpts,
                              payment_mode: inv.payment_mode,
                              notes: inv.notes || '',
                            },
                          });
                        }}
                        title="Edit Invoice"
                        className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {canDelete && (
                        <button onClick={() => handleDelete('invoice', inv.id, inv.invoice_no)} className="p-1.5 text-rose-600">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {salesReturns.length > 0 && (
            <div className="border-t bg-amber-50/40 p-4 space-y-2">
              <div className="text-xs font-black text-amber-900">Sales Returns / Credit Notes ({salesReturns.length})</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-amber-200/60">
                    {salesReturns.map((sr) => (
                      <tr key={sr.id}>
                        <td className="py-2 pr-3 font-mono font-bold text-amber-800">{sr.id}</td>
                        <td className="py-2 pr-3 text-slate-500">{sr.date}</td>
                        <td className="py-2 pr-3 font-bold">{sr.customer_name} {sr.invoice_no ? `(${sr.invoice_no})` : ''}</td>
                        <td className="py-2 pr-3 font-semibold text-emerald-700">+{sr.total_qty} pcs returned</td>
                        <td className="py-2 pr-3 text-right font-black text-rose-600">-₹{Number(sr.total_amount).toLocaleString('en-IN')}</td>
                        <td className="py-2 text-right">
                          {canDelete && (
                            <button onClick={() => handleDelete('sales_return', sr.id, sr.id)} className="p-1 text-rose-600">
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
        </div>
      )}

      {/* EDIT CUSTOMER / INVOICE MODAL */}
      {editItem && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className={`w-full ${editItem.type === 'invoice' ? 'max-w-lg' : 'max-w-md'} rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col`}>
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between shrink-0">
              <span className="text-sm font-bold capitalize">
                Edit {editItem.type}{editItem.data.invoice_no ? ` — ${editItem.data.invoice_no}` : ''}
              </span>
              <button type="button" onClick={() => setEditItem(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3 text-xs overflow-y-auto">
              {editItem.type === 'customer' ? (
                <>
                  <input required value={editItem.data.name || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, name: e.target.value } })} placeholder="Customer Name *" className="w-full px-3 py-2 rounded-xl border font-bold" />
                  <div className="grid grid-cols-2 gap-3">
                    <input value={editItem.data.phone || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, phone: e.target.value } })} placeholder="Phone" className="px-3 py-2 rounded-xl border" />
                    <input value={editItem.data.city || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, city: e.target.value } })} placeholder="City" className="px-3 py-2 rounded-xl border" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input value={editItem.data.gstin || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, gstin: e.target.value } })} placeholder="GSTIN" className="px-3 py-2 rounded-xl border" />
                    <input type="number" value={editItem.data.credit_days ?? 15} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, credit_days: e.target.value } })} placeholder="Credit Days" className="px-3 py-2 rounded-xl border" />
                  </div>
                </>
              ) : (() => {
                const editItems: Array<{ article_id: string; qty: string; rate: string }> = editItem.data.items || [];
                const editSub = editItems.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0);
                const editNet = Math.max(0, editSub - (Number(editItem.data.discount) || 0) + (Number(editItem.data.tax) || 0));
                const editTotalPaid = (Number(editItem.data.paid_amount) || 0) + (Number(editItem.data.linked_rcpts) || 0);
                return (
                <>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Customer *</label>
                    <select
                      value={editItem.data.customer_id || ''}
                      onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, customer_id: e.target.value } })}
                      className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-bold"
                    >
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.city ? ` (${c.city})` : ''}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Date</label>
                      <input type="date" value={editItem.data.date || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, date: e.target.value } })} className="mt-1 w-full px-3 py-2 rounded-xl border" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Due Date</label>
                      <input type="date" value={editItem.data.due_date || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, due_date: e.target.value } })} className="mt-1 w-full px-3 py-2 rounded-xl border" />
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">Products</span>
                      <button
                        type="button"
                        onClick={() => {
                          const firstArt = articles[0];
                          if (firstArt) {
                            setEditItem({
                              ...editItem,
                              data: {
                                ...editItem.data,
                                items: [...editItems, { article_id: firstArt.id, qty: '1', rate: String(firstArt.wholesale_rate || 0) }],
                              },
                            });
                          }
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:underline"
                      >
                        + Add Product Row
                      </button>
                    </div>
                    {editItems.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <select
                          required
                          value={row.article_id}
                          onChange={(e) => {
                            const art = articles.find((a) => a.id === e.target.value);
                            const next = editItems.map((r, i) => (i === idx ? { ...r, article_id: e.target.value, rate: String(art?.wholesale_rate || r.rate) } : r));
                            setEditItem({ ...editItem, data: { ...editItem.data, items: next } });
                          }}
                          className="col-span-6 px-2.5 py-2 rounded-lg border bg-white font-bold"
                        >
                          {articles.map((a) => (
                            <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          required
                          value={row.qty}
                          onChange={(e) => {
                            const next = editItems.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r));
                            setEditItem({ ...editItem, data: { ...editItem.data, items: next } });
                          }}
                          placeholder="Qty"
                          className="col-span-2 px-2 py-2 rounded-lg border bg-white font-bold text-center"
                        />
                        <input
                          type="number"
                          min={0}
                          required
                          value={row.rate}
                          onChange={(e) => {
                            const next = editItems.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r));
                            setEditItem({ ...editItem, data: { ...editItem.data, items: next } });
                          }}
                          placeholder="Rate"
                          className="col-span-3 px-2 py-2 rounded-lg border bg-white font-bold"
                        />
                        {editItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = editItems.filter((_, i) => i !== idx);
                              setEditItem({ ...editItem, data: { ...editItem.data, items: next } });
                            }}
                            className="col-span-1 text-rose-600 font-bold text-center"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Discount (₹)</label>
                      <input type="number" min={0} value={editItem.data.discount ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, discount: e.target.value } })} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Tax (₹)</label>
                      <input type="number" min={0} value={editItem.data.tax ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, tax: e.target.value } })} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Paid at Billing</label>
                      <input type="number" min={0} value={editItem.data.paid_amount ?? 0} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, paid_amount: e.target.value } })} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold text-emerald-700" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Mode</label>
                      <select
                        value={editItem.data.payment_mode || 'Credit'}
                        onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, payment_mode: e.target.value } })}
                        className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-semibold"
                      >
                        <option value="Credit">Credit</option>
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Bank Transfer">Bank</option>
                      </select>
                    </div>
                  </div>
                  <input value={editItem.data.notes || ''} onChange={(e) => setEditItem({ ...editItem, data: { ...editItem.data, notes: e.target.value } })} placeholder="Notes" className="w-full px-3 py-2 rounded-xl border" />
                  <div className="p-3 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-300">Net: <b className="text-white">₹{editNet.toLocaleString('en-IN')}</b></span>
                    <span className="text-emerald-300">Paid: <b>₹{editTotalPaid.toLocaleString('en-IN')}</b></span>
                    <span className="text-amber-300 font-bold">Due: ₹{Math.max(0, editNet - editTotalPaid).toLocaleString('en-IN')}</span>
                  </div>
                </>
                );
              })()}
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setEditItem(null)} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-bold">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD MANUAL SALES INVOICE MODAL */}
      {showManualSale && (() => {
        const msSub = msItems.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0);
        const msNet = Math.max(0, msSub - (Number(msDiscount) || 0) + (Number(msTax) || 0));
        return (
          <div className="fixed inset-0 z-[225] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
            <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
                <span className="text-sm font-bold">Add Sales Invoice Manually</span>
                <button onClick={() => setShowManualSale(false)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <form onSubmit={handleManualSaleSubmit} className="p-5 space-y-3.5 text-xs overflow-y-auto">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-bold text-slate-600">Select Customer *</label>
                    <select required value={msCustId} onChange={(e) => setMsCustId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-bold">
                      {customers.length === 0 && <option value="">No customers — click + Add Customer first</option>}
                      {customers.map((c) => <option key={c.id} value={c.id}>{c.name} {c.city ? `(${c.city})` : ''}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Invoice Date *</label>
                    <input
                      type="date"
                      required
                      value={msDate}
                      onChange={(e) => setMsDate(e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-bold"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">Products</span>
                    <button
                      type="button"
                      onClick={() => {
                        const firstArt = articles[0];
                        if (firstArt) setMsItems((p) => [...p, { article_id: firstArt.id, qty: '1', rate: String(firstArt.wholesale_rate || 0) }]);
                      }}
                      className="text-[11px] font-bold text-indigo-600 hover:underline"
                    >
                      + Add Product Row
                    </button>
                  </div>
                  {msItems.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        required
                        value={row.article_id}
                        onChange={(e) => {
                          const art = articles.find((a) => a.id === e.target.value);
                          setMsItems((p) => p.map((r, i) => (i === idx ? { ...r, article_id: e.target.value, rate: String(art?.wholesale_rate || r.rate) } : r)));
                        }}
                        className="col-span-6 px-2.5 py-2 rounded-lg border bg-white font-bold"
                      >
                        {articles.map((a) => (
                          <option key={a.id} value={a.id}>{a.code} — {a.name} (Stock: {a.ready_stock || 0})</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        required
                        value={row.qty}
                        onChange={(e) => setMsItems((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="Qty"
                        className="col-span-2 px-2 py-2 rounded-lg border bg-white font-bold text-center"
                      />
                      <input
                        type="number"
                        min={0}
                        required
                        value={row.rate}
                        onChange={(e) => setMsItems((p) => p.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r)))}
                        placeholder="Rate"
                        className="col-span-3 px-2 py-2 rounded-lg border bg-white font-bold"
                      />
                      {msItems.length > 1 && (
                        <button type="button" onClick={() => setMsItems((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-rose-600 font-bold text-center">×</button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Discount (₹)</label>
                    <input type="number" min={0} value={msDiscount} onChange={(e) => setMsDiscount(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Tax (₹)</label>
                    <input type="number" min={0} value={msTax} onChange={(e) => setMsTax(e.target.value)} placeholder="Manual" className="mt-1 w-full px-3 py-2 rounded-xl border font-bold" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Paid Now (₹)</label>
                    <input type="number" min={0} value={msPaid} onChange={(e) => setMsPaid(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold text-emerald-700" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Mode</label>
                    <select value={msPayMode} onChange={(e) => setMsPayMode(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                      <option value="Credit">Credit</option>
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Bank Transfer">Bank</option>
                    </select>
                  </div>
                </div>

                <input value={msNotes} onChange={(e) => setMsNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />

                <div className="p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                  <span className="text-slate-300">Net Invoice: <b className="text-white text-sm">₹{msNet.toLocaleString('en-IN')}</b></span>
                  <span className="text-amber-300 font-bold">Due: ₹{Math.max(0, msNet - (Number(msPaid) || 0)).toLocaleString('en-IN')}</span>
                </div>

                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowManualSale(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                  <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-emerald-600 disabled:opacity-50 text-white font-bold">
                    {saving ? 'Saving...' : 'Save Sales Invoice'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* SALES RETURN / CREDIT NOTE MODAL */}
      {showReturnModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Record Sales Return / Credit Note</span>
              <button onClick={() => setShowReturnModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreateSalesReturn} className="p-5 space-y-3 text-xs">
              <div>
                <label className="text-[11px] font-bold text-slate-600">Customer *</label>
                <select required value={retCustId} onChange={(e) => setRetCustId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Against Invoice (optional)</label>
                <select value={retInvId} onChange={(e) => setRetInvId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border bg-white">
                  <option value="">— General Credit Note —</option>
                  {sales.filter((s) => !retCustId || s.customer_id === retCustId).map((s) => (
                    <option key={s.id} value={s.id}>{s.invoice_no} ({s.date} · ₹{s.net_amount})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Returned Product *</label>
                <select
                  required
                  value={retArtId}
                  onChange={(e) => {
                    setRetArtId(e.target.value);
                    const found = articles.find((a) => a.id === e.target.value);
                    if (found) setRetRate(String(found.wholesale_rate));
                  }}
                  className="mt-1 w-full px-3 py-2 rounded-xl border bg-white font-semibold"
                >
                  {articles.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name} (₹{a.wholesale_rate})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Return Qty (pcs) *</label>
                  <input type="number" min="1" required value={retQty} onChange={(e) => setRetQty(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600">Credit Rate (₹/pc)</label>
                  <input type="number" min="0" required value={retRate} onChange={(e) => setRetRate(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
              </div>
              <input value={retNotes} onChange={(e) => setRetNotes(e.target.value)} placeholder="Return reason / notes" className="w-full px-3 py-2 rounded-xl border" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowReturnModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-amber-600 text-white font-bold">Save Return</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BARCODE CAMERA SCANNER MODAL */}
      <BarcodeScannerModal
        isOpen={showScanner}
        onClose={() => setShowScanner(false)}
        onDetected={handleBarcodeLookup}
      />

      {/* ADD CUSTOMER MODAL */}
      {showCustModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Add Customer / Wholesale Party</span>
              <button onClick={() => setShowCustModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleAddCustomer} className="p-5 space-y-3 text-xs">
              <input required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Customer / Firm Name *" className="w-full px-3 py-2 rounded-xl border" />
              <div className="grid grid-cols-2 gap-3">
                <input value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="Phone" className="px-3 py-2 rounded-xl border" />
                <input value={cCity} onChange={(e) => setCCity(e.target.value)} placeholder="City" className="px-3 py-2 rounded-xl border" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input value={cGstin} onChange={(e) => setCGstin(e.target.value)} placeholder="GSTIN (optional)" className="px-3 py-2 rounded-xl border uppercase" />
                <input type="number" min={0} value={cCreditDays} onChange={(e) => setCCreditDays(e.target.value)} placeholder="Credit Days" className="px-3 py-2 rounded-xl border" />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowCustModal(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold">Save Customer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECEIVE PAYMENT MODAL */}
      {payTarget && (
        <div className="fixed inset-0 z-[225] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <div>
                <span className="text-sm font-bold block">Receive Payment — {payTarget.name}</span>
                {rcpInvoiceNo && <span className="text-[11px] text-emerald-400 font-semibold">Against Invoice: {rcpInvoiceNo}</span>}
              </div>
              <button onClick={() => { setPayTarget(null); setRcpInvoiceId(''); setRcpInvoiceNo(''); onClearPreselectedPay?.(); }}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleReceivePayment} className="p-5 space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Amount Received (₹)</label>
                <input type="number" required min={1} value={rcpAmt} onChange={(e) => setRcpAmt(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-black text-base" />
              </div>
              <select value={rcpMode} onChange={(e) => setRcpMode(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-white font-semibold">
                <option value="Bank / UPI">Bank / UPI</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
              <input value={rcpNotes} onChange={(e) => setRcpNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => { setPayTarget(null); onClearPreselectedPay?.(); }} className="flex-1 py-2 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-bold">Record Receipt</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINT INVOICE MODAL */}
      {printInv && (
        <div className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <div className="text-base font-black text-slate-900">SALES INVOICE — {printInv.invoice_no}</div>
                <div className="text-slate-500">Date: {printInv.date} · Due: {printInv.due_date}</div>
              </div>
              <div className="flex gap-2 print:hidden">
                <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold">Print</button>
                <button onClick={() => setPrintInv(null)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
            </div>
            <div><b>Customer:</b> {printInv.customer_name}</div>
            <table className="w-full border">
              <thead>
                <tr className="bg-slate-50">
                  <th className="p-2 text-left border-b">Article</th>
                  <th className="p-2 text-right border-b">Qty</th>
                  <th className="p-2 text-right border-b">Rate</th>
                  <th className="p-2 text-right border-b">Amount</th>
                </tr>
              </thead>
              <tbody>
                {printInv.items.map((it, i) => (
                  <tr key={i} className="border-b">
                    <td className="p-2 font-bold">{it.article_code} — {it.article_name}</td>
                    <td className="p-2 text-right">{it.qty}</td>
                    <td className="p-2 text-right">₹{it.rate}</td>
                    <td className="p-2 text-right font-bold">₹{it.amount.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1 text-right">
              <div>Subtotal: <b>₹{printInv.subtotal.toLocaleString('en-IN')}</b></div>
              {printInv.discount > 0 && <div>Discount: <b>-₹{printInv.discount.toLocaleString('en-IN')}</b></div>}
              {(printInv.tax || 0) > 0 && <div>Tax (Manual): <b>+₹{(printInv.tax || 0).toLocaleString('en-IN')}</b></div>}
              <div>Net Amount: <b>₹{printInv.net_amount.toLocaleString('en-IN')}</b></div>
              <div>Paid: <b className="text-emerald-600">₹{printInv.paid_amount.toLocaleString('en-IN')}</b></div>
              <div>Balance Due: <b className="text-rose-600">₹{printInv.balance_due.toLocaleString('en-IN')}</b></div>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER PASSBOOK MODAL */}
      {passbookCust && (() => {
        const entries: Array<{ date: string; ref: string; particulars: string; debit: number; credit: number }> = [];
        for (const inv of sales) {
          if (inv.customer_id === passbookCust.id) {
            entries.push({
              date: String(inv.date || '').slice(0, 10),
              ref: inv.invoice_no || inv.id,
              particulars: `Sales Invoice (${inv.total_qty} pcs · ${inv.payment_mode})`,
              debit: Number(inv.net_amount) || 0,
              credit: 0,
            });
            const linkedRcpts = customerPayments
              .filter((cp) => cp.invoice_id === inv.id)
              .reduce((s, cp) => s + (Number(cp.amount) || 0), 0);
            const directPaid = Math.max(0, (Number(inv.paid_amount) || 0) - linkedRcpts);
            if (directPaid > 0) {
              entries.push({
                date: String(inv.date || '').slice(0, 10),
                ref: `${inv.invoice_no}-PAY`,
                particulars: `Paid at Billing (${inv.payment_mode})`,
                debit: 0,
                credit: directPaid,
              });
            }
          }
        }
        for (const cp of customerPayments) {
          if (cp.customer_id === passbookCust.id) {
            entries.push({
              date: String(cp.date || '').slice(0, 10),
              ref: cp.id,
              particulars: `Payment Received (${cp.mode})${cp.notes ? ` · ${cp.notes}` : ''}`,
              debit: 0,
              credit: Number(cp.amount) || 0,
            });
          }
        }
        for (const sr of salesReturns) {
          if (sr.customer_id === passbookCust.id) {
            entries.push({
              date: String(sr.date || '').slice(0, 10),
              ref: sr.id,
              particulars: `Sales Return / Credit Note (+${sr.total_qty} pcs${sr.invoice_no ? ` · ${sr.invoice_no}` : ''})`,
              debit: 0,
              credit: Number(sr.total_amount) || 0,
            });
          }
        }
        entries.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        let running = 0;
        const rowsWithBal = entries.map((e) => {
          running += e.debit - e.credit;
          return { ...e, balance: running };
        });
        const totalDebit = entries.reduce((s, e) => s + e.debit, 0);
        const totalCredit = entries.reduce((s, e) => s + e.credit, 0);

        return (
          <div className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between print:hidden">
                <div>
                  <div className="text-sm font-black flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-400" /> Customer Passbook — {passbookCust.name}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {passbookCust.id} {passbookCust.city ? `· ${passbookCust.city}` : ''} {passbookCust.phone ? `· ${passbookCust.phone}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      downloadCsv(
                        `customer-passbook-${passbookCust.name}-${new Date().toISOString().slice(0, 10)}.csv`,
                        ['Date', 'Ref', 'Particulars', 'Debit (Sales)', 'Credit (Paid/Return)', 'Balance Due'],
                        rowsWithBal.map((r) => [r.date, r.ref, r.particulars, r.debit, r.credit, r.balance])
                      );
                      onToast('Customer Passbook CSV exported!');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" /> CSV
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold flex items-center gap-1"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  <button onClick={() => setPassbookCust(null)} className="p-1 text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 p-4 bg-slate-50 border-b text-xs text-center">
                <div className="p-2.5 rounded-xl bg-white border">
                  <div className="text-[10px] text-slate-500 font-bold uppercase">Total Billed (Debit)</div>
                  <div className="text-base font-black text-slate-900">₹{totalDebit.toLocaleString('en-IN')}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border">
                  <div className="text-[10px] text-slate-500 font-bold uppercase">Total Received / Credit</div>
                  <div className="text-base font-black text-emerald-600">₹{totalCredit.toLocaleString('en-IN')}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border">
                  <div className="text-[10px] text-slate-500 font-bold uppercase">Net Balance Due</div>
                  <div className="text-base font-black text-rose-600">₹{Math.max(0, totalDebit - totalCredit).toLocaleString('en-IN')}</div>
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] sticky top-0">
                      <th className="px-4 py-2.5 text-left">Date</th>
                      <th className="px-4 py-2.5 text-left">Ref</th>
                      <th className="px-4 py-2.5 text-left">Particulars</th>
                      <th className="px-4 py-2.5 text-right">Debit (+)</th>
                      <th className="px-4 py-2.5 text-right">Credit (-)</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rowsWithBal.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{r.date || '—'}</td>
                        <td className="px-4 py-2.5 font-mono font-bold text-indigo-700 whitespace-nowrap">{r.ref}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{r.particulars}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-rose-600">
                          {r.debit > 0 ? `+₹${r.debit.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-emerald-700">
                          {r.credit > 0 ? `-₹${r.credit.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-black text-slate-900">
                          ₹{r.balance.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                    {rowsWithBal.length === 0 && (
                      <tr><td colSpan={6} className="p-8 text-center text-slate-400">No sales, receipts, or returns recorded for {passbookCust.name} yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
