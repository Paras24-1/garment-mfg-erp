'use client';

import React, { useEffect, useState } from 'react';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/context/AuthContext';
import DashboardOverview from '@/components/erp/DashboardOverview';
import PurchasesView from '@/components/erp/PurchasesView';
import ProductionLotsView from '@/components/erp/ProductionLotsView';
import WorkersAccountsView from '@/components/erp/WorkersAccountsView';
import SalesBillingView from '@/components/erp/SalesBillingView';
import UsersAuditBackupView from '@/components/erp/UsersAuditBackupView';
import StageBoardView from '@/components/erp/StageBoardView';
import WarehouseView from '@/components/erp/WarehouseView';
import DayBookView from '@/components/erp/DayBookView';
import AnalyticsView from '@/components/erp/AnalyticsView';
import AiAssistantPanel from '@/components/erp/AiAssistantPanel';
import {
  Factory,
  Gauge,
  Layers,
  Scissors,
  QrCode,
  Users,
  ShoppingCart,
  ShieldCheck,
  LogOut,
  RefreshCw,
  Menu,
  X,
  Sun,
  Moon,
  Sparkles,
  Plus,
  ScanLine,
  FileText,
  UserCheck,
  Bot,
  Kanban,
  Warehouse,
  BookOpen,
  BarChart3,
  AlertTriangle,
  Loader2,
  Trash2,
  Activity,
} from 'lucide-react';
import { Customer } from '@/types/erp';

const NAV = [
  { id: 'overview', label: 'Command Center', icon: Gauge, group: 'Manufacturing' },
  { id: 'purchases', label: 'Fabric & Raw Materials', icon: Layers, group: 'Manufacturing' },
  { id: 'lots', label: 'Production Lots', icon: Scissors, group: 'Manufacturing' },
  { id: 'stageboard', label: 'Stage Board', icon: Kanban, group: 'Manufacturing' },
  { id: 'warehouse', label: 'Warehouse Stock (Art #)', icon: Warehouse, group: 'Manufacturing' },
  { id: 'workers', label: 'Stage Worker Accounts', icon: Users, group: 'Manufacturing' },
  { id: 'sales', label: 'Barcode POS', icon: ScanLine, group: 'Sales & Accounts' },
  { id: 'invoices', label: 'Sales Invoices', icon: FileText, group: 'Sales & Accounts' },
  { id: 'customers', label: 'Customer Accounts', icon: UserCheck, group: 'Sales & Accounts' },
  { id: 'daybook', label: 'Day Book', icon: BookOpen, group: 'Sales & Accounts' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, group: 'Sales & Accounts' },
  { id: 'users', label: 'Users & Backup', icon: ShieldCheck, group: 'Control & Security', ownerOnly: true },
  { id: 'audit', label: 'Activity Log', icon: Activity, group: 'Control & Security', ownerOnly: true },
  { id: 'trash', label: 'Trash Can', icon: Trash2, group: 'Control & Security', ownerOnly: true },
];

function ErpShell() {
  const { user, role, canDelete, canPay, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<'executive' | 'obsidian' | 'emerald'>('executive');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; kind: 'error' | 'success' } | null>(null);
  const [payCust, setPayCust] = useState<Customer | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [data, setData] = useState<any>({
    vendors: [],
    fabrics: [],
    materials: [],
    articles: [],
    workers: [],
    lots: [],
    vendorPayments: [],
    workerPayments: [],
    customers: [],
    sales: [],
    customerPayments: [],
    users: [],
    warehouseEntries: [],
    fabricGr: [],
    salesReturns: [],
  });

  const showToast = (msg: string, explicitKind?: 'error' | 'success') => {
    const lower = msg.toLowerCase();
    const isErr =
      explicitKind === 'error' ||
      (!explicitKind &&
        /(fail|error|could not|invalid|required|first|permission|must be|not found|already|0 ready stock|no article|select |cannot|nothing to undo|denied)/.test(
          lower
        ));
    setToast({ msg, kind: isErr ? 'error' : 'success' });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), isErr ? 5500 : 4500);
  };

  const handleUndoDelete = async () => {
    const res = await fetch('/api/erp/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'undo_last' }),
    });
    const json = await res.json();
    if (json.success) {
      showToast(`Restored ${json.label}`, 'success');
      await fetchData();
    } else {
      showToast(json.error || 'Nothing to undo', 'error');
    }
  };

  const fetchData = async () => {
    try {
      const res = await fetch('/api/erp/bootstrap', { cache: 'no-store' });
      const json = await res.json();
      if (json.success) setData(json);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    const clearBusyButtons = () => {
      document.querySelectorAll<HTMLButtonElement>('button[data-erp-busy="1"]').forEach((btn) => {
        delete btn.dataset.erpBusy;
        btn.disabled = false;
      });
    };
    const onSaving = (e: Event) => {
      const count = Number((e as CustomEvent).detail || 0);
      document.body.dataset.erpSaving = count > 0 ? '1' : '0';
      setIsSaving(count > 0);
      if (count === 0) clearBusyButtons();
    };
    window.addEventListener('erp:saving', onSaving);
    return () => window.removeEventListener('erp:saving', onSaving);
  }, []);

  const visibleNav = NAV.filter((item) => {
    if (item.ownerOnly) return role === 'owner';
    if (role !== 'owner' && Array.isArray(user?.allowedSections) && user.allowedSections.length > 0) {
      if (user.allowedSections.includes(item.id)) return true;
      if ((item.id === 'invoices' || item.id === 'customers') && user.allowedSections.includes('sales')) return true;
      return false;
    }
    return true;
  });

  const activeLotsCount = (data.lots || []).filter((l: any) => l.status !== 'completed').length;
  const overduePartiesCount = (data.customers || []).filter((c: any) => (c.balance_due || 0) > 0).length;

  const isDark = theme === 'obsidian';
  const accentGrad =
    theme === 'emerald'
      ? 'linear-gradient(135deg,#059669,#10b981)'
      : 'linear-gradient(135deg,#6366f1,#8b5cf6)';

  return (
    <div
      onSubmitCapture={(e) => {
        const native = e.nativeEvent as SubmitEvent;
        const btn = native?.submitter;
        if (btn instanceof HTMLButtonElement && !btn.disabled) {
          btn.dataset.erpBusy = '1';
          btn.disabled = true;
          setTimeout(() => {
            if (document.body.dataset.erpSaving !== '1' && btn.dataset.erpBusy === '1') {
              delete btn.dataset.erpBusy;
              btn.disabled = false;
            }
          }, 400);
        }
      }}
      className={`min-h-screen flex ${isDark ? 'dark-theme bg-slate-950 text-slate-100' : 'bg-[#f4f6fb] text-slate-900'}`}
    >
      {isSaving && (
        <>
          <div className="fixed top-0 inset-x-0 z-[500] h-1 bg-indigo-500/20 overflow-hidden pointer-events-none">
            <div className="h-full w-1/3 bg-gradient-to-r from-indigo-500 via-emerald-400 to-indigo-500 erp-progress-bar" />
          </div>
          <div className="fixed top-3 right-4 z-[450] px-3 py-1.5 rounded-full bg-slate-900/95 border border-indigo-400/40 text-white text-[11px] font-bold shadow-xl flex items-center gap-1.5 pointer-events-none">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" /> Saving…
          </div>
        </>
      )}
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col transition-all duration-200 md:translate-x-0 print:hidden ${
          sidebarCollapsed ? 'md:w-20' : 'md:w-64'
        } w-64 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ background: '#070b17', borderRight: '1px solid #161f35' }}
      >
        <div className="px-4 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-lg" style={{ background: accentGrad }}>
              <Factory className="w-5 h-5 text-white" />
            </div>
            {!sidebarCollapsed && (
              <div>
                <div className="text-sm font-black text-white leading-none tracking-tight">Vasan Knitwear</div>
                <div className="text-[10px] text-emerald-400 font-semibold mt-1 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Live Cloud Sync
                </div>
              </div>
            )}
          </div>
          <button onClick={() => setSidebarCollapsed((c) => !c)} className="hidden md:block p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white">
            <Menu className="w-4 h-4" />
          </button>
          <button onClick={() => setMobileOpen(false)} className="md:hidden text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item, idx) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const showGroupHeader = idx === 0 || visibleNav[idx - 1].group !== item.group;
            const badge =
              item.id === 'lots' && activeLotsCount > 0
                ? activeLotsCount
                : item.id === 'customers' && overduePartiesCount > 0
                  ? overduePartiesCount
                  : null;
            return (
              <React.Fragment key={item.id}>
                {showGroupHeader && (
                  <div className={idx > 0 ? 'pt-3 mt-2 border-t border-slate-800/90' : ''}>
                    {!sidebarCollapsed && (
                      <div className="px-3 pb-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
                        {item.group}
                      </div>
                    )}
                  </div>
                )}
                <button
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileOpen(false);
                  }}
                  title={item.label}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                    active
                      ? 'text-white shadow-lg'
                      : 'text-slate-400 hover:bg-slate-900/90 hover:text-slate-100'
                  }`}
                  style={active ? { background: accentGrad } : undefined}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate flex-1 text-left">{item.label}</span>}
                  {!sidebarCollapsed && badge !== null && (
                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                      active ? 'bg-white/20 text-white' : item.id === 'customers' ? 'bg-rose-500/20 text-rose-300' : 'bg-indigo-500/20 text-indigo-300'
                    }`}>
                      {badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/80 space-y-2">
          {!sidebarCollapsed && (
            <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-xs flex items-center justify-between">
              <div>
                <div className="font-bold text-white">{user?.name}</div>
                <div className="text-[10px] text-indigo-300 uppercase font-bold">{role}</div>
              </div>
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            </div>
          )}
          <button
            onClick={logout}
            className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/25 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> {!sidebarCollapsed && 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className={`flex-1 flex flex-col min-w-0 transition-all duration-200 pb-20 md:pb-0 overflow-x-hidden ${sidebarCollapsed ? 'md:ml-20' : 'md:ml-64'}`}>
        <header
          className={`sticky top-0 z-30 border-b px-3 sm:px-6 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 backdrop-blur-md print:hidden ${
            isDark ? 'bg-slate-950/90 border-slate-800' : 'bg-white/90 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button onClick={() => setMobileOpen(true)} className="md:hidden p-1.5 rounded-lg border border-slate-300 shrink-0">
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-black tracking-tight truncate">
                {NAV.find((n) => n.id === activeTab)?.label || 'Command Center'}
              </h1>
              <p className={`text-[10px] sm:text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                10-Stage Production · Lot-Size Barcodes · Art # Stock &amp; Billing
              </p>
            </div>
          </div>

          {/* Handy Quick-Jump Command Buttons & Theme Switcher */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap shrink-0">
            <button
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm active:scale-95 transition"
            >
              <Bot className="w-3.5 h-3.5 text-amber-400" /> <span className="hidden xs:inline">AI</span><span className="hidden sm:inline"> Assist</span>
            </button>
            <button
              onClick={() => setActiveTab('lots')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white shadow-sm active:scale-95 transition"
              style={{ background: accentGrad }}
            >
              <Plus className="w-3.5 h-3.5" /> Issue Lot
            </button>
            <button
              onClick={() => setActiveTab('sales')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm active:scale-95 transition"
            >
              <ScanLine className="w-3.5 h-3.5" /> Barcode POS
            </button>

            <div className={`flex items-center p-0.5 rounded-xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
              {([
                ['executive', 'Light', Sun],
                ['emerald', 'Emerald', Sparkles],
                ['obsidian', 'Dark', Moon],
              ] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => setTheme(id)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition ${
                    theme === id
                      ? isDark
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden lg:inline">{label}</span>
                </button>
              ))}
            </div>

            <button
              onClick={fetchData}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 transition ${
                isDark ? 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-6 flex-1 max-w-[1600px] w-full mx-auto">
          {loading ? (
            <div className="py-24 text-center text-xs font-semibold text-slate-400">Loading Factory Operations ERP…</div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <DashboardOverview
                  lots={data.lots}
                  fabrics={data.fabrics}
                  materials={data.materials}
                  articles={data.articles}
                  workers={data.workers}
                  vendors={data.vendors}
                  customers={data.customers}
                  sales={data.sales}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onQuickReceivePayment={(cust) => {
                    setPayCust(cust);
                    setActiveTab('customers');
                  }}
                />
              )}
              {activeTab === 'purchases' && (
                <PurchasesView
                  vendors={data.vendors}
                  fabrics={data.fabrics}
                  materials={data.materials}
                  vendorPayments={data.vendorPayments}
                  fabricGr={data.fabricGr || []}
                  canDelete={canDelete}
                  canPay={canPay}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
              {activeTab === 'lots' && (
                <ProductionLotsView
                  lots={data.lots}
                  articles={data.articles}
                  fabrics={data.fabrics}
                  materials={data.materials}
                  workers={data.workers}
                  canDelete={canDelete}
                  onRefresh={fetchData}
                  onLotUpdated={(updatedLot) => {
                    setData((prev: any) => ({
                      ...prev,
                      lots: (prev.lots || []).map((l: any) =>
                        String(l.id) === String(updatedLot.id) ? updatedLot : l
                      ),
                    }));
                  }}
                  onToast={showToast}
                />
              )}
              {activeTab === 'stageboard' && (
                <StageBoardView
                  lots={data.lots}
                  onOpenLots={() => setActiveTab('lots')}
                />
              )}
              {activeTab === 'warehouse' && (
                <WarehouseView
                  articles={data.articles}
                  warehouseEntries={data.warehouseEntries || []}
                  lots={data.lots || []}
                  sales={data.sales || []}
                  canDelete={canDelete}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
              {activeTab === 'daybook' && (
                <DayBookView
                  fabrics={data.fabrics}
                  materials={data.materials}
                  vendorPayments={data.vendorPayments}
                  workerPayments={data.workerPayments}
                  sales={data.sales}
                  customerPayments={data.customerPayments}
                  fabricGr={data.fabricGr || []}
                  salesReturns={data.salesReturns || []}
                />
              )}
              {activeTab === 'analytics' && (
                <AnalyticsView
                  lots={data.lots}
                  fabrics={data.fabrics}
                  articles={data.articles}
                  workers={data.workers}
                  sales={data.sales}
                  customerPayments={data.customerPayments}
                  vendorPayments={data.vendorPayments}
                  workerPayments={data.workerPayments}
                />
              )}
              {activeTab === 'articles' && (
                <WarehouseView
                  articles={data.stockCatalog || data.articles}
                  warehouseEntries={data.warehouseEntries || []}
                  lots={data.lots || []}
                  sales={data.sales || []}
                  canDelete={canDelete}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
              {activeTab === 'workers' && (
                <WorkersAccountsView
                  workers={data.workers}
                  workerPayments={data.workerPayments}
                  lots={data.lots}
                  canDelete={canDelete}
                  canPay={canPay}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
              {(activeTab === 'sales' || activeTab === 'invoices' || activeTab === 'customers') && (
                <SalesBillingView
                  articles={data.stockCatalog || data.articles}
                  lots={data.lots || []}
                  legacyArticles={data.legacyArticles || []}
                  customers={data.customers}
                  sales={data.sales}
                  customerPayments={data.customerPayments}
                  salesReturns={data.salesReturns || []}
                  canDelete={canDelete}
                  onRefresh={fetchData}
                  onToast={showToast}
                  preselectedPayCustomer={payCust}
                  onClearPreselectedPay={() => setPayCust(null)}
                  activeMode={activeTab === 'invoices' ? 'invoices' : activeTab === 'customers' ? 'customers' : 'pos'}
                />
              )}
              {(activeTab === 'users' || activeTab === 'audit' || activeTab === 'trash') && role === 'owner' && (
                <UsersAuditBackupView
                  users={data.users}
                  initialSubTab={activeTab === 'audit' ? 'audit' : activeTab === 'trash' ? 'trash' : 'users'}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Quick Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950 border-t border-slate-800 flex items-center justify-around py-1.5 px-1 print:hidden">
        {visibleNav.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center px-2 py-1 rounded-lg text-[10px] font-bold ${
                active ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span className="truncate max-w-[58px]">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
        <button
          onClick={() => setAiOpen(true)}
          className="flex flex-col items-center px-2 py-1 rounded-lg text-[10px] font-bold text-amber-400"
        >
          <Bot className="w-4 h-4 mb-0.5" />
          <span>AI</span>
        </button>
      </nav>

      {/* Desktop Floating AI Assistant Button */}
      <button
        onClick={() => setAiOpen(true)}
        title="Open Factory AI Assistant"
        className="hidden md:flex fixed bottom-6 right-6 z-40 items-center gap-2 px-4 py-3 rounded-2xl text-white text-xs font-black shadow-2xl hover:scale-105 active:scale-95 transition print:hidden"
        style={{ background: accentGrad }}
      >
        <Bot className="w-4 h-4" /> AI Assistant
      </button>

      <AiAssistantPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        onNavigate={(tab) => setActiveTab(tab)}
      />

      {toast && toast.kind === 'error' && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[400] max-w-md w-[92%] px-4 py-3 rounded-2xl bg-rose-600 border border-rose-400 text-white text-xs font-bold shadow-2xl flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
          <span className="flex-1">{toast.msg}</span>
          <button onClick={() => setToast(null)} className="p-0.5 rounded hover:bg-white/20">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {toast && toast.kind === 'success' && (
        <div className="fixed bottom-20 md:bottom-5 right-4 md:right-5 z-[300] px-4 py-2.5 rounded-xl bg-slate-950 border border-indigo-500/40 text-white text-xs font-bold shadow-2xl flex items-center gap-3">
          <span>{toast.msg}</span>
          {canDelete && toast.msg.toLowerCase().includes('trash') && (
            <button
              onClick={handleUndoDelete}
              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px]"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function HomePage() {
  return (
    <AuthGate>
      <ErpShell />
    </AuthGate>
  );
}
