import { createClient } from '@supabase/supabase-js';
import { Book, Member, Loan, LibrarySettings } from '../types/library';

export const LIBRARY_OWNER_EMAIL = 'florenciaamor36@gmail.com';
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || 'https://lxftxuggqxjlfsyrecyy.supabase.co').replace(/\/$/, '');
export const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: 'implicit',
  },
});

export interface LibraryData {
  books: Book[];
  members: Member[];
  loans: Loan[];
  settings: LibrarySettings;
}

export interface RemoteLibrarySnapshot {
  data: LibraryData;
  updatedAt: string;
}

function isLibraryData(value: any): value is LibraryData {
  return !!value && Array.isArray(value.books) && Array.isArray(value.members) &&
    Array.isArray(value.loans) && !!value.settings && typeof value.settings === 'object';
}

function unwrapSnapshot(value: any): RemoteLibrarySnapshot {
  const payload = value?.data || value?.record || value?.payload?.record || value;
  if (!isLibraryData(payload)) throw new Error('Supabase no devolvió un registro válido de biblioteca.');
  const updatedAt = String(value?.updatedAt || value?.updated_at || '');
  if (!updatedAt) throw new Error('Supabase no devolvió la fecha de actualización.');
  return { data: payload, updatedAt };
}

export async function loadCloudLibraryData(): Promise<RemoteLibrarySnapshot> {
  const { data, error } = await supabase.rpc('get_library_snapshot');
  if (error) throw new Error(error.message || 'No se pudo cargar la biblioteca.');
  return unwrapSnapshot(data);
}

export async function saveCloudLibraryData(data: LibraryData, expectedUpdatedAt: string): Promise<string> {
  const snapshot = {
    version: '3.0',
    app: 'Biblioteca y Control de Pabellones',
    exportDate: new Date().toISOString(),
    books: data.books,
    members: data.members,
    loans: data.loans,
    settings: data.settings,
  };
  const { data: updatedAt, error } = await supabase.rpc('save_library_snapshot', {
    p_snapshot: snapshot,
    p_expected_updated_at: expectedUpdatedAt,
  });
  if (error) throw new Error(error.message || 'No se pudo guardar la biblioteca.');
  if (typeof updatedAt !== 'string' || !updatedAt) throw new Error('Supabase no confirmó el guardado.');
  return updatedAt;
}
