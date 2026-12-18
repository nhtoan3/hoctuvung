import pg from 'pg';
import { ApiError } from '../errors.js';
import {
  PG_CONNECT_TIMEOUT_MS,
  PG_IDLE_TIMEOUT_MS,
  PG_POOL_MAX,
  PG_QUERY_TIMEOUT_MS,
  SUPABASE_CONFIGURED,
  SUPABASE_DB_URL,
} from '../config.js';

// Giữ giá trị timestamp/date dạng chuỗi thô từ Postgres (giống PostgREST)
// thay vì để pg tự parse thành Date rồi đổi format khi String(...) ở repository.
pg.types.setTypeParser(1184, (value: string) => value); // timestamptz
pg.types.setTypeParser(1114, (value: string) => value); // timestamp
pg.types.setTypeParser(1082, (value: string) => value); // date

let pool: pg.Pool | null = null;

function needsSsl(connectionString: string): boolean {
  return !/[?&]sslmode=disable(?:&|$)/i.test(connectionString);
}

function getPool(): pg.Pool {
  if (!SUPABASE_CONFIGURED || !SUPABASE_DB_URL) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình cơ sở dữ liệu (SUPABASE_DB_URL).');
  }
  if (!pool) {
    pool = new pg.Pool({
      connectionString: SUPABASE_DB_URL,
      max: PG_POOL_MAX,
      idleTimeoutMillis: PG_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: PG_CONNECT_TIMEOUT_MS,
      query_timeout: PG_QUERY_TIMEOUT_MS,
      allowExitOnIdle: true,
      ssl: needsSsl(SUPABASE_DB_URL) ? { rejectUnauthorized: false } : undefined,
    });
    pool.on('error', (error) => {
      // Kết nối idle bị pooler đóng — log gọn, không làm sập tiến trình.
      console.error('[db] kết nối idle lỗi:', error.message);
    });
  }
  return pool;
}

export interface PgErrorLike {
  code?: string;
  message?: string;
  detail?: string;
}

export function pgErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as PgErrorLike).code;
    return code === undefined || code === null ? '' : String(code);
  }
  return '';
}

export function pgErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as PgErrorLike).message;
    if (message !== undefined && message !== null) return String(message);
  }
  return String(error);
}

export function isMissingColumnError(error: unknown): boolean {
  return pgErrorCode(error) === '42703';
}

export function isUndefinedTableError(error: unknown): boolean {
  return pgErrorCode(error) === '42P01';
}

/** Thực thi một câu SQL tham số hoá; lỗi pg được ném nguyên để repository map. */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await getPool().query(text, params);
  return result.rows as T[];
}

/** Lấy dòng đầu tiên hoặc null (tương đương `.maybeSingle()`). */
export function one<T>(rows: T[]): T | null {
  return rows.length > 0 ? rows[0] : null;
}

/** Chạy nhiều câu trong một transaction; rollback khi có lỗi. */
export async function withTransaction<T>(
  fn: (
    run: <R = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<R[]>
  ) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const run = async <R = Record<string, unknown>>(
      text: string,
      params: unknown[] = []
    ): Promise<R[]> => {
      const result = await client.query(text, params);
      return result.rows as R[];
    };
    const result = await fn(run);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Bỏ qua lỗi rollback để giữ lỗi gốc.
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Serialize giá trị cho tham số jsonb (pg hiểu JS array thành PG array nếu không stringify). */
export function jsonb(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

/** Giữ nguyên ApiError (vd. 503 thiếu env) khi bọc lỗi pg thành ApiError theo ngữ cảnh. */
export function toApiError(error: unknown, status: number): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(status, pgErrorMessage(error));
}

/** Lấy phần tử đầu tiên của kết quả RPC (mảng hoặc object đơn). */
export function firstRow<T = Record<string, unknown>>(data: unknown): T | null {
  if (Array.isArray(data)) return (data[0] as T | undefined) ?? null;
  if (data && typeof data === 'object') return data as T;
  return null;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}
