import { Book, Member, Loan, LibrarySettings } from '../types/library';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || 'https://ayoxwnqzrfojknhlocdg.supabase.co').replace(/\/$/, '');
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
const LIBRARY_ROW_ID = 2;
const TABLE_URL = `${SUPABASE_URL}/rest/v1/app_data`;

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

function headers(): Record<string, string> {
  if (!SUPABASE_KEY) throw new Error('Falta configurar la clave pública de Supabase.');
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
  };
}

function isLibraryData(value: any): value is LibraryData {
  return !!value && Array.isArray(value.books) && Array.isArray(value.members) &&
    Array.isArray(value.loans) && !!value.settings && typeof value.settings === 'object';
}

function unwrapPayload(payload: any): LibraryData | null {
  const candidate = payload?.record || payload?.payload?.record || payload;
  return isLibraryData(candidate) ? candidate : null;
}

async function fetchSnapshot(): Promise<RemoteLibrarySnapshot> {
  const response = await fetch(`${TABLE_URL}?id=eq.${LIBRARY_ROW_ID}&select=payload,updated_at`, {
    headers: headers(),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Supabase respondió ${response.status}.`);
  const rows = await response.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  const data = unwrapPayload(row?.payload);
  if (!row || !data) throw new Error('No se encontró un registro válido de la biblioteca en Supabase.');
  return { data, updatedAt: String(row.updated_at || '') };
}

export async function loadCloudLibraryData(): Promise<RemoteLibrarySnapshot> {
  return fetchSnapshot();
}

export async function saveCloudLibraryData(data: LibraryData): Promise<string> {
  const updatedAt = new Date().toISOString();
  const payload = {
    version: '3.0',
    app: 'Biblioteca y Control de Pabellones',
    exportDate: updatedAt,
    ...data,
  };
  const response = await fetch(`${TABLE_URL}?id=eq.${LIBRARY_ROW_ID}&select=id,updated_at`, {
    method: 'PATCH',
    headers: { ...headers(), Prefer: 'return=representation' },
    body: JSON.stringify({ payload, updated_at: updatedAt }),
  });
  if (!response.ok) throw new Error(`No se pudo guardar en Supabase (${response.status}).`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Supabase no encontró el registro de la biblioteca para actualizar.');
  return String(rows[0].updated_at || updatedAt);
}
