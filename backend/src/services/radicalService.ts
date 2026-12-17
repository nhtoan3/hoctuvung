import { ApiError } from '../errors.js';
import {
  deleteRadical,
  deleteRadicals,
  fetchRadicals,
  importRadicals,
  saveRadical,
} from '../repositories/radicalRepository.js';
import { asBody, str } from '../utils/validation.js';

/** Chuẩn hóa một dòng bộ thủ từ body / file import. */
function normalizeRadicalRow(
  raw: unknown,
  requireName: boolean
): { radical: string; variants: string; name: string; meaning: string } {
  const source = asBody(raw);
  const radical = str(source.radical).trim().slice(0, 8);
  const name = str(source.name).trim().slice(0, 100);
  if (!radical) {
    throw new ApiError(400, 'Bộ thủ không được để trống.');
  }
  if (requireName && !name) {
    throw new ApiError(400, 'Tên Hán Việt không được để trống.');
  }
  return {
    radical,
    variants: str(source.variants).trim().slice(0, 60),
    name: name || radical,
    meaning: str(source.meaning).trim().slice(0, 500),
  };
}

export function listRadicals() {
  return fetchRadicals();
}

export async function saveRadicalFromBody(adminId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const row = normalizeRadicalRow(body, true);
  const id = str(body.id).trim();
  return saveRadical(adminId, { id: id || undefined, ...row });
}

export async function importRadicalsFromBody(adminId: string, rawBody: unknown): Promise<number> {
  const body = asBody(rawBody);
  const raw: unknown[] | null = Array.isArray(body.rows) ? (body.rows as unknown[]) : null;
  if (!raw) throw new ApiError(400, 'Danh sách bộ thủ không hợp lệ.');
  if (raw.length > 1000) throw new ApiError(400, 'Mỗi lần chỉ nhập tối đa 1000 bộ thủ.');

  const rows = raw
    .map((item: unknown) => normalizeRadicalRow(item, false))
    .filter((row) => row.radical !== '');
  if (rows.length === 0) throw new ApiError(400, 'Không có bộ thủ hợp lệ để nhập.');

  return importRadicals(adminId, rows);
}

export async function deleteRadicalByAdmin(adminId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Bộ thủ thiếu id.');
  const deleted = await deleteRadical(adminId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy bộ thủ.');
}

export async function deleteRadicalsFromBody(adminId: string, rawBody: unknown): Promise<number> {
  const body = asBody(rawBody);
  const raw: unknown[] | null = Array.isArray(body.ids) ? (body.ids as unknown[]) : null;
  if (!raw) throw new ApiError(400, 'Danh sách bộ thủ cần xóa không hợp lệ.');
  if (raw.length > 1000) throw new ApiError(400, 'Mỗi lần chỉ xóa tối đa 1000 bộ thủ.');

  const ids = raw.map((item) => str(item).trim()).filter(Boolean);
  if (ids.length === 0) throw new ApiError(400, 'Chưa chọn bộ thủ nào để xóa.');

  return deleteRadicals(adminId, ids);
}
