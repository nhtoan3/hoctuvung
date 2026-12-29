export type AuthMode = 'login' | 'signup';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/**
 * Chuẩn hoá thông báo lỗi từ Express Auth API sang tiếng Việt thân thiện.
 */
export function authErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);

  if (/sai tên đăng nhập hoặc mật khẩu/i.test(message)) {
    return 'Sai tên đăng nhập hoặc mật khẩu.';
  }
  if (/duplicate key|23505|already exists/i.test(message)) {
    return 'Tên đăng nhập này đã có người dùng.';
  }
  if (/email này đã được dùng/i.test(message)) {
    return 'Email này đã được dùng cho tài khoản khác.';
  }
  if (/đang chờ xác thực/i.test(message)) {
    return 'Tên đăng nhập hoặc email đang chờ xác thực. Kiểm tra hộp thư hoặc thử lại sau vài phút.';
  }
  if (/nhập email hợp lệ/i.test(message)) {
    return 'Nhập email hợp lệ để nhận mã xác nhận.';
  }
  if (/tên đăng nhập vừa được người khác sử dụng/i.test(message)) {
    return 'Tên đăng nhập vừa được người khác sử dụng. Hãy chọn tên khác.';
  }
  if (/ít nhất 6 ký tự/i.test(message)) {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (/ít nhất 3 ký tự/i.test(message)) {
    return 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  }
  if (/mã xác nhận không đúng|mã xác thực không đúng/i.test(message)) {
    return 'Mã không đúng. Kiểm tra lại email.';
  }
  if (/mã đã hết hạn|mã này đã được dùng|nhập sai quá nhiều lần/i.test(message)) {
    return 'Mã đã hết hiệu lực. Bấm "Gửi lại mã" để nhận mã mới.';
  }
  if (/phiên xác thực|phiên đăng ký/i.test(message)) {
    return 'Phiên đã hết hạn. Hãy thử lại từ đầu.';
  }
  if (/gửi được mã xác thực|gmail/i.test(message)) {
    return 'Không gửi được mã xác thực tới email. Thử lại sau ít phút.';
  }
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài đủ SQL. Hãy chạy supabase-login-users.sql và supabase-auth-2fa.sql trên Supabase.';
  }
  if (/supabase chưa được cấu hình|máy chủ chưa cấu hình/i.test(message)) {
    return 'Máy chủ chưa cấu hình Supabase. Kiểm tra biến môi trường backend.';
  }
  if (/không kết nối được máy chủ api/i.test(message)) {
    return 'Không kết nối được máy chủ API. Kiểm tra backend hoặc VITE_API_URL.';
  }
  return message;
}

/**
 * Kiểm tra dữ liệu form đăng nhập / đăng ký trước khi gọi API.
 * Trả về thông báo lỗi tiếng Việt hoặc `null` nếu hợp lệ.
 */
export function validateAuthCredentials(input: {
  mode: AuthMode;
  username: string;
  email: string;
  password: string;
  twoFactorEnabled: boolean;
}): string | null {
  const cleanUsername = input.username.trim();
  if (!cleanUsername) {
    return 'Vui lòng nhập tên đăng nhập.';
  }
  if (input.mode === 'signup' && cleanUsername.length < 3) {
    return 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  }
  if (input.password.length < 6) {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (input.mode === 'signup' && input.twoFactorEnabled && !EMAIL_RE.test(input.email.trim())) {
    return 'Nhập email hợp lệ để nhận mã xác nhận.';
  }
  return null;
}

/**
 * Lấy đường dẫn chuyển hướng sau khi đăng nhập thành công.
 * Chỉ chấp nhận đường dẫn nội bộ hợp lệ và khác `/login` để tránh vòng lặp.
 */
export function resolveLoginRedirect(state: unknown, fallback = '/'): string {
  const from =
    state && typeof state === 'object' && 'from' in state
      ? (state as { from?: unknown }).from
      : undefined;
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('/login')) {
    return from;
  }
  return fallback;
}
