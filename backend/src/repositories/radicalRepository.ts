import { ApiError } from '../errors.js';
import { Radical } from '../types.js';
import {
  getPrisma,
  jsonb,
  one,
  pgErrorMessage,
  pgErrorCode,
  query,
  toApiError,
} from './client.js';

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
  try {
    const rows = await getPrisma().radical.findMany({
      orderBy: { radical: 'asc' },
      select: { id: true, radical: true, variants: true, name: true, meaning: true },
    });
    return rows.map(rowToRadical);
  } catch (error) {
    throw toApiError(error, 500);
  }
}

function radicalRpcError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  const code = pgErrorCode(error);
  const message = pgErrorMessage(error) || 'Không lưu được bộ thủ.';
  if (code === '42501' || /forbidden|42501/i.test(message)) {
    throw new ApiError(403, 'Chỉ admin mới được thay đổi thư viện bộ thủ.');
  }
  throw new ApiError(400, message);
}

export async function saveRadical(userId: string, input: RadicalInput): Promise<Radical> {
  try {
    const rows = await query<RadicalRow>(
      'select id, radical, variants, name, meaning from public.radical_upsert($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text)',
      [
        userId,
        input.id || null,
        input.radical,
        input.variants,
        input.name,
        input.meaning,
      ]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được bộ thủ.');
    return rowToRadical(row);
  } catch (error) {
    radicalRpcError(error);
  }
}

export async function deleteRadical(userId: string, id: string): Promise<boolean> {
  try {
    const rows = await query<{ result: boolean | null }>(
      'select public.radical_delete($1::uuid, $2::uuid) as result',
      [userId, id]
    );
    return Boolean(one(rows)?.result);
  } catch (error) {
    radicalRpcError(error);
  }
}

export async function deleteRadicals(userId: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  try {
    const rows = await query<{ result: number | string | null }>(
      'select public.radical_delete_many($1::uuid, $2::uuid[]) as result',
      [userId, ids]
    );
    return Number(one(rows)?.result) || 0;
  } catch (error) {
    radicalRpcError(error);
  }
}

export async function importRadicals(
  userId: string,
  rows: Omit<RadicalInput, 'id'>[]
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    const result = await query<{ result: number | string | null }>(
      'select public.radical_import($1::uuid, $2::jsonb) as result',
      [userId, jsonb(rows)]
    );
    return Number(one(result)?.result) || 0;
  } catch (error) {
    radicalRpcError(error);
  }
}
