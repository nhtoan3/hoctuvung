import { ApiError } from '../errors.js';
import { ShareUser } from '../types.js';
import { client } from './client.js';

/** Danh sách tài khoản đang hoạt động (trừ chính mình) để chọn khi chia sẻ. */
export async function listShareUsers(userId: string): Promise<ShareUser[]> {
  const { data, error } = await client().rpc('list_share_users', { p_user_id: userId });
  if (error) throw new ApiError(403, error.message);
  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
  }));
}

/** null = chưa thử, false = Supabase chưa cài `lesson_authors()`. */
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
    const { data, error } = await client().rpc('lesson_authors');
    if (error) {
      lessonAuthorsAvailable = false;
      return names;
    }
    lessonAuthorsAvailable = true;
    for (const row of (data || []) as Record<string, unknown>[]) {
      const id = String(row.id ?? '');
      const username = String(row.username ?? '');
      if (id && username) names.set(id, username);
    }
  } catch {
    // Thiếu RPC hoặc lỗi mạng: widget dùng nhãn chung.
  }
  return names;
}
