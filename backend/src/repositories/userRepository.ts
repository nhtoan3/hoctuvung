import { ApiError } from '../errors.js';
import { ShareUser } from '../types.js';
import { pgErrorMessage, pgErrorCode, query } from './client.js';

/** Danh sách tài khoản đang hoạt động (trừ chính mình) để chọn khi chia sẻ. */
export async function listShareUsers(userId: string): Promise<ShareUser[]> {
  try {
    const rows = await query<Record<string, unknown>>(
      'select id, username, email from public.list_share_users($1::uuid)',
      [userId]
    );
    return rows.map((row) => ({
      id: String(row.id),
      username: String(row.username ?? ''),
      email: String(row.email ?? ''),
    }));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, pgErrorMessage(error));
  }
}

/** null = chưa thử, false = chưa cài `lesson_authors()`. */
let lessonAuthorsAvailable: boolean | null = null;

/**
 * Map id chủ bài -> username để hiển thị "ai chia sẻ" ở Trang chủ.
 * Client không đọc được login_users nên dùng RPC:
 *   - người đã đăng nhập: `list_share_users` (trừ chính họ);
 *   - khách: `lesson_authors()` (tuỳ chọn — chưa cài thì bỏ qua).
 */
export async function fetchAuthorNames(viewerId?: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  try {
    if (viewerId) {
      const users = await listShareUsers(viewerId);
      for (const user of users) {
        if (user.id && user.username) names.set(user.id, user.username);
      }
      return names;
    }

    // RPC cho khách là tuỳ chọn: nhớ trạng thái thiếu hàm để khỏi gọi lại.
    if (lessonAuthorsAvailable === false) return names;
    try {
      const rows = await query<Record<string, unknown>>(
        'select id, username from public.lesson_authors()'
      );
      lessonAuthorsAvailable = true;
      for (const row of rows) {
        const id = String(row.id ?? '');
        const username = String(row.username ?? '');
        if (id && username) names.set(id, username);
      }
    } catch (error) {
      // Hàm chưa cài hoặc lỗi DB: bỏ qua như trước.
      if (pgErrorCode(error) === '42P01' || /function|does not exist/i.test(pgErrorMessage(error))) {
        lessonAuthorsAvailable = false;
      }
    }
  } catch {
    // Thiếu RPC hoặc lỗi mạng: widget dùng nhãn chung.
  }
  return names;
}
