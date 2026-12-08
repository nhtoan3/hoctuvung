import 'dotenv/config';

function trim(value: string | undefined): string {
  return (value || '').trim();
}

function normalizeSupabaseUrl(raw: string): string {
  if (!raw) return '';
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

export const PORT = Number(process.env.PORT) || 4000;
export const NODE_ENV = process.env.NODE_ENV || 'development';

/** Server giữ khóa Supabase; frontend không bao giờ nhìn thấy khóa này. */
export const SUPABASE_URL = normalizeSupabaseUrl(
  trim(process.env.SUPABASE_URL) || trim(process.env.VITE_SUPABASE_URL)
);

export const SUPABASE_KEY =
  trim(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
  trim(process.env.SUPABASE_ANON_KEY) ||
  trim(process.env.VITE_SUPABASE_ANON_KEY);

export const SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_KEY);

/**
 * Khóa ký token đăng nhập. Bắt buộc ở production — đặt bằng Render
 * generateValue hoặc một chuỗi ngẫu nhiên dài.
 */
export const AUTH_SECRET =
  trim(process.env.AUTH_SECRET) ||
  (NODE_ENV === 'production' ? '' : 'dev-only-secret-change-me');

export const AUTH_TOKEN_TTL_SECONDS = Number(process.env.AUTH_TOKEN_TTL_SECONDS) || 60 * 60 * 24 * 7;

/** Danh sách origin được phép gọi API, cách nhau bằng dấu phẩy. `*` = tất cả. */
export const CORS_ORIGIN = trim(process.env.CORS_ORIGIN) || '*';

/**
 * Dịch / phân tích hội thoại. Đều optional: thiếu key thì API dùng bản dịch
 * miễn phí của Google Translate; nếu dịch vụ đó lỗi mới trả 502.
 */
export const GEMINI_API_KEY = trim(process.env.GEMINI_API_KEY);
export const GEMINI_MODEL = trim(process.env.GEMINI_MODEL) || 'gemini-2.5-flash-lite';

// ============================================================
// Đăng nhập Google + mã xác thực gửi qua Gmail
// ============================================================

/**
 * OAuth Client ID của Google (loại "Web application"). Không phải bí mật —
 * frontend nhận giá trị này qua /api/health để hiện nút "Đăng nhập Google".
 * Để trống => ẩn nút Google, chỉ còn đăng nhập bằng tài khoản/mật khẩu.
 */
export const GOOGLE_CLIENT_ID = trim(process.env.GOOGLE_CLIENT_ID);
export const GOOGLE_CONFIGURED = Boolean(GOOGLE_CLIENT_ID);

/**
 * Gmail SMTP dùng App Password (myaccount.google.com/apppasswords).
 * Lưu ý: Render Free chặn cổng SMTP 25/465/587 từ 09/2025 — dùng BREVO_API_KEY
 * (gửi qua HTTPS) nếu deploy trên gói Free.
 */
export const GMAIL_USER = trim(process.env.GMAIL_USER);
export const GMAIL_APP_PASSWORD = trim(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, '');
export const MAIL_FROM =
  trim(process.env.MAIL_FROM) || (GMAIL_USER ? `Từ vựng tiếng Trung <${GMAIL_USER}>` : '');

/** Gửi mail qua Brevo HTTP API (HTTPS, dùng được trên Render Free). */
export const BREVO_API_KEY = trim(process.env.BREVO_API_KEY);

export const TWO_FACTOR_ENABLED = Boolean(
  BREVO_API_KEY || (GMAIL_USER && GMAIL_APP_PASSWORD)
);

/** Thời gian sống của mã xác thực (giây), mặc định 10 phút. */
export const OTP_TTL_SECONDS = Number(process.env.OTP_TTL_SECONDS) || 10 * 60;

/** Số lần gửi mã tối đa cho mỗi email trong cửa sổ 15 phút. */
export const OTP_MAX_SENDS_PER_WINDOW = Number(process.env.OTP_MAX_SENDS_PER_WINDOW) || 5;
export const OTP_SEND_WINDOW_SECONDS = 15 * 60;

