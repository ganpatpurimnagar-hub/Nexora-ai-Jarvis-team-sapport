import { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, Unlock } from 'lucide-react';
import { studioApi } from '../services/api';

interface AccessGateProps {
  onUnlocked: () => void;
}

export function AccessGate({ onUnlocked }: AccessGateProps) {
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await studioApi.unlockApp(trimmed);
      if (res.unlocked) {
        setCode('');
        onUnlocked();
      } else {
        setError('Invalid access code.');
      }
    } catch (err) {
      // Prefer the server message (rate-limit / wrong code) so the user knows why it failed.
      setError(err instanceof Error ? err.message : 'Unable to verify access code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-[#060911] px-4 py-8 text-slate-100">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-[#1E2D45] bg-[#0B111E] p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#10F5A0]/40 bg-[#10F5A0]/10 text-[#10F5A0]">
            <Lock className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-100">
              Nexora AI · Access Lock
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Enter your secret access code to open Nexora AI & JARVIS AI Ultra Pro Max.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative">
            <input
              type={showCode ? 'text' : 'password'}
              inputMode="text"
              autoComplete="current-password"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Enter access code..."
              className="min-h-[48px] w-full rounded-xl border border-[#1E2D45] bg-[#060911] px-4 pr-11 text-center font-mono text-base tracking-widest text-slate-100 placeholder:text-slate-600 focus:border-[#10F5A0] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-200"
              aria-label={showCode ? 'Hide code' : 'Show code'}
            >
              {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/35 px-3.5 py-2.5 text-center text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !code.trim()}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#10F5A0] px-4 text-sm font-semibold text-[#060911] transition-colors hover:bg-[#0AD48A] disabled:opacity-45"
          >
            <Unlock className="h-4 w-4" />
            {busy ? 'Checking...' : 'Unlock Nexora AI'}
          </button>
        </form>

        <div className="flex items-center justify-center gap-1.5 border-t border-[#1E2D45] pt-4 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10F5A0]" />
          <span>Protected session · All tools locked until verified</span>
        </div>
      </div>
    </div>
  );
}
