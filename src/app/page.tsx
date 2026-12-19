'use client';

import React, { useEffect, useState } from 'react';
import AuthGate from '@/components/AuthGate';
import { useAuth } from '@/context/AuthContext';
import DashboardOverview from '@/components/erp/DashboardOverview';
import PurchasesView from '@/components/erp/PurchasesView';
import ProductionLotsView from '@/components/erp/ProductionLotsView';
import ArticlesBarcodeView from '@/components/erp/ArticlesBarcodeView';
import WorkersAccountsView from '@/components/erp/WorkersAccountsView';
import SalesBillingView from '@/components/erp/SalesBillingView';
import UsersAuditBackupView from '@/components/erp/UsersAuditBackupView';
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
} from 'lucide-react';
import { Customer } from '@/types/erp';

const NAV = [
  { id: 'overview', label: 'Dashboard', icon: Gauge },
  { id: 'purchases', label: 'Fabric & Raw Materials', icon: Layers },
  { id: 'lots', label: 'Production Lots (8 Stages)', icon: Scissors },
  { id: 'articles', label: 'Articles & Barcodes', icon: QrCode },
  { id: 'workers', label: 'Worker Accounts', icon: Users },
  { id: 'sales', label: 'Barcode Sales & Parties', icon: ShoppingCart },
  { id: 'users', label: 'Users, Audit & Backup', icon: ShieldCheck, ownerOnly: true },
];

function ErpShell() {
  const { user, role, canDelete, canPay, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [payCust, setPayCust] = useState<Customer | null>(null);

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
  });

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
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

  const visibleNav = NAV.filter((item) => {
    if (item.ownerOnly) return role === 'owner';
    if (role !== 'owner' && Array.isArray(user?.allowedSections) && user.allowedSections.length > 0) {
      return user.allowedSections.includes(item.id);
    }
    return true;
  });

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-slate-950 text-white flex flex-col transition-transform md:translate-x-0 print:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center">
              <Factory className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-black leading-none">Factory ERP</div>
              <div className="text-[10px] text-indigo-300 mt-0.5">Manufacturing &amp; Accounts</div>
            </div>
          </div>
          <button onClick={() => setMobileOpen(false)} className="md:hidden text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${
                  active ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <div className="px-3 py-2 rounded-xl bg-slate-900 text-xs">
            <div className="font-bold text-white">{user?.name}</div>
            <div className="text-[10px] text-emerald-400 uppercase font-bold">{role}</div>
          </div>
          <button
            onClick={logout}
            className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 md:ml-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white border-b px-4 sm:px-6 py-3 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} className="md:hidden p-1.5 rounded-lg border">
              <Menu className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-sm sm:text-base font-black text-slate-900">
                {NAV.find((n) => n.id === activeTab)?.label || 'Dashboard'}
              </h1>
              <p className="text-[11px] text-slate-500">
                Live inventory, 8-stage WIP tracking, barcode billing &amp; accounts
              </p>
            </div>
          </div>
          <button
            onClick={fetchData}
            className="px-3 py-1.5 rounded-xl border text-xs font-semibold text-slate-600 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </header>

        <main className="p-4 sm:p-6 flex-1">
          {loading ? (
            <div className="py-20 text-center text-xs font-semibold text-slate-400">Loading Factory ERP…</div>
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
                    setActiveTab('sales');
                  }}
                />
              )}
              {activeTab === 'purchases' && (
                <PurchasesView
                  vendors={data.vendors}
                  fabrics={data.fabrics}
                  materials={data.materials}
                  vendorPayments={data.vendorPayments}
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
                  onToast={showToast}
                />
              )}
              {activeTab === 'articles' && (
                <ArticlesBarcodeView
                  articles={data.articles}
                  canDelete={canDelete}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
              {activeTab === 'workers' && (
                <WorkersAccountsView
                  workers={data.workers}
                  workerPayments={data.workerPayments}
                  canDelete={canDelete}
                  canPay={canPay}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
              {activeTab === 'sales' && (
                <SalesBillingView
                  articles={data.articles}
                  customers={data.customers}
                  sales={data.sales}
                  customerPayments={data.customerPayments}
                  canDelete={canDelete}
                  onRefresh={fetchData}
                  onToast={showToast}
                  preselectedPayCustomer={payCust}
                  onClearPreselectedPay={() => setPayCust(null)}
                />
              )}
              {activeTab === 'users' && role === 'owner' && (
                <UsersAuditBackupView
                  users={data.users}
                  onRefresh={fetchData}
                  onToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {toast && (
        <div className="fixed bottom-5 right-5 z-[300] px-4 py-2.5 rounded-xl bg-slate-950 text-white text-xs font-bold shadow-xl">
          {toast}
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
