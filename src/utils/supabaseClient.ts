import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Lesson } from '../types';

const LS_URL_KEY = 'tuvung_supabase_url';
const LS_ANON_KEY = 'tuvung_supabase_anon_key';

function normalizeSupabaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function getSupabaseConfig(): { url: string; anonKey: string } {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';
  if (envUrl.trim() && envKey.trim()) {
    return { url: normalizeSupabaseUrl(envUrl), anonKey: envKey.trim() };
  }
  try {
    const lsUrl = localStorage.getItem(LS_URL_KEY) || '';
    const lsKey = localStorage.getItem(LS_ANON_KEY) || '';
    return { url: normalizeSupabaseUrl(lsUrl), anonKey: lsKey.trim() };
  } catch {
    return { url: '', anonKey: '' };
  }
}

export function saveSupabaseConfig(url: string, anonKey: string) {
  localStorage.setItem(LS_URL_KEY, normalizeSupabaseUrl(url));
  localStorage.setItem(LS_ANON_KEY, anonKey.trim());
  cachedClient = null;
  cachedKey = '';
}

export function clearSupabaseConfig() {
  localStorage.removeItem(LS_URL_KEY);
  localStorage.removeItem(LS_ANON_KEY);
  cachedClient = null;
  cachedKey = '';
}

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) return null;
  const sig = `${url}|${anonKey}`;
  if (!cachedClient || cachedKey !== sig) {
    cachedClient = createClient(url, anonKey);
    cachedKey = sig;
  }
  return cachedClient;
}

export async function fetchLessonsFromSupabase(): Promise<Lesson[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase chưa được cấu hình');

  const { data, error } = await client
    .from('lessons')
    .select('id, name, created_at, items')
    .order('created_at', { ascending: true });

  if (error) throw error;

  return (data || []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at) || Date.now(),
    items: Array.isArray(row.items) ? row.items : [],
  }));
}

export async function upsertLessonToSupabase(lesson: Lesson): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await client.from('lessons').upsert(
    {
      id: lesson.id,
      name: lesson.name,
      created_at: lesson.createdAt,
      items: lesson.items,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (error) throw error;
}

export async function deleteLessonFromSupabase(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await client.from('lessons').delete().eq('id', id);
  if (error) throw error;
}

export async function syncAllLessonsToSupabase(lessons: Lesson[]): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const rows = lessons.map((lesson) => ({
    id: lesson.id,
    name: lesson.name,
    created_at: lesson.createdAt,
    items: lesson.items,
    updated_at: new Date().toISOString(),
  }));

  if (rows.length > 0) {
    const { error } = await client.from('lessons').upsert(rows, { onConflict: 'id' });
    if (error) throw error;
  }
}
