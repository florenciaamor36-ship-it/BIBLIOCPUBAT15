import React, { useState } from 'react';
import { KeyRound, Loader2, X } from 'lucide-react';
import { supabase } from '../../utils/supabaseStorage';

export const PasswordSetup: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    if (password.length < 8) { setError('Usá al menos 8 caracteres.'); return; }
    if (password !== confirm) { setError('Las contraseñas no coinciden.'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setSaved(true);
    } catch (e: any) { setError(e?.message || 'No se pudo guardar la contraseña.'); }
    finally { setBusy(false); }
  };
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="password-setup-title">
    <section className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl">
      <div className="flex items-center justify-between"><h2 id="password-setup-title" className="text-xl font-black">Configurar contraseña</h2><button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-slate-400 hover:text-white"><X className="h-5 w-5" /></button></div>
      {saved ? <><p className="mt-4 text-sm text-emerald-200">Contraseña guardada. La próxima vez vas a entrar solo con ella.</p><button type="button" onClick={onClose} className="mt-5 w-full rounded-xl bg-amber-500 px-4 py-3 font-black text-slate-950">Listo</button></> : <form onSubmit={save} className="mt-4 space-y-4">
        <p className="text-sm text-slate-300">Se guarda de forma segura en la cuenta de acceso; no queda en el código ni en GitHub.</p>
        <label className="block text-xs font-bold uppercase text-slate-400" htmlFor="new-library-password">Nueva contraseña</label><input id="new-library-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-amber-500" />
        <label className="block text-xs font-bold uppercase text-slate-400" htmlFor="confirm-library-password">Repetir contraseña</label><input id="confirm-library-password" type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={e=>setConfirm(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-amber-500" />
        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-sm text-rose-200">{error}</p>}
        <button type="submit" disabled={busy||!password||!confirm} className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 font-black text-slate-950 disabled:opacity-60">{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<KeyRound className="h-4 w-4"/>}Guardar contraseña</button>
      </form>}
    </section>
  </div>;
};
