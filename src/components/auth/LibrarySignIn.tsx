import React, { useState } from 'react';
import { BookOpen, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { LIBRARY_OWNER_EMAIL, supabase } from '../../utils/supabaseStorage';

export const LibrarySignIn: React.FC = () => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!password) return;
    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: LIBRARY_OWNER_EMAIL, password });
      if (authError) throw authError;
    } catch {
      setError('Contraseña incorrecta. Revisala e intentá otra vez.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <section className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400"><BookOpen className="h-7 w-7" /></div>
        <h1 className="text-center text-2xl font-black text-white">Biblioteca CPU Batán</h1>
        <p className="mt-2 text-center text-sm text-slate-400">Ingresá la contraseña para continuar</p>
        <form onSubmit={signIn} className="mt-7 space-y-4">
          <label className="block text-xs font-bold uppercase tracking-wide text-slate-400" htmlFor="library-password">Contraseña</label>
          <input id="library-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-amber-500" />
          {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-sm text-rose-200">{error}</p>}
          <button type="submit" disabled={busy || !password} className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-black text-slate-950 transition hover:bg-amber-400 disabled:opacity-60">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}Entrar</button>
        </form>
        <div className="mt-6 flex items-center justify-center gap-2 text-[11px] text-slate-500"><ShieldCheck className="h-4 w-4" /> Los datos de lectores siguen protegidos</div>
      </section>
    </main>
  );
};
