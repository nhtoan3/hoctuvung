import { ApiError } from '../errors.js';
import { Radical } from '../types.js';
import { client, firstRow } from './client.js';

// ============================================================
// Thư viện bộ thủ — đọc công khai, ghi qua RPC chỉ admin
// ============================================================

interface RadicalRow {
  id: string;
  radical: string;
  variants: string | null;
  name: string | null;
  meaning: string | null;
}

function rowToRadical(row: RadicalRow): Radical {
  return {
    id: String(row.id),
    radical: String(row.radical ?? ''),
    variants: String(row.variants ?? ''),
    name: String(row.name ?? ''),
    meaning: String(row.meaning ?? ''),
  };
}

export interface RadicalInput {
  id?: string;
  radical: string;
  variants: string;
  name: string;
  meaning: string;
}

export async function fetchRadicals(): Promise<Radical[]> {
  const { data, error } = await client()
    .from('radicals')
    .select('id, radical, variants, name, meaning')
    .order('radical', { ascending: true });
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as RadicalRow[]).map(rowToRadical);
}

function radicalRpcError(error: { message?: string }): never {
  const message = String(error.message || 'Không lưu được bộ thủ.');
  if (/forbidden|42501/i.test(message)) {
    throw new ApiError(403, 'Chỉ admin mới được thay đổi thư viện bộ thủ.');
  }
  throw new ApiError(400, message);
}

export async function saveRadical(userId: string, input: RadicalInput): Promise<Radical> {
  const { data, error } = await client().rpc('radical_upsert', {
    p_user_id: userId,
    p_id: input.id || null,
    p_radical: input.radical,
    p_variants: input.variants,
    p_name: input.name,
    p_meaning: input.meaning,
  });
  if (error) radicalRpcError(error);
  const row = firstRow(data) as RadicalRow | null;
  if (!row) throw new ApiError(500, 'Không lưu được bộ thủ.');
  return rowToRadical(row);
}

export async function deleteRadical(userId: string, id: string): Promise<boolean> {
  const { data, error } = await client().rpc('radical_delete', {
    p_user_id: userId,
    p_id: id,
  });
  if (error) radicalRpcError(error);
  return Boolean(data);
}

export async function deleteRadicals(userId: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await client().rpc('radical_delete_many', {
    p_user_id: userId,
    p_ids: ids,
  });
  if (error) radicalRpcError(error);
  return Number(data) || 0;
}

export async function importRadicals(
  userId: string,
  rows: Omit<RadicalInput, 'id'>[]
): Promise<number> {
  if (rows.length === 0) return 0;
  const { data, error } = await client().rpc('radical_import', {
    p_user_id: userId,
    p_rows: rows,
  });
  if (error) radicalRpcError(error);
  return Number(data) || 0;
}
