import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ApiError } from '../errors.js';
import { SUPABASE_CONFIGURED, SUPABASE_KEY, SUPABASE_URL } from '../config.js';

export const supabase: SupabaseClient | null = SUPABASE_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

export function client(): SupabaseClient {
  if (!supabase) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình Supabase (SUPABASE_URL / SUPABASE_ANON_KEY).');
  }
  return supabase;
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
