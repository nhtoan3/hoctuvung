import { ApiError } from '../errors.js';
import {
  deleteManagedUser,
  fetchAdminLessonReport,
  fetchAdminLessonStats,
  fetchAdminOverview,
  fetchManagedUsers,
  saveManagedUser,
} from '../repositories/adminRepository.js';
import { asBody, boundedInt, str } from '../utils/validation.js';

function parsePeriod(value: unknown): 'day' | 'week' | 'month' {
  return value === 'week' || value === 'month' ? value : 'day';
}

/** Chuẩn hóa dữ liệu tài khoản từ body Admin manager. */
function normalizeManagedUser(raw: unknown, requirePassword: boolean) {
  const source = asBody(raw);
  const username = str(source.username).trim().toLowerCase().slice(0, 50);
  const email = str(source.email).trim().slice(0, 200);
  const password = str(source.password);
  const role = str(source.role).trim();
  const isActive = source.isActive === undefined ? true : Boolean(source.isActive);

  if (username.length < 3) {
    throw new ApiError(400, 'Tên đăng nhập phải có ít nhất 3 ký tự.');
  }
  if (role !== 'user' && role !== 'admin') {
    throw new ApiError(400, 'Vai trò không hợp lệ.');
  }
  if (requirePassword && password.length < 6) {
    throw new ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.');
  }
  if (password && password.length < 6) {
    throw new ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.');
  }

  return { username, email, password, role: role as 'user' | 'admin', isActive };
}

export function listManagedUsers(adminId: string) {
  return fetchManagedUsers(adminId);
}

export async function saveManagedUserFromBody(adminId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const id = str(body.id).trim();
  const input = normalizeManagedUser(body, !id);
  return saveManagedUser(adminId, { id: id || undefined, ...input });
}

export async function deleteManagedUserByAdmin(adminId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Tài khoản thiếu id.');
  const deleted = await deleteManagedUser(adminId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy tài khoản.');
}

export function getAdminOverview(adminId: string) {
  return fetchAdminOverview(adminId);
}

export function getAdminStats(adminId: string, query: Record<string, unknown>) {
  const from = str(query.from);
  const to = str(query.to);
  const period = parsePeriod(query.period);
  return fetchAdminLessonStats(adminId, from, to, period);
}

export function getAdminReport(adminId: string, query: Record<string, unknown>) {
  const from = str(query.from);
  const to = str(query.to);
  const limit = boundedInt(query.limit, 50, 1, 5000);
  const offset = boundedInt(query.offset, 0, 0, 1_000_000);
  return fetchAdminLessonReport(adminId, from, to, limit, offset);
}
