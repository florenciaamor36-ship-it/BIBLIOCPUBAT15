import React, { useState } from 'react';
import { BookOpen, Mail, Loader2, ShieldCheck } from 'lucide-react';
import { LIBRARY_OWNER_EMAIL, supabase } from '../../utils/supabaseStorage';

export const LibrarySignIn: React.FC = () => {
  const [email, setEmail] = useState(LIBRARY_OWNER_EMAIL);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestLink = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (email.trim().toLowerCase() !== LIBRARY_OWNER_EMAIL) {
      setError('Esta biblioteca es privada. Iniciá sesión con la cuenta autorizada.');
      return;
    }
    setBusy(true);
    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: LIBRARY_OWNER_EMAIL,
        options: { shouldCreateUser: true, emailRedirectTo: redirectTo },
      });
      if (authError) throw authError;
      setSent(true);
    } catch (e: any) {
      setError(e?.message || 'No se pudo enviar el enlace de acceso.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <section className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <BookOpen className="h-7 w-7" />
        </div>
        <h1 className="text-center text-2xl font-black text-white">Biblioteca CPU Batán</h1>
        <p className="mt-2 text-center text-sm text-slate-400">Acceso privado para personal autorizado</p>

        {sent ? (
          <div className="mt-7 rounded-2xl border border-emerald-500/30 bg-emerald-950/30 p-4 text-center">
            <Mail className="mx-auto h-6 w-6 text-emerald-300" />
            <p className="mt-3 font-bold text-emerald-200">Revisá tu correo</p>
            <p className="mt-1 text-sm text-slate-300">Enviamos un enlace de acceso a {LIBRARY_OWNER_EMAIL}. Abrilo desde este dispositivo para entrar.</p>
          </div>
        ) : (
          <form onSubmit={requestLink} className="mt-7 space-y-4">
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-400" htmlFor="library-email">Correo autorizado</label>
            <input id="library-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-amber-500" />
            {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-sm text-rose-200">{error}</p>}
            <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-black text-slate-950 transition hover:bg-amber-400 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              Enviarme enlace seguro
            </button>
          </form>
        )}
        <div className="mt-6 flex items-center justify-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="h-4 w-4" /> Los datos de lectores no son públicos
        </div>
      </section>
    </main>
  );
};
