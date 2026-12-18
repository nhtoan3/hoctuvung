import { ApiError } from '../errors.js';
import {
  AdminOverview,
  AdminReportRow,
  AdminStatsPoint,
  ManagedUser,
} from '../types.js';
import {
  asRecord,
  one,
  pgErrorMessage,
  pgErrorCode,
  query,
} from './client.js';

// ============================================================
// Admin users — RPC tự kiểm tra p_user_id là admin
// ============================================================

interface ManagedUserRow {
  id: string;
  username: string | null;
  email: string | null;
  role: string | null;
  is_active: boolean | null;
  created_at: string | null;
  updated_at: string | null;
}

function rowToManagedUser(row: ManagedUserRow): ManagedUser {
  return {
    id: String(row.id),
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function adminUserRpcError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  const code = pgErrorCode(error);
  const message = pgErrorMessage(error) || 'Không lưu được tài khoản.';
  if (code === '42501' || /forbidden|42501/i.test(message)) {
    throw new ApiError(403, 'Chỉ admin mới được quản lý tài khoản.');
  }
  if (code === '23505' || /duplicate key|unique constraint/i.test(message)) {
    throw new ApiError(400, 'Tên đăng nhập đã tồn tại.');
  }
  throw new ApiError(400, message);
}

export interface ManagedUserInput {
  id?: string;
  username: string;
  password: string;
  email: string;
  role: 'user' | 'admin';
  isActive: boolean;
}

export async function fetchManagedUsers(userId: string): Promise<ManagedUser[]> {
  try {
    const rows = await query<ManagedUserRow>(
      'select id, username, email, role, is_active, created_at, updated_at from public.admin_list_users($1::uuid)',
      [userId]
    );
    return rows.map(rowToManagedUser);
  } catch (error) {
    adminUserRpcError(error);
  }
}

export async function saveManagedUser(
  userId: string,
  input: ManagedUserInput
): Promise<ManagedUser> {
  try {
    const rows = await query<ManagedUserRow>(
      'select id, username, email, role, is_active, created_at, updated_at from public.admin_save_user($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::boolean)',
      [
        userId,
        input.id || null,
        input.username,
        input.password,
        input.email,
        input.role,
        input.isActive,
      ]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được tài khoản.');
    return rowToManagedUser(row);
  } catch (error) {
    adminUserRpcError(error);
  }
}

export async function deleteManagedUser(userId: string, id: string): Promise<boolean> {
  try {
    const rows = await query<{ result: boolean | null }>(
      'select public.admin_delete_user($1::uuid, $2::uuid) as result',
      [userId, id]
    );
    return Boolean(one(rows)?.result);
  } catch (error) {
    adminUserRpcError(error);
  }
}

// ============================================================
// Admin reports — RPC tự kiểm tra p_user_id là admin
// ============================================================

export async function fetchAdminOverview(userId: string): Promise<AdminOverview> {
  try {
    const rows = await query<Record<string, unknown>>(
      'select * from public.admin_overview($1::uuid)',
      [userId]
    );
    const row = asRecord(one(rows));
    return {
      totalUsers: Number(row.total_users ?? 0),
      totalLessons: Number(row.total_lessons ?? 0),
      publicLessons: Number(row.public_lessons ?? 0),
      lessonsThisMonth: Number(row.lessons_this_month ?? 0),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, pgErrorMessage(error));
  }
}

export async function fetchAdminLessonStats(
  userId: string,
  from: string,
  to: string,
  period: 'day' | 'week' | 'month'
): Promise<AdminStatsPoint[]> {
  try {
    const rows = await query<Record<string, unknown>>(
      'select * from public.admin_lesson_stats($1::uuid, $2::date, $3::date, $4::text)',
      [userId, from || null, to || null, period]
    );
    return rows.map((row) => ({
      periodStart: String(row.period_start ?? ''),
      lessons: Number(row.lessons ?? 0),
      publicLessons: Number(row.public_lessons ?? 0),
      users: Number(row.users ?? 0),
    }));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, pgErrorMessage(error));
  }
}

export async function fetchAdminLessonReport(
  userId: string,
  from: string,
  to: string,
  limit: number,
  offset: number
): Promise<AdminReportRow[]> {
  try {
    const rows = await query<Record<string, unknown>>(
      'select * from public.admin_lesson_report($1::uuid, $2::date, $3::date, $4::int, $5::int)',
      [userId, from || null, to || null, limit, offset]
    );
    return rows.map((row) => ({
      username: String(row.username ?? ''),
      email: String(row.email ?? ''),
      lessonId: String(row.lesson_id ?? ''),
      lessonName: String(row.lesson_name ?? ''),
      createdOn: String(row.created_on ?? ''),
      isPublic: Boolean(row.is_public),
      itemCount: Number(row.item_count ?? 0),
      totalCount: Number(row.total_count ?? 0),
    }));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, pgErrorMessage(error));
  }
}
