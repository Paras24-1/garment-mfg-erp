'use client';

import React, { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Factory, KeyRound, Mail, Eye, EyeOff, AlertTriangle, ShieldCheck } from 'lucide-react';

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loginWithPin, loginWithCredentials } = useAuth();
  const [mode, setMode] = useState<'pin' | 'email'>('pin');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900/90 p-7 shadow-2xl">
        <div className="text-center mb-6 space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Factory className="w-7 h-7" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" /> Enterprise Manufacturing ERP
          </div>
          <h1 className="text-2xl font-black tracking-tight">Factory Operations &amp; Accounts</h1>
          <p className="text-xs text-slate-400">
            Fabric · Raw Material · 8-Stage Production · Barcode Sales · Ledgers
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 mb-5">
          <button
            type="button"
            onClick={() => { setMode('pin'); setError(''); }}
            className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              mode === 'pin' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" /> PIN Login
          </button>
          <button
            type="button"
            onClick={() => { setMode('email'); setError(''); }}
            className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              mode === 'email' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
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
                  className={`w-12 h-14 rounded-xl border-2 flex items-center justify-center text-2xl font-mono font-bold transition ${
                    pin.length > i ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300' : 'border-slate-800 bg-slate-950 text-slate-600'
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
                  className="h-12 rounded-xl bg-slate-950 hover:bg-slate-800 active:bg-indigo-600 border border-slate-800 text-lg font-bold transition"
                >
                  {d}
                </button>
              ))}
              <button type="button" onClick={() => { setPin(''); setError(''); }} className="h-12 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400">
                CLEAR
              </button>
              <button type="button" onClick={() => handleDigit('0')} className="h-12 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-lg font-bold">
                0
              </button>
              <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} className="h-12 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400">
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
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-black text-sm transition disabled:opacity-60"
            >
              {busy ? 'Signing In…' : 'Sign In'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
