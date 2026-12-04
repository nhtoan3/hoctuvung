import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AuthUser, AdminOverview, AdminReportRow, AdminStatsPoint, Lesson, VocabItem, VocabStatus } from '../types';

const LS_URL_KEY = 'tuvung_supabase_url';
const LS_ANON_KEY = 'tuvung_supabase_anon_key';

/** Phiên đăng nhập tự quản lý (bảng public.login_users). */
export const AUTH_SESSION_KEY = 'tuvung_auth_session_v1';

export function normalizeSupabaseUrl(raw: string): string {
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
  // Đổi project Supabase => phiên đăng nhập cũ không còn hợp lệ.
  localStorage.removeItem(AUTH_SESSION_KEY);
  cachedClient = null;
  cachedKey = '';
}

export function clearSupabaseConfig() {
  localStorage.removeItem(LS_URL_KEY);
  localStorage.removeItem(LS_ANON_KEY);
  localStorage.removeItem(AUTH_SESSION_KEY);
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

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseClient());
}

// ============================================================
// Auth — bảng public.login_users (không dùng Supabase Auth)
// ============================================================

interface LoginUserRow {
  id: string;
  username: string | null;
  email: string | null;
  role: string | null;
}

function rowToAuthUser(row: LoginUserRow): AuthUser {
  return {
    id: String(row.id),
    username: String(row.username || ''),
    email: String(row.email || ''),
    role: row.role === 'admin' ? 'admin' : 'user',
  };
}

function firstRow(data: unknown): LoginUserRow | null {
  if (Array.isArray(data)) return (data[0] as LoginUserRow | undefined) ?? null;
  if (data && typeof data === 'object') return data as LoginUserRow;
  return null;
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase chưa được cấu hình.');
  const { data, error } = await client.rpc('login_user', {
    p_username: username,
    p_password: password,
  });
  if (error) throw error;
  const row = firstRow(data);
  if (!row) throw new Error('Sai tên đăng nhập hoặc mật khẩu.');
  return rowToAuthUser(row);
}

export async function registerUser(
  username: string,
  password: string,
  email: string
): Promise<AuthUser> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase chưa được cấu hình.');
  const { data, error } = await client.rpc('register_user', {
    p_username: username,
    p_password: password,
    p_email: email || null,
  });
  if (error) throw error;
  const row = firstRow(data);
  if (!row) throw new Error('Không tạo được tài khoản.');
  return rowToAuthUser(row);
}

// ============================================================
// Lessons
// ============================================================

interface LessonRow {
  user_id: string;
  id: string;
  name: string;
  created_at: number;
  items: unknown;
  is_public: boolean;
}

function normalizeItems(raw: unknown, resetStatus = false): VocabItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      radicals: String(item.radicals ?? ''),
      status: (resetStatus
        ? 0
        : item.status === 1 || item.status === 2
          ? item.status
          : 0) as VocabStatus,
    }));
}

function rowToLesson(row: LessonRow, resetStatus = false): Lesson {
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at) || Date.now(),
    items: normalizeItems(row.items, resetStatus),
    ownerId: String(row.user_id),
    isPublic: Boolean(row.is_public),
  };
}

export async function fetchOwnLessons(userId: string): Promise<Lesson[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('lessons')
    .select('user_id, id, name, created_at, items, is_public')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return ((data || []) as LessonRow[]).map((row) => rowToLesson(row));
}

export async function fetchPublicLessons(excludeUserId?: string): Promise<Lesson[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  let query = client
    .from('lessons')
    .select('user_id, id, name, created_at, items, is_public')
    .eq('is_public', true);
  if (excludeUserId) query = query.neq('user_id', excludeUserId);
  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) throw error;
  // Bài public không được lộ trạng thái học của chủ bài.
  return ((data || []) as LessonRow[]).map((row) => rowToLesson(row, true));
}

function lessonToRow(lesson: Lesson, userId: string) {
  return {
    user_id: userId,
    id: lesson.id,
    name: lesson.name,
    created_at: lesson.createdAt,
    items: lesson.items,
    is_public: Boolean(lesson.isPublic),
    updated_at: new Date().toISOString(),
  };
}

export async function upsertLessonToSupabase(lesson: Lesson, userId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from('lessons')
    .upsert(lessonToRow(lesson, userId), { onConflict: 'user_id,id' });
  if (error) throw error;
}

export async function deleteLessonFromSupabase(id: string, userId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client
    .from('lessons')
    .delete()
    .eq('user_id', userId)
    .eq('id', id);
  if (error) throw error;
}

export async function syncAllLessonsToSupabase(lessons: Lesson[], userId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client || lessons.length === 0) return;
  const rows = lessons.map((lesson) => lessonToRow(lesson, userId));
  const { error } = await client.from('lessons').upsert(rows, { onConflict: 'user_id,id' });
  if (error) throw error;
}

// ============================================================
// Admin reports
// ============================================================

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export async function fetchAdminOverview(userId: string): Promise<AdminOverview> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase chưa được cấu hình.');
  const { data, error } = await client.rpc('admin_overview', { p_user_id: userId });
  if (error) throw error;
  const row = asRecord(firstRow(data));
  return {
    totalUsers: Number(row.total_users ?? 0),
    totalLessons: Number(row.total_lessons ?? 0),
    publicLessons: Number(row.public_lessons ?? 0),
    lessonsThisMonth: Number(row.lessons_this_month ?? 0),
  };
}

export async function fetchAdminLessonStats(
  userId: string,
  from: string,
  to: string,
  period: 'day' | 'week' | 'month'
): Promise<AdminStatsPoint[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase chưa được cấu hình.');
  const { data, error } = await client.rpc('admin_lesson_stats', {
    p_user_id: userId,
    p_from: from || null,
    p_to: to || null,
    p_period: period,
  });
  if (error) throw error;
  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    periodStart: String(row.period_start ?? ''),
    lessons: Number(row.lessons ?? 0),
    publicLessons: Number(row.public_lessons ?? 0),
    users: Number(row.users ?? 0),
  }));
}

export async function fetchAdminLessonReport(
  userId: string,
  from: string,
  to: string,
  limit: number,
  offset: number
): Promise<AdminReportRow[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase chưa được cấu hình.');
  const { data, error } = await client.rpc('admin_lesson_report', {
    p_user_id: userId,
    p_from: from || null,
    p_to: to || null,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw error;
  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
    lessonId: String(row.lesson_id ?? ''),
    lessonName: String(row.lesson_name ?? ''),
    createdOn: String(row.created_on ?? ''),
    isPublic: Boolean(row.is_public),
    itemCount: Number(row.item_count ?? 0),
    totalCount: Number(row.total_count ?? 0),
  }));
}
