import pg from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { ApiError } from '../errors.js';
import {
  NODE_ENV,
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
let prisma: PrismaClient | null = null;

function needsSsl(connectionString: string): boolean {
  return !/[?&]sslmode=disable(?:&|$)/i.test(connectionString);
}

function requireDbUrl(): string {
  if (!SUPABASE_CONFIGURED || !SUPABASE_DB_URL) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình cơ sở dữ liệu (SUPABASE_DB_URL).');
  }
  return SUPABASE_DB_URL;
}

function getPool(): pg.Pool {
  const url = requireDbUrl();
  if (!pool) {
    pool = new pg.Pool({
      connectionString: url,
      max: PG_POOL_MAX,
      idleTimeoutMillis: PG_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: PG_CONNECT_TIMEOUT_MS,
      query_timeout: PG_QUERY_TIMEOUT_MS,
      allowExitOnIdle: true,
      ssl: needsSsl(url) ? { rejectUnauthorized: false } : undefined,
    });
    pool.on('error', (error) => {
      // Kết nối idle bị pooler đóng — log gọn, không làm sập tiến trình.
      console.error('[db] kết nối idle lỗi:', error.message);
    });
  }
  return pool;
}

/**
 * Prisma Client dùng chung, chạy trên `pg.Pool` hiện có qua `@prisma/adapter-pg`
 * để giữ nguyên cấu hình Supabase Session pooler (SSL, timeout, pool size).
 * Các repository dùng Prisma model cho CRUD; RPC security-definer và SQL đặc thù
 * vẫn đi qua `query()` / `withTransaction()` trên cùng pool.
 * Khởi tạo lazy; thiếu DSN vẫn trả 503 như trước.
 */
export function getPrisma(): PrismaClient {
  requireDbUrl();
  if (!prisma) {
    const adapter = new PrismaPg(getPool());
    prisma = new PrismaClient({
      adapter,
      errorFormat: 'minimal',
      log: NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return prisma;
}

/** Thực thi một câu SQL/RPC tham số hoá qua pool `pg`; lỗi được ném nguyên để repository map. */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await getPool().query<pg.QueryResultRow>(text, params);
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
    await client.query('begin');
    const run = async <R = Record<string, unknown>>(
      text: string,
      params: unknown[] = []
    ): Promise<R[]> => {
      const result = await client.query<pg.QueryResultRow>(text, params);
      return result.rows as R[];
    };
    const result = await fn(run);
    await client.query('commit');
    return result;
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      // Lỗi rollback được bỏ qua để giữ nguyên lỗi gốc.
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Serialize giá trị cho tham số jsonb trong SQL thô (`$n::jsonb`). */
export function jsonb(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

export interface PgErrorLike {
  code?: string;
  message?: string;
  detail?: string;
  meta?: unknown;
  cause?: unknown;
}

function errorMeta(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== 'object') return {};
  const meta = (error as PgErrorLike).meta;
  return meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {};
}

function nestedErrorCode(error: unknown, depth = 0): string {
  if (!error || typeof error !== 'object' || depth > 4) return '';
  const item = error as Record<string, unknown>;
  const candidates: unknown[] = [
    item.originalCode,
    item.code,
    item.meta && typeof item.meta === 'object' ? (item.meta as Record<string, unknown>).code : null,
    item.cause,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      if (!/^P\d+$/.test(candidate)) return candidate;
    } else if (candidate && typeof candidate === 'object') {
      const nested = nestedErrorCode(candidate, depth + 1);
      if (nested) return nested;
    }
  }
  return '';
}

function mapPrismaErrorCode(code: string, error: unknown): string {
  switch (code) {
    case 'P2002':
      return '23505';
    case 'P2003':
      return '23503';
    case 'P2011':
      return '23502';
    case 'P2021':
      return '42P01';
    case 'P2022':
      return '42703';
    case 'P2010':
      return nestedErrorCode(error) || 'P2010';
    default:
      return code;
  }
}

/**
 * Mã lỗi Postgres (vd. `42703`, `42P01`, `42501`, `23505`) kể cả khi lỗi đến từ
 * Prisma Client (`PrismaClientKnownRequestError` mã `P20xx`).
 */
export function pgErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const item = error as PgErrorLike;
  const direct = typeof item.code === 'string' ? item.code : '';
  if (direct.startsWith('P')) {
    const mapped = mapPrismaErrorCode(direct, error);
    if (mapped) return mapped;
  }
  if (direct) return direct;

  const metaCode = errorMeta(error).code;
  if (typeof metaCode === 'string' && metaCode && !metaCode.startsWith('P')) {
    return metaCode;
  }

  const nested = nestedErrorCode(item.cause);
  if (nested) return nested;

  const message = pgErrorMessage(error);
  if (/TableDoesNotExist|relation .* does not exist|table .* does not exist/i.test(message)) {
    return '42P01';
  }
  if (/ColumnNotFound|column .* does not exist/i.test(message)) return '42703';
  if (/Forbidden|permission denied/i.test(message)) return '42501';
  if (/UniqueConstraintViolation|duplicate key|unique constraint/i.test(message)) return '23505';
  if (/ForeignKeyConstraintViolation|foreign key constraint/i.test(message)) return '23503';
  return '';
}

export function pgErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const item = error as PgErrorLike;
    const message =
      typeof item.message === 'string' && item.message !== '' ? item.message : String(error);
    const parts = [message];
    const meta = errorMeta(error);
    const metaMessage = typeof meta.message === 'string' ? meta.message : '';
    if (metaMessage && !parts.join(' ').includes(metaMessage)) parts.push(metaMessage);

    const cause = item.cause;
    if (cause && typeof cause === 'object') {
      const causeRecord = cause as Record<string, unknown>;
      const original =
        typeof causeRecord.originalMessage === 'string'
          ? causeRecord.originalMessage
          : typeof causeRecord.message === 'string'
            ? causeRecord.message
            : '';
      if (original && !parts.join(' ').includes(original)) parts.push(original);
    }
    return parts.join(' | ');
  }
  return String(error);
}

export function isMissingColumnError(error: unknown): boolean {
  return pgErrorCode(error) === '42703';
}

export function isUndefinedTableError(error: unknown): boolean {
  return pgErrorCode(error) === '42P01';
}

/** Giữ nguyên ApiError (vd. 503 thiếu env) khi bọc lỗi thành ApiError theo ngữ cảnh. */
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
