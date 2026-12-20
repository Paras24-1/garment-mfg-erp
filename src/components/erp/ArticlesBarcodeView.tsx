'use client';

import React, { useState } from 'react';
import { Plus, Printer, Trash2, X, QrCode, ImagePlus, Edit3 } from 'lucide-react';
import BarcodeSvg from '@/components/BarcodeSvg';
import BulkActionBar from '@/components/erp/BulkActionBar';
import { downloadCsv } from '@/lib/exportCsv';
import { Article, STAGE_DEFINITIONS, StageKey } from '@/types/erp';

export default function ArticlesBarcodeView({
  articles,
  canDelete,
  onRefresh,
  onToast,
}: {
  articles: Article[];
  canDelete: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Hoodie / Sweatshirt');
  const [sizes, setSizes] = useState('M / L / XL');
  const [stdFab, setStdFab] = useState('1.35');
  const [mrp, setMrp] = useState('');
  const [wholesaleRate, setWholesaleRate] = useState('');
  const [imageData, setImageData] = useState('');
  const [selectedOps, setSelectedOps] = useState<StageKey[]>(STAGE_DEFINITIONS.map((s) => s.key));
  const [stageRates, setStageRates] = useState<Partial<Record<StageKey, string>>>({});
  const [printArticle, setPrintArticle] = useState<Article | null>(null);
  const [labelCount, setLabelCount] = useState(6);
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);

  const openAddModal = () => {
    setEditId(null);
    setCode(''); setName(''); setCategory('Hoodie / Sweatshirt'); setSizes('M / L / XL');
    setStdFab('1.35'); setMrp(''); setWholesaleRate(''); setImageData('');
    setSelectedOps(STAGE_DEFINITIONS.map((s) => s.key));
    setStageRates({});
    setShowAdd(true);
  };

  const openEditModal = (a: Article) => {
    setEditId(a.id);
    setCode(a.code);
    setName(a.name);
    setCategory(a.category || '');
    setSizes(a.sizes || '');
    setStdFab(String(a.std_fabric_per_pc ?? ''));
    setMrp(String(a.mrp ?? ''));
    setWholesaleRate(String(a.wholesale_rate ?? ''));
    setImageData(a.image || '');
    setSelectedOps(a.operations && a.operations.length > 0 ? a.operations : STAGE_DEFINITIONS.map((s) => s.key));
    const sr: Partial<Record<StageKey, string>> = {};
    STAGE_DEFINITIONS.forEach((s) => {
      if (a.stage_rates?.[s.key]) sr[s.key] = String(a.stage_rates[s.key]);
    });
    setStageRates(sr);
    setShowAdd(true);
  };

  const toggleSelect = (id: string) =>
    setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const handleImagePick = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => onToast('Could not read image file');
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => onToast('Unsupported image format — please use JPG or PNG');
      img.onload = () => {
        const maxSide = 360;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          setImageData(canvas.toDataURL('image/jpeg', 0.72));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (selectedOps.length === 0) {
      onToast('Select at least 1 operation for this product');
      return;
    }
    setSaving(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const numericRates: Partial<Record<StageKey, number>> = {};
      STAGE_DEFINITIONS.filter((s) => selectedOps.includes(s.key)).forEach((s) => {
        if (stageRates[s.key]) numericRates[s.key] = Number(stageRates[s.key]) || 0;
      });
      const res = await fetch('/api/erp/articles', {
        method: editId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          ...(editId ? { id: editId } : { code }),
          name,
          category,
          sizes,
          std_fabric_per_pc: Number(stdFab) || 0,
          mrp: Number(mrp) || 0,
          wholesale_rate: Number(wholesaleRate) || 0,
          image: imageData || (editId ? '' : undefined),
          operations: selectedOps,
          stage_rates: numericRates,
        }),
      });
      const json = await res.json();
      if (json.success) {
        onToast(editId ? `Updated Product ${json.article.code}` : `Saved Article ${json.article.code} (Barcode: ${json.article.barcode})`);
        setShowAdd(false);
        setEditId(null);
        setCode(''); setName(''); setMrp(''); setWholesaleRate(''); setImageData(''); setStageRates({});
        onRefresh().catch(() => {});
      } else {
        onToast(json.error || 'Failed to save article');
      }
    } catch (err: any) {
      onToast(err?.name === 'AbortError' ? 'Save timed out — please try again' : err?.message || 'Network error while saving');
    } finally {
      clearTimeout(timer);
      setSaving(false);
    }
  };

  const handleDelete = async (a: Article) => {
    if (!canDelete) return;
    if (!window.confirm(`Move Article ${a.code} to Trash?`)) return;
    setDeletingId(a.id);
    try {
      const res = await fetch(`/api/erp/articles?id=${encodeURIComponent(a.id)}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        onToast(`Moved ${a.code} to Trash`);
        setSelectedIds((p) => p.filter((x) => x !== a.id));
        await onRefresh();
      } else {
        onToast(json.error || 'Delete failed');
      }
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkDelete = async () => {
    for (const id of selectedIds) {
      await fetch(`/api/erp/articles?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    onToast(`Moved ${selectedIds.length} product(s) to Trash`);
    setSelectedIds([]);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-black text-slate-900">Articles, Ready Stock &amp; Printable Barcodes</div>
          <div className="text-xs text-slate-500">Every article gets a scannable Code-128 barcode for direct sales billing</div>
        </div>
        <div className="flex items-center gap-2">
          {articles.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds(selectedIds.length === articles.length ? [] : articles.map((a) => a.id))}
              className="px-3 py-2 rounded-xl border bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
            >
              {selectedIds.length === articles.length ? 'Deselect All' : 'Select All'}
            </button>
          )}
          <button
            onClick={openAddModal}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Article
          </button>
        </div>
      </div>

      <BulkActionBar
        count={selectedIds.length}
        itemLabel="product"
        canDelete={canDelete}
        totalCount={articles.length}
        allSelected={selectedIds.length === articles.length && articles.length > 0}
        onSelectAll={() => setSelectedIds(selectedIds.length === articles.length ? [] : articles.map((a) => a.id))}
        onClear={() => setSelectedIds([])}
        onExportSelected={() => {
          const picked = articles.filter((a) => selectedIds.includes(a.id));
          downloadCsv(
            `products-selected-${new Date().toISOString().slice(0, 10)}.csv`,
            ['Code', 'Name', 'Category', 'Barcode', 'Sizes', 'Wholesale Rate', 'MRP', 'Ready Stock'],
            picked.map((a) => [a.code, a.name, a.category, a.barcode, a.sizes, a.wholesale_rate, a.mrp, a.ready_stock || 0])
          );
          onToast('Exported selected products!');
        }}
        onBulkDelete={handleBulkDelete}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {articles.map((a) => (
          <div
            key={a.id}
            className={`rounded-2xl border bg-white p-4 space-y-3 transition-all ${
              deletingId === a.id ? 'erp-deleting' : selectedIds.includes(a.id) ? 'ring-2 ring-indigo-500 border-indigo-400' : ''
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(a.id)}
                  onChange={() => toggleSelect(a.id)}
                  className="mt-1 w-4 h-4 rounded accent-indigo-600 cursor-pointer"
                />
                {a.image && (
                  <img
                    src={a.image}
                    alt={a.name}
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div>
                  <div className="text-[11px] font-mono font-black text-indigo-600">{a.code} · {a.category}</div>
                  <div className="text-sm font-black text-slate-900">{a.name}</div>
                  <div className="text-[11px] text-slate-500">Sizes: {a.sizes} · Std Fab: {a.std_fabric_per_pc} mtr/pc</div>
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                (a.ready_stock || 0) > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
              }`}>
                {a.ready_stock || 0} Ready
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 border flex items-center justify-center">
              <BarcodeSvg value={a.barcode} height={38} width={1.4} />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs bg-slate-50 rounded-xl p-2">
              <div>
                <div className="text-[10px] text-slate-400">Wholesale</div>
                <div className="font-black text-slate-900">₹{a.wholesale_rate}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">MRP</div>
                <div className="font-bold text-slate-700">₹{a.mrp}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Sold</div>
                <div className="font-bold text-indigo-600">{a.sold_qty || 0} pcs</div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setPrintArticle(a)}
                className="flex-1 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print Labels
              </button>
              <button
                onClick={() => openEditModal(a)}
                title="Edit Product"
                className="p-2 rounded-xl border text-indigo-600 hover:bg-indigo-50"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              {canDelete && (
                <button onClick={() => handleDelete(a)} className="p-2 rounded-xl border text-rose-600 hover:bg-rose-50">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
        {articles.length === 0 && (
          <div className="col-span-full rounded-2xl border bg-white p-10 text-center text-xs text-slate-400">
            No articles created yet. Click <b>+ Add Article</b> to create your first garment article with auto-generated barcode.
          </div>
        )}
      </div>

      {/* ADD ARTICLE MODAL */}
      {showAdd && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between">
              <span className="text-sm font-bold flex items-center gap-2"><QrCode className="w-4 h-4 text-emerald-400" /> {editId ? `Edit Product — ${code}` : 'New Article & Auto Barcode'}</span>
              <button onClick={() => setShowAdd(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Article Code *</label>
                  <input required disabled={Boolean(editId)} value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. HD-270" className="w-full px-3 py-2 rounded-xl border uppercase font-bold disabled:bg-slate-100" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Article Name *</label>
                  <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Heavy Fleece Hoodie" className="w-full px-3 py-2 rounded-xl border" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className="px-3 py-2 rounded-xl border" />
                <input value={sizes} onChange={(e) => setSizes(e.target.value)} placeholder="Sizes (M/L/XL)" className="px-3 py-2 rounded-xl border" />
                <input type="number" step="any" value={stdFab} onChange={(e) => setStdFab(e.target.value)} placeholder="Std Fab/pc" className="px-3 py-2 rounded-xl border" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Wholesale Rate (₹/pc) *</label>
                  <input type="number" required value={wholesaleRate} onChange={(e) => setWholesaleRate(e.target.value)} placeholder="e.g. 420" className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">MRP (₹/pc)</label>
                  <input type="number" value={mrp} onChange={(e) => setMrp(e.target.value)} placeholder="e.g. 999" className="w-full px-3 py-2 rounded-xl border font-bold" />
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {imageData ? (
                    <img src={imageData} alt="Preview" className="w-12 h-12 rounded-xl object-cover border shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center text-slate-400 shrink-0">
                      <ImagePlus className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800">Product Image (Optional)</div>
                    <div className="text-[10px] text-slate-500 truncate">Upload photo or take camera snap</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {imageData && (
                    <button type="button" onClick={() => setImageData('')} className="px-2.5 py-1.5 rounded-lg border text-rose-600 font-bold">
                      Remove
                    </button>
                  )}
                  <label className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 font-bold text-slate-700 cursor-pointer">
                    {imageData ? 'Change' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImagePick(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-950 text-[11px] uppercase">Select Operations / Stages ({selectedOps.length}/{STAGE_DEFINITIONS.length}) *</span>
                  <button
                    type="button"
                    onClick={() => setSelectedOps(STAGE_DEFINITIONS.map((s) => s.key))}
                    className="text-[10px] font-bold text-indigo-700 hover:underline"
                  >
                    Select All
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STAGE_DEFINITIONS.map((st) => {
                    const checked = selectedOps.includes(st.key);
                    return (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() =>
                          setSelectedOps((prev) =>
                            prev.includes(st.key) ? prev.filter((k) => k !== st.key) : STAGE_DEFINITIONS.map((d) => d.key).filter((k) => k === st.key || prev.includes(k))
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                          checked
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {checked ? '✓ ' : ''}{st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border space-y-2">
                <div className="font-bold text-slate-700 text-[11px] uppercase">Default Stage Rates (₹/pc · Optional)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STAGE_DEFINITIONS.filter((st) => selectedOps.includes(st.key)).map((st) => (
                    <div key={st.key}>
                      <label className="text-[10px] text-slate-500 block">{st.label}</label>
                      <input
                        type="number"
                        step="any"
                        value={stageRates[st.key] || ''}
                        onChange={(e) => setStageRates((p) => ({ ...p, [st.key]: e.target.value }))}
                        placeholder="₹0"
                        className="w-full px-2 py-1 rounded-lg border bg-white"
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowAdd(false)} className="flex-1 py-2.5 rounded-xl border font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold">
                  {saving ? 'Saving...' : 'Save Article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINT BARCODE LABELS MODAL */}
      {printArticle && (
        <div className="fixed inset-0 z-[240] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-950 text-white flex items-center justify-between print:hidden">
              <div className="text-sm font-bold">Print Barcode Labels — {printArticle.code}</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={labelCount}
                  onChange={(e) => setLabelCount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-16 px-2 py-1 rounded-lg bg-slate-800 text-white text-xs font-bold text-center"
                />
                <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-xs font-bold flex items-center gap-1">
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button onClick={() => setPrintArticle(null)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
            </div>
            <div className="p-5 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Array.from({ length: labelCount }).map((_, idx) => (
                <div key={idx} className="border border-slate-300 rounded-xl p-2.5 text-center bg-white space-y-1">
                  <div className="text-[11px] font-black text-slate-900 truncate">{printArticle.name}</div>
                  <div className="text-[10px] font-mono font-bold text-slate-600">{printArticle.code} · {printArticle.sizes}</div>
                  <div className="flex justify-center">
                    <BarcodeSvg value={printArticle.barcode} height={36} width={1.3} />
                  </div>
                  <div className="text-[11px] font-black text-slate-900">MRP ₹{printArticle.mrp || printArticle.wholesale_rate}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
