import React, { useState } from 'react';
import { Crown, Lock, LogIn, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { signIn, authError, clearError, isConfigured } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured || submitting) return;
    setSubmitting(true);
    try {
      await signIn(username, password);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="ludo-king-bg flex min-h-[100dvh] flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        {/* Royal Emblem */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="relative mb-3 flex h-20 w-20 items-center justify-center rounded-3xl border-[3px] border-amber-300 bg-[#0b2460] p-2.5 shadow-[0_10px_30px_rgba(0,0,0,0.5)]">
            <Crown className="absolute -top-4 h-7 w-7 fill-amber-400 text-amber-200 drop-shadow" />
            <div className="grid h-full w-full grid-cols-2 gap-1.5">
              <span className="rounded-md bg-[#e11d24]" />
              <span className="rounded-md bg-[#008a3b]" />
              <span className="rounded-md bg-[#29a8df]" />
              <span className="rounded-md bg-[#facc15]" />
            </div>
          </div>
          <h1 className="text-3xl font-black tracking-tight text-amber-300 drop-shadow">
            LUDO CLUB
          </h1>
          <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-sky-200">
            Private Friends &amp; Family Table
          </p>
        </div>

        {/* Royal Gold-Framed Login Panel */}
        <div className="gold-panel rounded-3xl p-6">
          {!isConfigured && (
            <div className="mb-4 rounded-xl border border-amber-300/50 bg-amber-400/15 px-3.5 py-2.5 text-xs text-amber-100">
              Supabase environment variables are not configured yet.
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-red-400/60 bg-red-600/25 px-3.5 py-2.5 text-xs font-semibold text-red-100"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="username"
                className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-amber-200"
              >
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-300" />
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(e) => {
                    if (authError) clearError();
                    setUsername(e.target.value);
                  }}
                  placeholder="Enter username"
                  className="w-full rounded-xl border-2 border-sky-400/35 bg-[#071946] py-3 pl-10 pr-4 text-sm font-semibold text-white placeholder-sky-300/40 outline-none transition focus:border-amber-300"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-amber-200"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-300" />
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    if (authError) clearError();
                    setPassword(e.target.value);
                  }}
                  placeholder="Enter password"
                  className="w-full rounded-xl border-2 border-sky-400/35 bg-[#071946] py-3 pl-10 pr-4 text-sm font-semibold text-white placeholder-sky-300/40 outline-none transition focus:border-amber-300"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!isConfigured || submitting}
              className="gold-btn mt-2 flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-black uppercase tracking-wider text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {submitting ? 'Entering...' : 'Play Now'}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-1.5 border-t border-white/10 pt-3.5 text-[11px] font-medium text-sky-200/75">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>Private 4-account club · Zero ads</span>
          </div>
        </div>
      </div>
    </div>
  );
}
