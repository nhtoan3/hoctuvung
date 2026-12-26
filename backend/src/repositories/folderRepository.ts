import { ApiError } from '../errors.js';
import { FolderOrderInput, LessonFolder, LessonRef } from '../types.js';
import { pgErrorCode, one, query, toApiError, withTransaction } from './client.js';
import { fetchReadingPassageForViewer } from './readingRepository.js';

// ============================================================
// Folder lưu trữ bài học (bài của mình + bài được chia sẻ)
// ============================================================

const FOLDER_ORDER_SQL_HINT =
  'Thiếu cột sort_order cho thứ tự widget trong folder. Hãy chạy file supabase-folder-item-order.sql trong Supabase SQL Editor.';

function toFolderError(error: unknown, status = 500): ApiError {
  if (error instanceof ApiError) return error;
  if (pgErrorCode(error) === '42703') return new ApiError(status, FOLDER_ORDER_SQL_HINT);
  return toApiError(error, status);
}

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

interface OrderEntry {
  key: string;
  createdAt: number;
}

/**
 * Chèn các mục mới vào danh sách hiện có theo ngày tạo giảm dần (mới nhất
 * trước), giữ nguyên thứ tự tương đối của các mục cũ. Mục mới cùng ngày tạo
 * với mục cũ được xếp sau mục cũ (ổn định).
 */
function mergeNewByCreatedAt<T extends OrderEntry>(existing: T[], incoming: T[]): T[] {
  const result = [...existing];
  const sorted = [...incoming].sort((a, b) => b.createdAt - a.createdAt);
  for (const entry of sorted) {
    let index = result.findIndex((item) => item.createdAt < entry.createdAt);
    if (index === -1) index = result.length;
    result.splice(index, 0, entry);
  }
  return result;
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
    throw toFolderError(error);
  }
  if (rows.length === 0) return [];

  const folderIds = rows.map((row) => String(row.id));
  let itemRows: LessonFolderItemRow[];
  try {
    itemRows = await query<LessonFolderItemRow>(
      `select folder_id, lesson_owner_id, lesson_id from public.lesson_folder_items
       where folder_id = any($1::text[])
       order by folder_id, sort_order asc, added_at asc, lesson_id asc`,
      [folderIds]
    );
  } catch (error) {
    throw toFolderError(error);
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
  // danh sách folder bài học. Thiếu cột sort_order (chưa chạy
  // supabase-folder-item-order.sql) thì báo lỗi để không âm thầm mất đoạn.
  const passageIdsByFolder = new Map<string, string[]>();
  try {
    const passageRows = await query<{ folder_id: string; passage_id: string }>(
      `select folder_id, passage_id from public.reading_passage_folder_items
       where folder_id = any($1::text[])
       order by folder_id, sort_order asc, added_at asc, passage_id asc`,
      [folderIds]
    );
    for (const row of passageRows) {
      const key = String(row.folder_id);
      const list = passageIdsByFolder.get(key) || [];
      list.push(String(row.passage_id));
      passageIdsByFolder.set(key, list);
    }
  } catch (error) {
    if (pgErrorCode(error) === '42703') throw toFolderError(error);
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
      throw toFolderError(error);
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
    throw toFolderError(error);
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
    throw toFolderError(error);
  }
}

/**
 * Thêm bài vào folder. Mỗi bài chỉ nằm trong một folder của user, nên thao tác
 * này đồng thời "di chuyển" bài khỏi folder cũ nếu có. Thứ tự mục mới được
 * chèn theo `lessons.created_at` (mới tạo trước) và đánh lại `sort_order`.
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

      // Các bài còn lại trong folder đích, theo đúng thứ tự hiện tại.
      const existingRows = await run<{
        lesson_owner_id: string;
        lesson_id: string;
        created_at: string | number | null;
      }>(
        `select i.lesson_owner_id, i.lesson_id, coalesce(l.created_at, 0)::bigint as created_at
         from public.lesson_folder_items i
         left join public.lessons l
           on l.user_id = i.lesson_owner_id and l.id = i.lesson_id
         where i.folder_id = $1::text and i.user_id = $2::uuid
         order by i.sort_order asc, i.added_at asc, i.lesson_id asc`,
        [folderId, userId]
      );

      await run(
        `insert into public.lesson_folder_items (folder_id, user_id, lesson_owner_id, lesson_id)
         select $1::text, $2::uuid, t.owner_id, t.lesson_id
         from unnest($3::uuid[], $4::text[]) as t(owner_id, lesson_id)`,
        [folderId, userId, ownerIds, lessonIds]
      );

      const createdRows = await run<{
        lesson_owner_id: string;
        lesson_id: string;
        created_at: string | number | null;
      }>(
        `select l.user_id::text as lesson_owner_id, l.id as lesson_id, coalesce(l.created_at, 0)::bigint as created_at
         from public.lessons l
         where (l.user_id, l.id) in (
           select owner_id, lesson_id from unnest($1::uuid[], $2::text[]) as t(owner_id, lesson_id)
         )`,
        [ownerIds, lessonIds]
      );
      const createdByKey = new Map<string, number>();
      for (const row of createdRows) {
        createdByKey.set(`${row.lesson_owner_id}:${row.lesson_id}`, Number(row.created_at) || 0);
      }

      const existing = existingRows.map((row) => ({
        key: `${row.lesson_owner_id}:${row.lesson_id}`,
        ownerId: String(row.lesson_owner_id),
        lessonId: String(row.lesson_id),
        createdAt: Number(row.created_at) || 0,
      }));
      const incoming = refs.map((ref) => {
        const key = `${ref.ownerId}:${ref.lessonId}`;
        return {
          key,
          ownerId: ref.ownerId,
          lessonId: ref.lessonId,
          createdAt: createdByKey.get(key) ?? 0,
        };
      });

      const ordered = mergeNewByCreatedAt(existing, incoming);
      if (ordered.length > 0) {
        await run(
          `update public.lesson_folder_items i
           set sort_order = t.ord
           from unnest($2::uuid[], $3::text[], $4::integer[]) as t(owner_id, lesson_id, ord)
           where i.user_id = $1::uuid
             and i.lesson_owner_id = t.owner_id
             and i.lesson_id = t.lesson_id`,
          [
            userId,
            ordered.map((entry) => entry.ownerId),
            ordered.map((entry) => entry.lessonId),
            ordered.map((_, index) => index),
          ]
        );
      }
    });
  } catch (error) {
    throw toFolderError(error);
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
    throw toFolderError(error);
  }
}

/**
 * Lưu thứ tự tự chọn (kéo thả / nút "Sắp xếp theo ngày tạo") cho một folder.
 * Mục gửi lên được xếp trước đúng thứ tự truyền vào; mục còn lại của folder
 * (nếu client gửi thiếu) được giữ ở phía sau theo thứ tự cũ.
 */
export async function updateFolderOrder(
  userId: string,
  folderId: string,
  input: FolderOrderInput
): Promise<void> {
  await assertOwnLessonFolder(userId, folderId);
  if (!input.items && !input.passageIds) return;

  try {
    await withTransaction(async (run) => {
      if (input.items) {
        const existingRows = await run<{ lesson_owner_id: string; lesson_id: string }>(
          `select lesson_owner_id, lesson_id from public.lesson_folder_items
           where folder_id = $1::text and user_id = $2::uuid
           order by sort_order asc, added_at asc, lesson_id asc`,
          [folderId, userId]
        );
        const refByKey = new Map<string, { ownerId: string; lessonId: string }>();
        for (const row of existingRows) {
          const ownerId = String(row.lesson_owner_id);
          const lessonId = String(row.lesson_id);
          refByKey.set(`${ownerId}:${lessonId}`, { ownerId, lessonId });
        }

        const ordered: Array<{ ownerId: string; lessonId: string }> = [];
        const seen = new Set<string>();
        for (const ref of input.items) {
          const key = `${ref.ownerId}:${ref.lessonId}`;
          if (seen.has(key) || !refByKey.has(key)) continue;
          seen.add(key);
          ordered.push(refByKey.get(key)!);
        }
        for (const [key, ref] of refByKey) {
          if (seen.has(key)) continue;
          seen.add(key);
          ordered.push(ref);
        }

        if (ordered.length > 0) {
          await run(
            `update public.lesson_folder_items i
             set sort_order = t.ord
             from unnest($2::uuid[], $3::text[], $4::integer[]) as t(owner_id, lesson_id, ord)
             where i.user_id = $1::uuid
               and i.lesson_owner_id = t.owner_id
               and i.lesson_id = t.lesson_id`,
            [
              userId,
              ordered.map((entry) => entry.ownerId),
              ordered.map((entry) => entry.lessonId),
              ordered.map((_, index) => index),
            ]
          );
        }
      }

      if (input.passageIds) {
        const existingRows = await run<{ passage_id: string }>(
          `select passage_id from public.reading_passage_folder_items
           where folder_id = $1::text and user_id = $2::uuid
           order by sort_order asc, added_at asc, passage_id asc`,
          [folderId, userId]
        );
        const existingIds = new Set(existingRows.map((row) => String(row.passage_id)));
        const orderedIds: string[] = [];
        const seen = new Set<string>();
        for (const id of input.passageIds) {
          if (seen.has(id) || !existingIds.has(id)) continue;
          seen.add(id);
          orderedIds.push(id);
        }
        for (const row of existingRows) {
          const id = String(row.passage_id);
          if (seen.has(id)) continue;
          seen.add(id);
          orderedIds.push(id);
        }

        if (orderedIds.length > 0) {
          await run(
            `update public.reading_passage_folder_items i
             set sort_order = t.ord
             from unnest($2::uuid[], $3::integer[]) as t(passage_id, ord)
             where i.user_id = $1::uuid and i.passage_id = t.passage_id`,
            [userId, orderedIds, orderedIds.map((_, index) => index)]
          );
        }
      }
    });
  } catch (error) {
    throw toFolderError(error);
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
    throw toFolderError(error);
  }
  if (!data) throw new ApiError(404, 'Không tìm thấy folder của bạn.');
}

/**
 * Gắn một đoạn văn vào folder của user. Mỗi đoạn chỉ nằm trong một folder
 * của mỗi user nên thao tác này đồng thời "di chuyển" đoạn khỏi folder cũ.
 * Thứ tự mục mới chèn theo `reading_passages.created_at` (mới tạo trước).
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

      const existingRows = await run<{
        passage_id: string;
        created_at: string | number | null;
      }>(
        `select i.passage_id,
                coalesce(floor(extract(epoch from p.created_at) * 1000), 0)::bigint as created_at
         from public.reading_passage_folder_items i
         left join public.reading_passages p on p.id = i.passage_id
         where i.folder_id = $1::text and i.user_id = $2::uuid
         order by i.sort_order asc, i.added_at asc, i.passage_id asc`,
        [folderId, userId]
      );

      await run(
        `insert into public.reading_passage_folder_items (user_id, folder_id, passage_id)
         values ($1::uuid, $2::text, $3::uuid)`,
        [userId, folderId, passageId]
      );

      const newRows = await run<{ passage_id: string; created_at: string | number | null }>(
        `select p.id as passage_id,
                coalesce(floor(extract(epoch from p.created_at) * 1000), 0)::bigint as created_at
         from public.reading_passages p
         where p.id = $1::uuid`,
        [passageId]
      );
      const newCreatedAt = newRows.length > 0 ? Number(newRows[0].created_at) || 0 : 0;

      const existing = existingRows.map((row) => {
        const id = String(row.passage_id);
        return { key: id, passageId: id, createdAt: Number(row.created_at) || 0 };
      });
      const ordered = mergeNewByCreatedAt(existing, [
        { key: passageId, passageId, createdAt: newCreatedAt },
      ]);

      if (ordered.length > 0) {
        await run(
          `update public.reading_passage_folder_items i
           set sort_order = t.ord
           from unnest($2::uuid[], $3::integer[]) as t(passage_id, ord)
           where i.user_id = $1::uuid and i.passage_id = t.passage_id`,
          [
            userId,
            ordered.map((entry) => entry.passageId),
            ordered.map((_, index) => index),
          ]
        );
      }
    });
  } catch (error) {
    throw toFolderError(error);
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
    throw toFolderError(error);
  }
}
