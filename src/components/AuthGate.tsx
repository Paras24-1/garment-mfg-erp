'use client';

import React, { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Factory, KeyRound, Mail, Eye, EyeOff, AlertTriangle, ShieldCheck, Layers, QrCode, TrendingUp } from 'lucide-react';

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isCheckingAuth, loginWithPin, loginWithCredentials } = useAuth();
  const [mode, setMode] = useState<'pin' | 'email'>('pin');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (isCheckingAuth) {
    return (
      <div
        className="min-h-screen text-white flex items-center justify-center p-4"
        style={{
          background:
            'radial-gradient(circle at 15% 20%, rgba(99,102,241,0.28) 0%, transparent 45%), radial-gradient(circle at 85% 80%, rgba(16,185,129,0.2) 0%, transparent 45%), #050814',
        }}
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg animate-pulse"
            style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}
          >
            <ShieldCheck className="w-7 h-7 text-white" />
          </div>
          <div className="text-sm font-bold text-white">Verifying secure session…</div>
          <div className="text-xs text-slate-400">Protected ERP Portal</div>
        </div>
      </div>
    );
  }

  if (isAuthenticated) return <>{children}</>;

  const submitPin = async (p: string) => {
    setBusy(true);
    setError('');
    const res = await loginWithPin(p);
    setBusy(false);
    if (!res.success) {
      setError(res.error || 'Invalid PIN');
      setPin('');
    }
  };

  const handleDigit = (d: string) => {
    if (busy || pin.length >= 8) return;
    const next = pin + d;
    setPin(next);
    setError('');
    if (next.length === 4) submitPin(next);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await loginWithCredentials(email, password);
    setBusy(false);
    if (!res.success) setError(res.error || 'Invalid email or password');
  };

  return (
    <div
      className="min-h-screen text-white flex items-center justify-center p-4 relative overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 15% 20%, rgba(99,102,241,0.28) 0%, transparent 45%), radial-gradient(circle at 85% 80%, rgba(16,185,129,0.2) 0%, transparent 45%), #050814',
      }}
    >
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 rounded-3xl border border-slate-800/80 bg-slate-900/75 backdrop-blur-xl shadow-2xl overflow-hidden">
        {/* Left Command Brand Panel */}
        <div className="hidden lg:flex flex-col justify-between p-8 border-r border-slate-800/80 bg-gradient-to-br from-slate-950/90 via-indigo-950/30 to-slate-950/90">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Enterprise Manufacturing OS
            </div>
            <h1 className="text-3xl font-black tracking-tight mt-4 leading-tight">
              Factory Operations, <span className="text-indigo-400">8-Stage WIP</span> &amp; Barcode POS
            </h1>
            <p className="text-xs text-slate-400 mt-3 leading-relaxed">
              End-to-end garment manufacturing control — from fabric &amp; trim purchases to stage-wise karigar ledgers, shortage %, barcode stickers, and direct party billing.
            </p>
          </div>

          <div className="space-y-3 pt-6">
            {[
              { icon: Layers, title: 'Fabric & Trims Inventory', sub: 'Multi-roll bills, Upcoming & Raw Material stock' },
              { icon: TrendingUp, title: '8-Stage Pipeline & Shortage %', sub: 'Cutting to Packing with per-stage worker wages' },
              { icon: QrCode, title: 'Barcode Billing & Overdue Flags', sub: 'Scan articles for instant direct sales & ledgers' },
            ].map((f, i) => {
              const Icon = f.icon;
              return (
                <div key={i} className="flex items-start gap-3 p-3 rounded-2xl bg-slate-900/70 border border-slate-800/80">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">{f.title}</div>
                    <div className="text-[11px] text-slate-400">{f.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Sign In Panel */}
        <div className="p-6 sm:p-8 flex flex-col justify-center">
          <div className="text-center mb-6 space-y-2">
            <div
              className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center shadow-lg"
              style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}
            >
              <Factory className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-xl font-black tracking-tight">Sign In to Factory ERP</h2>
            <p className="text-xs text-slate-400">Authorized Owner, Manager &amp; Floor Staff Portal</p>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 mb-5">
            <button
              type="button"
              onClick={() => { setMode('pin'); setError(''); }}
              className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                mode === 'pin' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" /> PIN Login
            </button>
            <button
              type="button"
              onClick={() => { setMode('email'); setError(''); }}
              className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                mode === 'email' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Mail className="w-3.5 h-3.5" /> Email &amp; Password
            </button>
          </div>

          {mode === 'pin' ? (
            <div>
              <div className="flex justify-center gap-3 mb-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`w-12 h-14 rounded-xl border-2 flex items-center justify-center text-2xl font-mono font-bold transition-all ${
                      pin.length > i
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-300 scale-105 shadow-lg shadow-indigo-500/20'
                        : 'border-slate-800 bg-slate-950 text-slate-600'
                    }`}
                  >
                    {pin.length > i ? '●' : ''}
                  </div>
                ))}
              </div>
              {error && (
                <div className="text-center text-xs text-rose-400 font-semibold mb-3 flex items-center justify-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> {error}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2.5 max-w-[280px] mx-auto">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleDigit(d)}
                    className="h-12 rounded-xl bg-slate-950 hover:bg-slate-800 active:scale-95 active:bg-indigo-600 border border-slate-800 text-lg font-bold transition"
                  >
                    {d}
                  </button>
                ))}
                <button type="button" onClick={() => { setPin(''); setError(''); }} className="h-12 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400 hover:text-white">
                  CLEAR
                </button>
                <button type="button" onClick={() => handleDigit('0')} className="h-12 rounded-xl bg-slate-950 hover:bg-slate-800 active:scale-95 border border-slate-800 text-lg font-bold">
                  0
                </button>
                <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="h-12 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400 hover:text-white">
                  ⌫
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div>
                <label className="text-[11px] font-bold text-slate-300 uppercase mb-1 block">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="manager@factory.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 outline-none text-sm"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-300 uppercase mb-1 block">Password</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-800 focus:border-indigo-500 outline-none text-sm"
                  />
                  <button type="button" onClick={() => setShowPass((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {error && (
                <div className="text-center text-xs text-rose-400 font-semibold flex items-center justify-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> {error}
                </div>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 rounded-xl font-black text-sm text-white shadow-lg transition disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}
              >
                {busy ? 'Signing In…' : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
