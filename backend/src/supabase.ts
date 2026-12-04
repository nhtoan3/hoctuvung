import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ApiError } from './errors.js';
import { SUPABASE_CONFIGURED, SUPABASE_KEY, SUPABASE_URL } from './config.js';
import {
  AdminOverview,
  AdminReportRow,
  AdminStatsPoint,
  AuthUser,
  Lesson,
  VocabItem,
  VocabStatus,
} from './types.js';

export const supabase: SupabaseClient | null = SUPABASE_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

function client(): SupabaseClient {
  if (!supabase) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình Supabase (SUPABASE_URL / SUPABASE_ANON_KEY).');
  }
  return supabase;
}

// ============================================================
// Auth — public.login_users qua RPC login_user / register_user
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
  const { data, error } = await client().rpc('login_user', {
    p_username: username,
    p_password: password,
  });
  if (error) throw new ApiError(400, error.message);
  const row = firstRow(data);
  if (!row) throw new ApiError(401, 'Sai tên đăng nhập hoặc mật khẩu.');
  return rowToAuthUser(row);
}

export async function registerUser(
  username: string,
  password: string,
  email: string
): Promise<AuthUser> {
  const { data, error } = await client().rpc('register_user', {
    p_username: username,
    p_password: password,
    p_email: email || null,
  });
  if (error) throw new ApiError(400, error.message);
  const row = firstRow(data);
  if (!row) throw new ApiError(500, 'Không tạo được tài khoản.');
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

const LESSON_COLUMNS = 'user_id, id, name, created_at, items, is_public';

export async function fetchOwnLessons(userId: string): Promise<Lesson[]> {
  const { data, error } = await client()
    .from('lessons')
    .select(LESSON_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as LessonRow[]).map((row) => rowToLesson(row));
}

export async function fetchPublicLessons(excludeUserId?: string): Promise<Lesson[]> {
  let query = client().from('lessons').select(LESSON_COLUMNS).eq('is_public', true);
  if (excludeUserId) query = query.neq('user_id', excludeUserId);
  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);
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

export async function upsertLesson(lesson: Lesson, userId: string): Promise<void> {
  const { error } = await client()
    .from('lessons')
    .upsert(lessonToRow(lesson, userId), { onConflict: 'user_id,id' });
  if (error) throw new ApiError(500, error.message);
}

export async function deleteLesson(id: string, userId: string): Promise<void> {
  const { error } = await client().from('lessons').delete().eq('user_id', userId).eq('id', id);
  if (error) throw new ApiError(500, error.message);
}

export async function syncAllLessons(lessons: Lesson[], userId: string): Promise<void> {
  if (lessons.length === 0) return;
  const rows = lessons.map((lesson) => lessonToRow(lesson, userId));
  const { error } = await client().from('lessons').upsert(rows, { onConflict: 'user_id,id' });
  if (error) throw new ApiError(500, error.message);
}

// ============================================================
// Admin reports — RPC tự kiểm tra p_user_id là admin
// ============================================================

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export async function fetchAdminOverview(userId: string): Promise<AdminOverview> {
  const { data, error } = await client().rpc('admin_overview', { p_user_id: userId });
  if (error) throw new ApiError(403, error.message);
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
  const { data, error } = await client().rpc('admin_lesson_stats', {
    p_user_id: userId,
    p_from: from || null,
    p_to: to || null,
    p_period: period,
  });
  if (error) throw new ApiError(403, error.message);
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
  const { data, error } = await client().rpc('admin_lesson_report', {
    p_user_id: userId,
    p_from: from || null,
    p_to: to || null,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw new ApiError(403, error.message);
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
