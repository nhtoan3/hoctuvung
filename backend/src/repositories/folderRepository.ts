import { ApiError } from '../errors.js';
import { LessonFolder, LessonRef } from '../types.js';
import { one, query, toApiError, withTransaction } from './client.js';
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
  let rows: LessonFolderRow[];
  try {
    rows = await query<LessonFolderRow>(
      `select id, user_id, name, created_at from public.lesson_folders
       where user_id = $1::uuid order by created_at asc`,
      [userId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
  if (rows.length === 0) return [];

  const folderIds = rows.map((row) => String(row.id));
  let itemRows: LessonFolderItemRow[];
  try {
    itemRows = await query<LessonFolderItemRow>(
      `select folder_id, lesson_owner_id, lesson_id from public.lesson_folder_items
       where folder_id = any($1::text[]) order by added_at asc`,
      [folderIds]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }

  const itemsByFolder = new Map<string, LessonRef[]>();
  for (const row of itemRows) {
    const key = String(row.folder_id);
    const list = itemsByFolder.get(key) || [];
    list.push(rowToLessonRef(row));
    itemsByFolder.set(key, list);
  }

  // Đoạn văn trong folder nằm ở bảng join riêng. Chưa chạy
  // supabase-reading-passage-folders.sql thì bỏ qua thay vì làm hỏng
  // danh sách folder bài học.
  const passageIdsByFolder = new Map<string, string[]>();
  try {
    const passageRows = await query<{ folder_id: string; passage_id: string }>(
      `select folder_id, passage_id from public.reading_passage_folder_items
       where folder_id = any($1::text[]) order by added_at asc`,
      [folderIds]
    );
    for (const row of passageRows) {
      const key = String(row.folder_id);
      const list = passageIdsByFolder.get(key) || [];
      list.push(String(row.passage_id));
      passageIdsByFolder.set(key, list);
    }
  } catch {
    // Bảng chưa cài hoặc lỗi đọc: bỏ qua.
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
    let data: { id: string; created_at: number | string } | null;
    try {
      const rows = await query<{ id: string; created_at: number | string }>(
        `update public.lesson_folders set name = $3::text, updated_at = $4::timestamptz
         where user_id = $1::uuid and id = $2::text
         returning id, created_at`,
        [userId, id, name, new Date().toISOString()]
      );
      data = one(rows);
    } catch (error) {
      throw toApiError(error, 500);
    }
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
  try {
    await query(
      `insert into public.lesson_folders (id, user_id, name, created_at)
       values ($1::text, $2::uuid, $3::text, $4::bigint)`,
      [newId, userId, name, createdAt]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
  return { id: newId, name, createdAt, items: [], passageIds: [] };
}

export async function deleteLessonFolder(userId: string, folderId: string): Promise<boolean> {
  try {
    const rows = await query<{ id: string }>(
      `delete from public.lesson_folders where user_id = $1::uuid and id = $2::text returning id`,
      [userId, folderId]
    );
    return rows.length > 0;
  } catch (error) {
    throw toApiError(error, 500);
  }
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
  try {
    const folderRows = await query<{ id: string }>(
      'select id from public.lesson_folders where user_id = $1::uuid and id = $2::text limit 1',
      [userId, folderId]
    );
    if (!one(folderRows)) throw new ApiError(404, 'Không tìm thấy folder của bạn.');

    const unique = new Map<string, LessonRef>();
    for (const item of items) {
      const ownerId = String(item.ownerId || '').trim();
      const lessonId = String(item.lessonId || '').trim();
      if (!ownerId || !lessonId) continue;
      unique.set(`${ownerId}:${lessonId}`, { ownerId, lessonId });
    }
    if (unique.size === 0) return;

    const refs = [...unique.values()];
    const ownerIds = refs.map((ref) => ref.ownerId);
    const lessonIds = refs.map((ref) => ref.lessonId);

    await withTransaction(async (run) => {
      // Bỏ khỏi mọi folder cũ của user trước khi thêm vào folder đích.
      await run(
        `delete from public.lesson_folder_items
         where user_id = $1::uuid
           and (lesson_owner_id, lesson_id) in (
             select owner_id, lesson_id from unnest($2::uuid[], $3::text[]) as t(owner_id, lesson_id)
           )`,
        [userId, ownerIds, lessonIds]
      );
      await run(
        `insert into public.lesson_folder_items (folder_id, user_id, lesson_owner_id, lesson_id)
         select $1::text, $2::uuid, t.owner_id, t.lesson_id
         from unnest($3::uuid[], $4::text[]) as t(owner_id, lesson_id)`,
        [folderId, userId, ownerIds, lessonIds]
      );
    });
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export async function removeLessonFolderItem(
  userId: string,
  folderId: string,
  item: LessonRef
): Promise<void> {
  try {
    await query(
      `delete from public.lesson_folder_items
       where folder_id = $1::text and user_id = $2::uuid
         and lesson_owner_id = $3::uuid and lesson_id = $4::text`,
      [folderId, userId, item.ownerId, item.lessonId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
}

// ============================================================
// Đoạn văn luyện đọc trong folder (bảng join riêng với bài học)
// ============================================================

/** Kiểm tra folder thuộc về user; dùng để chặn trước khi tốn lượt gọi AI. */
export async function assertOwnLessonFolder(userId: string, folderId: string): Promise<void> {
  let data: { id: string } | null;
  try {
    const rows = await query<{ id: string }>(
      'select id from public.lesson_folders where user_id = $1::uuid and id = $2::text limit 1',
      [userId, folderId]
    );
    data = one(rows);
  } catch (error) {
    throw toApiError(error, 500);
  }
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

  try {
    await withTransaction(async (run) => {
      await run(
        'delete from public.reading_passage_folder_items where user_id = $1::uuid and passage_id = $2::uuid',
        [userId, passageId]
      );
      await run(
        `insert into public.reading_passage_folder_items (user_id, folder_id, passage_id)
         values ($1::uuid, $2::text, $3::uuid)`,
        [userId, folderId, passageId]
      );
    });
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Bỏ một đoạn văn khỏi folder (đoạn văn vẫn giữ nguyên ở lịch sử đoạn văn). */
export async function removeReadingPassageFromFolder(
  userId: string,
  folderId: string,
  passageId: string
): Promise<void> {
  try {
    await query(
      `delete from public.reading_passage_folder_items
       where folder_id = $1::text and user_id = $2::uuid and passage_id = $3::uuid`,
      [folderId, userId, passageId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
}
