'use client';

import React, { useRef, useState } from 'react';
import { Bot, Send, Sparkles, X, ArrowRight } from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  navigateTo?: string;
  actionLabel?: string;
}

const QUICK_PROMPTS = [
  'Pending customer payments',
  'Low stock items',
  'Top selling articles',
  'WIP stage status',
  'Shortage report',
  'Worker hisaab',
];

export default function AiAssistantPanel({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: string) => void;
}) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Namaste! I am your live Factory AI Assistant. Ask me about overdue party payments, low stock items, top selling articles, WIP stages, shortages, or worker hisaab.',
    },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);

  const ask = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: clean };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/erp/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: clean }),
      });
      const json = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: json.success ? json.reply : json.error || 'Could not analyze right now.',
          navigateTo: json.navigateTo,
          actionLabel: json.actionLabel,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: 'Connection error while querying live factory data.' },
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[260] flex justify-end bg-black/50 backdrop-blur-xs print:hidden">
      <div className="w-full sm:w-[430px] h-full bg-white text-slate-900 shadow-2xl flex flex-col">
        {/* Header */}
        <div
          className="px-4 py-3.5 text-white flex items-center justify-between shrink-0"
          style={{ background: 'linear-gradient(135deg,#070b17,#1e1b4b)' }}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center shadow-lg">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-black flex items-center gap-1.5">
                Factory AI Assistant <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="text-[10px] text-emerald-400 font-semibold">Live ERP Data · Instant Answers</div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Queries */}
        <div className="px-3 py-2.5 border-b bg-slate-50 flex gap-1.5 overflow-x-auto shrink-0">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              onClick={() => ask(q)}
              className="px-2.5 py-1.5 rounded-full bg-white border border-slate-200 hover:border-indigo-400 text-[11px] font-bold text-slate-700 whitespace-nowrap shrink-0 transition"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Chat Stream */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                  m.role === 'user'
                    ? 'bg-indigo-600 text-white font-semibold rounded-br-sm'
                    : 'bg-white border border-slate-200 text-slate-800 shadow-xs rounded-bl-sm'
                }`}
              >
                {m.text}
                {m.navigateTo && m.actionLabel && (
                  <button
                    onClick={() => {
                      onNavigate(m.navigateTo!);
                      onClose();
                    }}
                    className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold text-[11px]"
                  >
                    {m.actionLabel} <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="px-3.5 py-2 rounded-2xl bg-white border border-slate-200 text-xs text-slate-500 font-semibold">
                Analyzing live factory records…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="p-3 border-t bg-white flex items-center gap-2 shrink-0"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about stock, lots, payments, workers..."
            className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
