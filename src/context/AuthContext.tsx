'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  role: 'owner' | 'manager' | 'staff';
  canEdit: boolean;
  canDelete: boolean;
  canPay: boolean;
  allowedSections?: string[];
  loginTime: string;
}

interface AuthContextType {
  isAuthenticated: boolean;
  user: AuthUser | null;
  role: 'owner' | 'manager' | 'staff' | null;
  canEdit: boolean;
  canDelete: boolean;
  canPay: boolean;
  loginWithPin: (pin: string) => Promise<{ success: boolean; error?: string }>;
  loginWithCredentials: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const STORAGE_KEY = 'garment_mfg_erp_session';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.name && parsed?.role) {
          setUser(parsed);
        }
      }
    } catch {
      // ignore
    }

    // Verify & refresh server-side signed session cookie
    fetch('/api/erp/auth', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) {
          setUser(null);
          try {
            localStorage.removeItem(STORAGE_KEY);
          } catch {}
          return;
        }
        const json = await res.json();
        if (json?.success && json.user) {
          setUser(json.user);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(json.user));
          } catch {}
        }
      })
      .catch(() => {});

    if (typeof window === 'undefined') return;
    const origFetch = window.fetch.bind(window);
    let activeMutations = 0;
    const emitSaving = () => {
      window.dispatchEvent(new CustomEvent('erp:saving', { detail: activeMutations }));
    };

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const isMutation = urlStr.startsWith('/api/erp/') && !urlStr.startsWith('/api/erp/ai') && method !== 'GET';

      let reqInit = init;
      if (urlStr.startsWith('/api/erp/')) {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.name) {
              const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
              if (!headers.has('x-erp-user')) {
                headers.set(
                  'x-erp-user',
                  encodeURIComponent(JSON.stringify({ id: parsed.id || '', name: parsed.name, role: parsed.role }))
                );
              }
              reqInit = { ...init, headers };
            }
          }
        } catch {
          // ignore
        }
      }

      if (!isMutation) {
        return origFetch(input, reqInit);
      }

      activeMutations += 1;
      emitSaving();
      const shouldAbort = !reqInit?.signal;
      const controller = shouldAbort ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 20000) : null;
      try {
        return await origFetch(input, controller ? { ...reqInit, signal: controller.signal } : reqInit);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        activeMutations = Math.max(0, activeMutations - 1);
        emitSaving();
      }
    };
    return () => {
      window.fetch = origFetch;
    };
  }, []);

  const loginWithPin = async (pin: string) => {
    try {
      const res = await fetch('/api/erp/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pin.trim() }),
      });
      const json = await res.json();
      if (json.success && json.user) {
        setUser(json.user);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(json.user));
        return { success: true };
      }
      return { success: false, error: json.error || 'Invalid PIN' };
    } catch {
      return { success: false, error: 'Connection error' };
    }
  };

  const loginWithCredentials = async (email: string, password: string) => {
    try {
      const res = await fetch('/api/erp/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = await res.json();
      if (json.success && json.user) {
        setUser(json.user);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(json.user));
        return { success: true };
      }
      return { success: false, error: json.error || 'Invalid credentials' };
    } catch {
      return { success: false, error: 'Connection error' };
    }
  };

  const logout = () => {
    setUser(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    fetch('/api/erp/auth', { method: 'DELETE' }).catch(() => {});
  };

  const role = user?.role || null;
  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: !!user,
        user,
        role,
        canEdit: role === 'owner' ? true : Boolean(user?.canEdit),
        canDelete: role === 'owner' ? true : Boolean(user?.canDelete),
        canPay: role === 'owner' ? true : Boolean(user?.canPay),
        loginWithPin,
        loginWithCredentials,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
