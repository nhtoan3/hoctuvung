import { ApiError } from '../errors.js';
import { emptyGrammarDoc, normalizeStoredGrammarDoc } from '../domain/grammarDoc.js';
import {
  DialogueContent,
  DialogueQuestion,
  DialogueQuestionType,
  DialogueTurn,
  Lesson,
  LessonKind,
  LessonRef,
  VocabItem,
  VocabStatus,
} from '../types.js';
import {
  jsonb,
  one,
  query,
  toApiError,
  withTransaction,
} from './client.js';
import { fetchAuthorNames } from './userRepository.js';

// ============================================================
// Lessons
// ============================================================

interface LessonRow {
  user_id: string;
  id: string;
  name: string;
  created_at: number;
  items: unknown;
  is_public: boolean;
  kind?: string | null;
  dialogue?: unknown;
  note_text?: string | null;
  note_doc?: unknown;
}

const DIALOGUE_QUESTION_TYPES: DialogueQuestionType[] = [
  'single_choice',
  'multi_choice',
  'true_false',
  'fill_blank',
  'ordering',
  'short_answer',
];

/** Chuẩn hóa jsonb dialogue đọc từ DB; dữ liệu lỗi được bỏ qua an toàn. */
function normalizeDialogue(raw: unknown): DialogueContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const rawTurns = Array.isArray(source.turns) ? source.turns : [];
  const turns: DialogueTurn[] = rawTurns
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      speaker: String(item.speaker ?? ''),
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      audioUrl: typeof item.audioUrl === 'string' ? item.audioUrl : null,
    }));

  const rawQuestions = Array.isArray(source.questions) ? source.questions : [];
  const questions: DialogueQuestion[] = rawQuestions
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => {
      const type = DIALOGUE_QUESTION_TYPES.includes(item.type as DialogueQuestionType)
        ? (item.type as DialogueQuestionType)
        : 'single_choice';
      const question: DialogueQuestion = {
        id: Number(item.id) || idx + 1,
        type,
        prompt: String(item.prompt ?? ''),
        options: Array.isArray(item.options)
          ? item.options.map((value) => String(value))
          : undefined,
        explanation: typeof item.explanation === 'string' ? item.explanation : undefined,
        rubric: typeof item.rubric === 'string' ? item.rubric : undefined,
        points: Number.isFinite(Number(item.points)) ? Number(item.points) : undefined,
      };
      if (Array.isArray(item.answer)) {
        question.answer = item.answer.map((value) =>
          typeof value === 'number' ? value : String(value)
        ) as number[] | string[];
      } else if (typeof item.answer === 'string') {
        question.answer = item.answer;
      }
      return question;
    });

  return {
    title: typeof source.title === 'string' ? source.title : undefined,
    scenario: typeof source.scenario === 'string' ? source.scenario : undefined,
    level: typeof source.level === 'string' ? source.level : undefined,
    audioUrl: typeof source.audioUrl === 'string' ? source.audioUrl : null,
    turns,
    questions,
  };
}

function normalizeKind(value: unknown): LessonKind {
  if (value === 'dialogue' || value === 'note') return value;
  return 'vocab';
}

function normalizeItems(raw: unknown, resetStatus = false): VocabItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      radicals: String(item.radicals ?? ''),
      status: (resetStatus
        ? 0
        : item.status === 1 || item.status === 2
          ? item.status
          : 0) as VocabStatus,
    }));
}

function rowToLesson(
  row: LessonRow,
  resetStatus = false,
  sharedWith: string[] = [],
  authorName = ''
): Lesson {
  const kind = normalizeKind(row.kind);
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at) || Date.now(),
    items: normalizeItems(row.items, resetStatus),
    kind,
    dialogue: normalizeDialogue(row.dialogue),
    noteText: typeof row.note_text === 'string' ? row.note_text : '',
    noteDoc: kind === 'note' ? normalizeStoredGrammarDoc(row.note_doc) : undefined,
    ownerId: String(row.user_id),
    isPublic: Boolean(row.is_public),
    sharedWith,
    authorName,
  };
}

const LESSON_COLUMNS =
  'user_id, id, name, created_at, items, is_public, kind, dialogue, note_text, note_doc';

/** Map lesson_id -> danh sách user được chia sẻ, cho toàn bộ bài của một chủ. */
async function fetchSharesByOwner(userId: string): Promise<Map<string, string[]>> {
  try {
    const rows = await query<{ lesson_id: string; shared_with: string }>(
      'select lesson_id, shared_with from public.lesson_shares where owner_id = $1::uuid',
      [userId]
    );
    const shares = new Map<string, string[]>();
    for (const row of rows) {
      const key = String(row.lesson_id);
      const list = shares.get(key) || [];
      list.push(String(row.shared_with));
      shares.set(key, list);
    }
    return shares;
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export async function fetchOwnLessons(userId: string): Promise<Lesson[]> {
  let rows: LessonRow[];
  try {
    rows = await query<LessonRow>(
      `select ${LESSON_COLUMNS} from public.lessons where user_id = $1::uuid order by created_at asc`,
      [userId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }

  const shares = await fetchSharesByOwner(userId);
  return rows.map((row) => rowToLesson(row, false, shares.get(String(row.id)) || []));
}

export async function fetchPublicLessons(excludeUserId?: string): Promise<Lesson[]> {
  let rows: LessonRow[];
  try {
    rows = excludeUserId
      ? await query<LessonRow>(
          `select ${LESSON_COLUMNS} from public.lessons where is_public = true and user_id <> $1::uuid order by created_at asc`,
          [excludeUserId]
        )
      : await query<LessonRow>(
          `select ${LESSON_COLUMNS} from public.lessons where is_public = true order by created_at asc`
        );
  } catch (error) {
    throw toApiError(error, 500);
  }

  const authors =
    rows.length > 0 ? await fetchAuthorNames(excludeUserId) : new Map<string, string>();
  // Bài public không được lộ trạng thái học của chủ bài.
  return rows.map((row) => rowToLesson(row, true, [], authors.get(String(row.user_id)) || ''));
}

/** Bài của người khác được chia sẻ riêng cho user này. */
export async function fetchSharedLessons(userId: string): Promise<Lesson[]> {
  let shareRows: { owner_id: string; lesson_id: string }[];
  try {
    shareRows = await query<{ owner_id: string; lesson_id: string }>(
      'select owner_id, lesson_id from public.lesson_shares where shared_with = $1::uuid',
      [userId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }

  if (shareRows.length === 0) return [];

  const pairs = new Set(shareRows.map((row) => `${row.owner_id}:${row.lesson_id}`));
  const ownerIds = [...new Set(shareRows.map((row) => String(row.owner_id)))];

  let rows: LessonRow[];
  try {
    rows = await query<LessonRow>(
      `select ${LESSON_COLUMNS} from public.lessons where user_id = any($1::uuid[]) order by created_at asc`,
      [ownerIds]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }

  const authors = await fetchAuthorNames(userId);
  // Không lộ trạng thái học của chủ bài.
  return rows
    .filter((row) => pairs.has(`${row.user_id}:${row.id}`))
    .map((row) => rowToLesson(row, true, [], authors.get(String(row.user_id)) || ''));
}

/** Lấy một bài học để xem/làm bài nếu người xem có quyền (chủ, public, được chia sẻ). */
export async function fetchLessonForViewer(
  ownerId: string,
  lessonId: string,
  viewerId: string
): Promise<Lesson> {
  let row: LessonRow | null;
  try {
    const rows = await query<LessonRow>(
      `select ${LESSON_COLUMNS} from public.lessons where user_id = $1::uuid and id = $2::text limit 1`,
      [ownerId, lessonId]
    );
    row = one(rows);
  } catch (error) {
    throw toApiError(error, 500);
  }
  if (!row) throw new ApiError(404, 'Không tìm thấy bài học.');

  const isOwner = String(row.user_id) === viewerId;
  if (!isOwner && !row.is_public) {
    let share: { shared_with: string } | null;
    try {
      const shareRows = await query<{ shared_with: string }>(
        `select shared_with from public.lesson_shares
         where owner_id = $1::uuid and lesson_id = $2::text and shared_with = $3::uuid
         limit 1`,
        [ownerId, lessonId, viewerId]
      );
      share = one(shareRows);
    } catch (error) {
      throw toApiError(error, 500);
    }
    if (!share) throw new ApiError(403, 'Bạn không có quyền làm bài học này.');
  }

  return rowToLesson(row, !isOwner);
}

// ============================================================
// Chia sẻ & ghi bài học
// ============================================================

/**
 * Đặt chế độ chia sẻ cho một bài: công khai (mọi người) hoặc danh sách
 * tài khoản cụ thể. Chỉ chủ bài mới gọi được (đã kiểm tra ở route).
 */
export async function updateLessonSharing(
  lessonId: string,
  userId: string,
  isPublic: boolean,
  sharedWith: string[]
): Promise<void> {
  try {
    await withTransaction(async (run) => {
      const found = await run(
        'select id from public.lessons where user_id = $1::uuid and id = $2::text limit 1',
        [userId, lessonId]
      );
      if (!found[0]) throw new ApiError(404, 'Không tìm thấy bài học của bạn.');

      await run(
        `update public.lessons set is_public = $3::boolean, updated_at = $4::timestamptz
         where user_id = $1::uuid and id = $2::text`,
        [userId, lessonId, isPublic, new Date().toISOString()]
      );
      await run(
        'delete from public.lesson_shares where owner_id = $1::uuid and lesson_id = $2::text',
        [userId, lessonId]
      );
      if (isPublic) return;

      const recipients = [...new Set(sharedWith)]
        .map((id) => String(id || '').trim())
        .filter((id) => id !== '' && id !== userId);
      if (recipients.length === 0) return;

      await run(
        `insert into public.lesson_shares (owner_id, lesson_id, shared_with)
         select $1::uuid, $2::text, recipient from unnest($3::uuid[]) as recipient`,
        [userId, lessonId, recipients]
      );
    });
  } catch (error) {
    throw toApiError(error, 500);
  }
}

function lessonToRow(lesson: Lesson, userId: string) {
  const kind = normalizeKind(lesson.kind);
  return {
    user_id: userId,
    id: lesson.id,
    name: lesson.name,
    created_at: lesson.createdAt,
    items: lesson.items,
    kind,
    dialogue: kind === 'dialogue' ? lesson.dialogue ?? null : null,
    note_text: kind === 'note' ? lesson.noteText ?? '' : '',
    note_doc: kind === 'note' ? lesson.noteDoc ?? emptyGrammarDoc() : emptyGrammarDoc(),
    is_public: Boolean(lesson.isPublic),
    updated_at: new Date().toISOString(),
  };
}

const UPSERT_LESSON_SQL = `insert into public.lessons
  (user_id, id, name, created_at, items, kind, dialogue, note_text, note_doc, is_public, updated_at)
values ($1::uuid, $2::text, $3::text, $4::bigint, $5::jsonb, $6::text, $7::jsonb, $8::text, $9::jsonb, $10::boolean, $11::timestamptz)
on conflict (user_id, id) do update set
  name = excluded.name,
  created_at = excluded.created_at,
  items = excluded.items,
  kind = excluded.kind,
  dialogue = excluded.dialogue,
  note_text = excluded.note_text,
  note_doc = excluded.note_doc,
  is_public = excluded.is_public,
  updated_at = excluded.updated_at`;

function lessonRowParams(row: ReturnType<typeof lessonToRow>): unknown[] {
  return [
    row.user_id,
    row.id,
    row.name,
    row.created_at,
    jsonb(row.items),
    row.kind,
    jsonb(row.dialogue),
    row.note_text,
    jsonb(row.note_doc),
    row.is_public,
    row.updated_at,
  ];
}

export async function upsertLesson(lesson: Lesson, userId: string): Promise<void> {
  try {
    await query(UPSERT_LESSON_SQL, lessonRowParams(lessonToRow(lesson, userId)));
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export async function deleteLesson(id: string, userId: string): Promise<void> {
  try {
    await withTransaction(async (run) => {
      await run(
        'delete from public.lesson_shares where owner_id = $1::uuid and lesson_id = $2::text',
        [userId, id]
      );
      await run('delete from public.lessons where user_id = $1::uuid and id = $2::text', [
        userId,
        id,
      ]);
    });
  } catch (error) {
    throw toApiError(error, 500);
  }

  // Dọn tham chiếu trong folder (bỏ qua nếu chưa cài bảng folder).
  try {
    await query(
      `delete from public.lesson_folder_items
       where user_id = $1::uuid and lesson_owner_id = $1::uuid and lesson_id = $2::text`,
      [userId, id]
    );
  } catch {
    // Bảng folder chưa cài: bỏ qua như cũ.
  }
}

export async function syncAllLessons(lessons: Lesson[], userId: string): Promise<void> {
  if (lessons.length === 0) return;
  const rows = lessons.map((lesson) => lessonToRow(lesson, userId));
  const params: unknown[] = [];
  const values: string[] = [];
  rows.forEach((row, idx) => {
    const base = idx * 11;
    values.push(
      `($${base + 1}::uuid, $${base + 2}::text, $${base + 3}::text, $${base + 4}::bigint, ` +
        `$${base + 5}::jsonb, $${base + 6}::text, $${base + 7}::jsonb, $${base + 8}::text, ` +
        `$${base + 9}::jsonb, $${base + 10}::boolean, $${base + 11}::timestamptz)`
    );
    params.push(...lessonRowParams(row));
  });
  const sql = `insert into public.lessons
  (user_id, id, name, created_at, items, kind, dialogue, note_text, note_doc, is_public, updated_at)
values ${values.join(', ')}
on conflict (user_id, id) do update set
  name = excluded.name,
  created_at = excluded.created_at,
  items = excluded.items,
  kind = excluded.kind,
  dialogue = excluded.dialogue,
  note_text = excluded.note_text,
  note_doc = excluded.note_doc,
  is_public = excluded.is_public,
  updated_at = excluded.updated_at`;
  try {
    await query(sql, params);
  } catch (error) {
    throw toApiError(error, 500);
  }
}
