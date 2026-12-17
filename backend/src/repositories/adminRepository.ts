import { ApiError } from '../errors.js';
import {
  AdminOverview,
  AdminReportRow,
  AdminStatsPoint,
  ManagedUser,
} from '../types.js';
import { asRecord, client, firstRow } from './client.js';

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

function adminUserRpcError(error: { message?: string }): never {
  const message = String(error.message || 'Không lưu được tài khoản.');
  if (/forbidden|42501/i.test(message)) {
    throw new ApiError(403, 'Chỉ admin mới được quản lý tài khoản.');
  }
  if (/duplicate key|unique constraint/i.test(message)) {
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
  const { data, error } = await client().rpc('admin_list_users', { p_user_id: userId });
  if (error) adminUserRpcError(error);
  return ((data || []) as ManagedUserRow[]).map(rowToManagedUser);
}

export async function saveManagedUser(
  userId: string,
  input: ManagedUserInput
): Promise<ManagedUser> {
  const { data, error } = await client().rpc('admin_save_user', {
    p_user_id: userId,
    p_id: input.id || null,
    p_username: input.username,
    p_password: input.password,
    p_email: input.email,
    p_role: input.role,
    p_is_active: input.isActive,
  });
  if (error) adminUserRpcError(error);
  const row = firstRow(data) as ManagedUserRow | null;
  if (!row) throw new ApiError(500, 'Không lưu được tài khoản.');
  return rowToManagedUser(row);
}

export async function deleteManagedUser(userId: string, id: string): Promise<boolean> {
  const { data, error } = await client().rpc('admin_delete_user', {
    p_user_id: userId,
    p_id: id,
  });
  if (error) adminUserRpcError(error);
  return Boolean(data);
}

// ============================================================
// Admin reports — RPC tự kiểm tra p_user_id là admin
// ============================================================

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
