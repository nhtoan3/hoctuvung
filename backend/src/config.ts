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
