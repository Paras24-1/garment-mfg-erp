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
} from 'lucide-react';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';
import { Article, Customer, SalesInvoice } from '@/types/erp';

export default function SalesBillingView({
  articles,
  customers,
  sales,
  customerPayments,
  canDelete,
  onRefresh,
  onToast,
  preselectedPayCustomer,
  onClearPreselectedPay,
  activeMode,
}: {
  articles: Article[];
  customers: Customer[];
  sales: SalesInvoice[];
  customerPayments: any[];
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  preselectedPayCustomer?: Customer | null;
  onClearPreselectedPay?: () => void;
  activeMode?: 'pos' | 'customers' | 'invoices';
}) {
  const [subTab, setSubTab] = useState<'pos' | 'customers' | 'invoices'>(activeMode || 'pos');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  // Direct Sales Order / Invoice Cart
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [cart, setCart] = useState<Array<{ article_id: string; code: string; name: string; barcode: string; qty: number; rate: number; max: number }>>([]);
  const [discount, setDiscount] = useState('0');
  const [paidNow, setPaidNow] = useState('0');
  const [payMode, setPayMode] = useState('Credit');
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

  const addArticleToCart = (art: Article) => {
    const stock = art.ready_stock || 0;
    if (stock <= 0) {
      onToast(`${art.code} has 0 Ready Stock! Complete Packing on a lot first.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.article_id === art.id);
      if (idx !== -1) {
        const nextQty = Math.min(stock, prev[idx].qty + 1);
        return prev.map((x, i) => (i === idx ? { ...x, qty: nextQty } : x));
      }
      return [
        ...prev,
        {
          article_id: art.id,
          code: art.code,
          name: art.name,
          barcode: art.barcode,
          qty: 1,
          rate: art.wholesale_rate,
          max: stock,
        },
      ];
    });
    onToast(`Added ${art.code} to Sales Order`);
  };

  const handleBarcodeLookup = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const match = articles.find(
      (a) => a.barcode.toLowerCase() === clean.toLowerCase() || a.code.toLowerCase() === clean.toLowerCase()
    );
    if (!match) {
      onToast(`No article found for barcode "${clean}"`);
      return;
    }
    addArticleToCart(match);
    setBarcodeInput('');
  };

  const subtotal = cart.reduce((s, c) => s + c.qty * c.rate, 0);
  const netAmount = Math.max(0, subtotal - (Number(discount) || 0));

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const cid = customerId || customers[0]?.id;
    if (!cid) { onToast('Add and select a Customer first'); setShowCustModal(true); return; }
    if (cart.length === 0) { onToast('Scan or select at least 1 article'); return; }

    const res = await fetch('/api/erp/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_invoice',
        customer_id: cid,
        items: cart.map((c) => ({ article_id: c.article_id, barcode: c.barcode, qty: c.qty, rate: c.rate })),
        discount: Number(discount) || 0,
        paid_amount: Number(paidNow) || 0,
        payment_mode: payMode,
        notes: invNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Created Direct Sales Invoice ${json.invoice.invoice_no}!`);
      setCart([]); setDiscount('0'); setPaidNow('0'); setInvNotes('');
      setPrintInv(json.invoice);
      await onRefresh();
    } else {
      onToast(json.error || 'Failed to create invoice');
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
        amount: Number(rcpAmt) || 0,
        mode: rcpMode,
        notes: rcpNotes,
      }),
    });
    const json = await res.json();
    if (json.success) {
      onToast(`Received ${json.receipt.id} (₹${json.receipt.amount}) from ${payTarget.name}`);
      setPayTarget(null);
      onClearPreselectedPay?.();
      setRcpAmt(''); setRcpNotes('');
      await onRefresh();
    } else {
      onToast(json.error || 'Failed');
    }
  };

  const handleDelete = async (type: 'invoice' | 'customer' | 'customer_payment', id: string, label: string) => {
    if (!canDelete) return;
    if (!window.confirm(`Move ${label} to Trash?`)) return;
    const res = await fetch(`/api/erp/sales?type=${type}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json = await res.json();
    if (json.success) {
      onToast(`Moved ${label} to Trash`);
      await onRefresh();
    }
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

        <button
          onClick={() => setShowCustModal(true)}
          className="px-4 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> Add Customer
        </button>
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
                        <tr key={item.article_id}>
                          <td className="px-4 py-2.5">
                            <div className="font-bold text-slate-900">{item.code} — {item.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">{item.barcode} · Max {item.max} pcs</div>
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

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-semibold block mb-1">Discount (₹)</label>
                <input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Paid Now (₹)</label>
                <input type="number" min={0} value={paidNow} onChange={(e) => setPaidNow(e.target.value)} className="w-full px-3 py-2 rounded-xl border font-bold text-emerald-700" />
              </div>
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

            <input value={invNotes} onChange={(e) => setInvNotes(e.target.value)} placeholder="Notes (optional)" className="w-full px-3 py-2 rounded-xl border" />

            <div className="p-3 rounded-xl bg-slate-900 text-white space-y-1">
              <div className="flex justify-between text-slate-400"><span>Subtotal</span><span>₹{subtotal.toLocaleString('en-IN')}</span></div>
              <div className="flex justify-between text-sm font-black"><span>Net Invoice</span><span>₹{netAmount.toLocaleString('en-IN')}</span></div>
              <div className="flex justify-between text-amber-300 font-bold">
                <span>Balance Due</span>
                <span>₹{Math.max(0, netAmount - (Number(paidNow) || 0)).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={cart.length === 0}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm disabled:opacity-50"
            >
              Generate Sales Invoice
            </button>
          </form>
        </div>
      )}

      {/* CUSTOMER ACCOUNTS */}
      {subTab === 'customers' && (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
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
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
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
                          onClick={() => { setPayTarget(c); setRcpAmt(String(Math.max(0, c.balance_due || 0))); }}
                          className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                        >
                          <IndianRupee className="w-3 h-3" /> Receive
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

          {customerPayments.length > 0 && (
            <div className="rounded-2xl border bg-white overflow-hidden">
              <div className="px-4 py-3 border-b bg-slate-50 text-xs font-bold text-slate-800">Customer Payment Receipts</div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  {customerPayments.map((cp) => (
                    <tr key={cp.id}>
                      <td className="px-4 py-2.5 font-mono font-bold text-indigo-700">{cp.id}</td>
                      <td className="px-4 py-2.5 text-slate-500">{cp.date}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-800">{cp.customer_name}</td>
                      <td className="px-4 py-2.5 text-slate-600">{cp.mode} · {cp.notes}</td>
                      <td className="px-4 py-2.5 text-right font-black text-emerald-600">₹{Number(cp.amount).toLocaleString('en-IN')}</td>
                      <td className="px-4 py-2.5 text-right">
                        {canDelete && <button onClick={() => handleDelete('customer_payment', cp.id, cp.id)} className="text-rose-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* INVOICES LIST */}
      {subTab === 'invoices' && (
        <div className="rounded-2xl border bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px]">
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
                  <tr key={inv.id} className="hover:bg-slate-50">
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
                      <button onClick={() => setPrintInv(inv)} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
                        <Printer className="w-3 h-3 inline mr-1" />Print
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
              <span className="text-sm font-bold">Receive Payment — {payTarget.name}</span>
              <button onClick={() => { setPayTarget(null); onClearPreselectedPay?.(); }}><X className="w-4 h-4 text-slate-400" /></button>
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
              <div>Net Amount: <b>₹{printInv.net_amount.toLocaleString('en-IN')}</b></div>
              <div>Paid: <b className="text-emerald-600">₹{printInv.paid_amount.toLocaleString('en-IN')}</b></div>
              <div>Balance Due: <b className="text-rose-600">₹{printInv.balance_due.toLocaleString('en-IN')}</b></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
