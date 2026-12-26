import { ApiError } from '../errors.js';
import {
  addLessonFolderItems,
  attachReadingPassageToFolder,
  deleteLessonFolder,
  fetchLessonFolders,
  removeLessonFolderItem,
  removeReadingPassageFromFolder,
  saveLessonFolder,
  updateFolderOrder,
} from '../repositories/folderRepository.js';
import { parseLessonRef } from './lessonService.js';
import { asBody, str } from '../utils/validation.js';
import { FolderOrderInput } from '../types.js';

export function listFolders(userId: string) {
  return fetchLessonFolders(userId);
}

export async function saveFolder(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const id = str(body.id).trim();
  const name = str(body.name).trim();
  if (!name) throw new ApiError(400, 'Tên folder không được để trống.');
  return saveLessonFolder(userId, { id: id || undefined, name });
}

export async function deleteFolder(userId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Folder thiếu id.');
  const deleted = await deleteLessonFolder(userId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy folder.');
}

export async function addFolderItems(userId: string, rawFolderId: unknown, rawBody: unknown) {
  const folderId = str(rawFolderId).trim();
  if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
  const body = asBody(rawBody);
  const raw: unknown[] | null = Array.isArray(body.items) ? (body.items as unknown[]) : null;
  if (!raw) throw new ApiError(400, 'Danh sách bài học không hợp lệ.');
  if (raw.length > 500) throw new ApiError(400, 'Mỗi lần chỉ thêm tối đa 500 bài.');
  const items = raw.map((item) => parseLessonRef(item));
  await addLessonFolderItems(userId, folderId, items);
  return fetchLessonFolders(userId);
}

export async function removeFolderItem(userId: string, rawFolderId: unknown, rawBody: unknown) {
  const folderId = str(rawFolderId).trim();
  if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
  const item = parseLessonRef(rawBody);
  await removeLessonFolderItem(userId, folderId, item);
  return fetchLessonFolders(userId);
}

export async function addFolderPassageItem(
  userId: string,
  rawFolderId: unknown,
  rawBody: unknown
) {
  const folderId = str(rawFolderId).trim();
  if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
  const body = asBody(rawBody);
  const passageId = str(body.passageId).trim();
  if (!passageId) throw new ApiError(400, 'Thiếu id đoạn văn.');
  await attachReadingPassageToFolder(userId, folderId, passageId);
  return fetchLessonFolders(userId);
}

export async function removeFolderPassageItem(
  userId: string,
  rawFolderId: unknown,
  rawBody: unknown
) {
  const folderId = str(rawFolderId).trim();
  if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
  const body = asBody(rawBody);
  const passageId = str(body.passageId).trim();
  if (!passageId) throw new ApiError(400, 'Thiếu id đoạn văn.');
  await removeReadingPassageFromFolder(userId, folderId, passageId);
  return fetchLessonFolders(userId);
}

/** Lưu thứ tự tự chọn cho bài học và/hoặc đoạn văn trong folder. */
export async function reorderFolderItems(
  userId: string,
  rawFolderId: unknown,
  rawBody: unknown
) {
  const folderId = str(rawFolderId).trim();
  if (!folderId) throw new ApiError(400, 'Folder thiếu id.');

  const body = asBody(rawBody);
  const input: FolderOrderInput = {};

  if (body.items !== undefined) {
    if (!Array.isArray(body.items)) {
      throw new ApiError(400, 'Danh sách bài học không hợp lệ.');
    }
    if (body.items.length > 500) {
      throw new ApiError(400, 'Mỗi lần chỉ sắp xếp tối đa 500 bài.');
    }
    input.items = (body.items as unknown[]).map((item) => parseLessonRef(item));
  }

  if (body.passageIds !== undefined) {
    if (!Array.isArray(body.passageIds)) {
      throw new ApiError(400, 'Danh sách đoạn văn không hợp lệ.');
    }
    if (body.passageIds.length > 500) {
      throw new ApiError(400, 'Mỗi lần chỉ sắp xếp tối đa 500 đoạn văn.');
    }
    const ids = (body.passageIds as unknown[])
      .map((value) => (typeof value === 'string' ? value.trim() : ''))
      .filter(Boolean);
    input.passageIds = [...new Set(ids)];
  }

  if (!input.items && !input.passageIds) {
    throw new ApiError(400, 'Thiếu danh sách thứ tự cần cập nhật.');
  }

  await updateFolderOrder(userId, folderId, input);
  return fetchLessonFolders(userId);
}
