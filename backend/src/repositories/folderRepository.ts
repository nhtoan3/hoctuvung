import { ApiError } from '../errors.js';
import { LessonFolder, LessonRef } from '../types.js';
import { client } from './client.js';
import { fetchReadingPassageForViewer } from './readingRepository.js';

// ============================================================
// Folder lưu trữ bài học (bài của mình + bài được chia sẻ)
// ============================================================

interface LessonFolderRow {
  id: string;
  user_id: string;
  name: string;
  created_at: number | string;
}

interface LessonFolderItemRow {
  folder_id: string;
  lesson_owner_id: string;
  lesson_id: string;
}

function rowToLessonRef(row: LessonFolderItemRow): LessonRef {
  return {
    ownerId: String(row.lesson_owner_id),
    lessonId: String(row.lesson_id),
  };
}

export async function fetchLessonFolders(userId: string): Promise<LessonFolder[]> {
  const { data, error } = await client()
    .from('lesson_folders')
    .select('id, user_id, name, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);

  const rows = (data || []) as LessonFolderRow[];
  if (rows.length === 0) return [];

  const folderIds = rows.map((row) => String(row.id));
  const { data: itemData, error: itemError } = await client()
    .from('lesson_folder_items')
    .select('folder_id, lesson_owner_id, lesson_id')
    .in('folder_id', folderIds)
    .order('added_at', { ascending: true });
  if (itemError) throw new ApiError(500, itemError.message);

  const itemsByFolder = new Map<string, LessonRef[]>();
  for (const row of (itemData || []) as LessonFolderItemRow[]) {
    const key = String(row.folder_id);
    const list = itemsByFolder.get(key) || [];
    list.push(rowToLessonRef(row));
    itemsByFolder.set(key, list);
  }

  // Đoạn văn trong folder nằm ở bảng join riêng. Chưa chạy
  // supabase-reading-passage-folders.sql thì bỏ qua thay vì làm hỏng
  // danh sách folder bài học.
  const passageIdsByFolder = new Map<string, string[]>();
  const { data: passageData, error: passageError } = await client()
    .from('reading_passage_folder_items')
    .select('folder_id, passage_id')
    .in('folder_id', folderIds)
    .order('added_at', { ascending: true });
  if (!passageError) {
    for (const row of (passageData || []) as { folder_id: string; passage_id: string }[]) {
      const key = String(row.folder_id);
      const list = passageIdsByFolder.get(key) || [];
      list.push(String(row.passage_id));
      passageIdsByFolder.set(key, list);
    }
  }

  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at) || Date.now(),
    items: itemsByFolder.get(String(row.id)) || [],
    passageIds: passageIdsByFolder.get(String(row.id)) || [],
  }));
}

/** Tạo folder mới (không id) hoặc đổi tên folder (có id). */
export async function saveLessonFolder(
  userId: string,
  input: { id?: string; name: string }
): Promise<LessonFolder> {
  const name = String(input.name || '').trim();
  if (!name) throw new ApiError(400, 'Tên folder không được để trống.');

  const id = String(input.id || '').trim();
  if (id) {
    const { data, error } = await client()
      .from('lesson_folders')
      .update({ name, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', id)
      .select('id, created_at')
      .maybeSingle();
    if (error) throw new ApiError(500, error.message);
    if (!data) throw new ApiError(404, 'Không tìm thấy folder của bạn.');

    const folders = await fetchLessonFolders(userId);
    const updated = folders.find((folder) => folder.id === id);
    return (
      updated || {
        id,
        name,
        createdAt: Number(data.created_at) || Date.now(),
        items: [],
        passageIds: [],
      }
    );
  }

  const createdAt = Date.now();
  const newId = `folder-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  const { error } = await client().from('lesson_folders').insert({
    id: newId,
    user_id: userId,
    name,
    created_at: createdAt,
  });
  if (error) throw new ApiError(500, error.message);
  return { id: newId, name, createdAt, items: [], passageIds: [] };
}

export async function deleteLessonFolder(userId: string, folderId: string): Promise<boolean> {
  const { data, error } = await client()
    .from('lesson_folders')
    .delete()
    .eq('user_id', userId)
    .eq('id', folderId)
    .select('id');
  if (error) throw new ApiError(500, error.message);
  return Array.isArray(data) && data.length > 0;
}

/**
 * Thêm bài vào folder. Mỗi bài chỉ nằm trong một folder của user, nên thao tác
 * này đồng thời "di chuyển" bài khỏi folder cũ nếu có.
 */
export async function addLessonFolderItems(
  userId: string,
  folderId: string,
  items: LessonRef[]
): Promise<void> {
  const { data: folder, error: folderError } = await client()
    .from('lesson_folders')
    .select('id')
    .eq('user_id', userId)
    .eq('id', folderId)
    .maybeSingle();
  if (folderError) throw new ApiError(500, folderError.message);
  if (!folder) throw new ApiError(404, 'Không tìm thấy folder của bạn.');

  const unique = new Map<string, LessonRef>();
  for (const item of items) {
    const ownerId = String(item.ownerId || '').trim();
    const lessonId = String(item.lessonId || '').trim();
    if (!ownerId || !lessonId) continue;
    unique.set(`${ownerId}:${lessonId}`, { ownerId, lessonId });
  }
  if (unique.size === 0) return;

  // Bỏ khỏi mọi folder cũ của user trước khi thêm vào folder đích.
  for (const ref of unique.values()) {
    const { error } = await client()
      .from('lesson_folder_items')
      .delete()
      .eq('user_id', userId)
      .eq('lesson_owner_id', ref.ownerId)
      .eq('lesson_id', ref.lessonId);
    if (error) throw new ApiError(500, error.message);
  }

  const { error: insertError } = await client()
    .from('lesson_folder_items')
    .insert(
      [...unique.values()].map((ref) => ({
        folder_id: folderId,
        user_id: userId,
        lesson_owner_id: ref.ownerId,
        lesson_id: ref.lessonId,
      }))
    );
  if (insertError) throw new ApiError(500, insertError.message);
}

export async function removeLessonFolderItem(
  userId: string,
  folderId: string,
  item: LessonRef
): Promise<void> {
  const { error } = await client()
    .from('lesson_folder_items')
    .delete()
    .eq('folder_id', folderId)
    .eq('user_id', userId)
    .eq('lesson_owner_id', item.ownerId)
    .eq('lesson_id', item.lessonId);
  if (error) throw new ApiError(500, error.message);
}

// ============================================================
// Đoạn văn luyện đọc trong folder (bảng join riêng với bài học)
// ============================================================

/** Kiểm tra folder thuộc về user; dùng để chặn trước khi tốn lượt gọi AI. */
export async function assertOwnLessonFolder(userId: string, folderId: string): Promise<void> {
  const { data, error } = await client()
    .from('lesson_folders')
    .select('id')
    .eq('user_id', userId)
    .eq('id', folderId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy folder của bạn.');
}

/**
 * Gắn một đoạn văn vào folder của user. Mỗi đoạn chỉ nằm trong một folder
 * của mỗi user nên thao tác này đồng thời "di chuyển" đoạn khỏi folder cũ.
 * `skipViewCheck` chỉ dùng cho đoạn vừa sinh xong bởi chính user.
 */
export async function attachReadingPassageToFolder(
  userId: string,
  folderId: string,
  passageId: string,
  options?: { skipViewCheck?: boolean }
): Promise<void> {
  await assertOwnLessonFolder(userId, folderId);
  if (!options?.skipViewCheck) {
    // Chỉ cho xếp các đoạn user có quyền xem (của mình / công khai / được chia sẻ).
    await fetchReadingPassageForViewer(passageId, userId);
  }

  const { error: deleteError } = await client()
    .from('reading_passage_folder_items')
    .delete()
    .eq('user_id', userId)
    .eq('passage_id', passageId);
  if (deleteError) throw new ApiError(500, deleteError.message);

  const { error: insertError } = await client()
    .from('reading_passage_folder_items')
    .insert({ user_id: userId, folder_id: folderId, passage_id: passageId });
  if (insertError) throw new ApiError(500, insertError.message);
}

/** Bỏ một đoạn văn khỏi folder (đoạn văn vẫn giữ nguyên ở lịch sử đoạn văn). */
export async function removeReadingPassageFromFolder(
  userId: string,
  folderId: string,
  passageId: string
): Promise<void> {
  const { error } = await client()
    .from('reading_passage_folder_items')
    .delete()
    .eq('folder_id', folderId)
    .eq('user_id', userId)
    .eq('passage_id', passageId);
  if (error) throw new ApiError(500, error.message);
}
