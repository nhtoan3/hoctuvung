import { ApiError } from '../errors.js';
import {
  QuizFolder,
  QuizQuestion,
  QuizQuestionType,
  QuizReadingPassage,
  QuizSet,
} from '../types.js';
import {
  jsonb,
  one,
  pgErrorMessage,
  pgErrorCode,
  query,
  toApiError,
  withTransaction,
} from './client.js';
import { normalizeQuizQuestions, normalizeQuizReadingPassage } from './quizRepository.js';

// ============================================================
// Thư viện quiz tổng hợp: folder + bài quiz lưu sẵn cấu hình
// ============================================================

interface QuizFolderRow {
  id: string;
  user_id: string;
  name: string;
  created_at: number | string;
}

interface QuizSetRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  types: unknown;
  question_count: number;
  model: string;
  questions?: unknown;
  reading_passage?: unknown;
  generated_model?: string;
  generated_at?: string | null;
  pool_size?: number;
  created_at: number | string;
  updated_at?: string;
}

/** Snapshot câu hỏi đã soạn sẵn của một bài quiz. */
export interface QuizSetSnapshot {
  questions: QuizQuestion[];
  readingPassage: QuizReadingPassage | null;
  generatedModel: string;
  generatedAt: string;
  poolSize: number;
}

/** Bài quiz + snapshot câu hỏi đầy đủ (chỉ dùng nội bộ server, không trả client). */
export interface QuizSetWithSnapshot extends QuizSet {
  questions: QuizQuestion[];
  readingPassage: QuizReadingPassage | null;
  generatedModel: string;
  poolSize: number;
}

const LEGACY_QUIZ_SET_COLUMNS =
  'id, user_id, folder_id, name, types, question_count, model, created_at, updated_at';
const QUIZ_SET_COLUMNS = `${LEGACY_QUIZ_SET_COLUMNS}, questions, reading_passage, generated_model, generated_at, pool_size`;

const MISSING_SNAPSHOT_COLUMNS_MESSAGE =
  'Bảng quiz_sets chưa có cột lưu bộ câu hỏi. Hãy chạy file supabase-quiz-set-questions.sql trong Supabase SQL Editor.';

function isMissingQuizSetSnapshotError(error: unknown): boolean {
  if (!error) return false;
  const code = pgErrorCode(error);
  const message = pgErrorMessage(error);
  if (code === '42703' || code === 'PGRST204') return true;
  return (
    /questions|reading_passage|generated_model|generated_at|pool_size/i.test(message) &&
    /column|schema cache|does not exist/i.test(message)
  );
}

export const QUIZ_SET_TYPES: readonly QuizQuestionType[] = [
  'mcq',
  'ordering',
  'reading',
  'translation',
];

export function normalizeQuizSetTypes(raw: unknown): QuizQuestionType[] {
  const values: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const result: QuizQuestionType[] = [];
  for (const value of values) {
    const type = String(value ?? '').trim() as QuizQuestionType;
    if ((QUIZ_SET_TYPES as readonly string[]).includes(type) && !result.includes(type)) {
      result.push(type);
    }
  }
  return result;
}

function rowToQuizFolder(row: QuizFolderRow): QuizFolder {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

function rowToQuizSet(row: QuizSetRow): QuizSet {
  const types = normalizeQuizSetTypes(row.types);
  const generatedCount = Array.isArray(row.questions) ? row.questions.length : 0;
  return {
    id: String(row.id),
    folderId: row.folder_id ? String(row.folder_id) : null,
    name: String(row.name || ''),
    types: types.length > 0 ? types : ['mcq'],
    questionCount: Number(row.question_count) || 20,
    model: String(row.model || ''),
    hasQuestions: generatedCount > 0,
    generatedQuestionCount: generatedCount,
    ...(row.generated_at ? { generatedAt: String(row.generated_at) } : {}),
    createdAt: Number(row.created_at) || Date.now(),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function rowToQuizSetWithSnapshot(row: QuizSetRow): QuizSetWithSnapshot {
  return {
    ...rowToQuizSet(row),
    questions: normalizeQuizQuestions(row.questions),
    readingPassage: normalizeQuizReadingPassage(row.reading_passage),
    generatedModel: String(row.generated_model || ''),
    poolSize: Number(row.pool_size) || 0,
  };
}

async function assertOwnQuizFolder(userId: string, folderId: string): Promise<void> {
  let data: { id: string } | null;
  try {
    const rows = await query<{ id: string }>(
      'select id from public.quiz_folders where user_id = $1::uuid and id = $2::text limit 1',
      [userId, folderId]
    );
    data = one(rows);
  } catch (error) {
    throw toApiError(error, 500);
  }
  if (!data) throw new ApiError(404, 'Không tìm thấy folder quiz của bạn.');
}

export async function fetchQuizLibrary(
  userId: string
): Promise<{ folders: QuizFolder[]; sets: QuizSet[] }> {
  let folderRows: QuizFolderRow[];
  try {
    folderRows = await query<QuizFolderRow>(
      `select id, user_id, name, created_at from public.quiz_folders
       where user_id = $1::uuid order by created_at asc`,
      [userId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }

  const selectSets = (columns: string) =>
    query<QuizSetRow>(
      `select ${columns} from public.quiz_sets where user_id = $1::uuid order by created_at asc`,
      [userId]
    );

  let setRows: QuizSetRow[];
  try {
    setRows = await selectSets(QUIZ_SET_COLUMNS);
  } catch (error) {
    if (!isMissingQuizSetSnapshotError(error)) throw toApiError(error, 500);
    // Chưa chạy SQL lưu bộ câu hỏi: vẫn đọc được danh sách cấu hình cũ.
    try {
      setRows = await selectSets(LEGACY_QUIZ_SET_COLUMNS);
    } catch (legacyError) {
      throw toApiError(legacyError, 500);
    }
  }

  return {
    folders: folderRows.map(rowToQuizFolder),
    sets: setRows.map(rowToQuizSet),
  };
}

export async function saveQuizFolder(
  userId: string,
  input: { id?: string; name: string }
): Promise<QuizFolder> {
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw new ApiError(400, 'Tên folder quiz không được để trống.');

  const id = String(input.id || '').trim();
  if (id) {
    let data: QuizFolderRow | null;
    try {
      const rows = await query<QuizFolderRow>(
        `update public.quiz_folders set name = $3::text, updated_at = $4::timestamptz
         where user_id = $1::uuid and id = $2::text
         returning id, user_id, name, created_at`,
        [userId, id, name, new Date().toISOString()]
      );
      data = one(rows);
    } catch (error) {
      throw toApiError(error, 500);
    }
    if (!data) throw new ApiError(404, 'Không tìm thấy folder quiz của bạn.');
    return rowToQuizFolder(data);
  }

  const createdAt = Date.now();
  const newId = `quiz-folder-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const rows = await query<QuizFolderRow>(
      `insert into public.quiz_folders (id, user_id, name, created_at)
       values ($1::text, $2::uuid, $3::text, $4::bigint)
       returning id, user_id, name, created_at`,
      [newId, userId, name, createdAt]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được folder quiz.');
    return rowToQuizFolder(row);
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export async function deleteQuizFolder(userId: string, folderId: string): Promise<boolean> {
  try {
    return await withTransaction(async (run) => {
      // Chủ động đưa các bài quiz trong folder về "chưa xếp folder" để không phụ
      // thuộc hành vi FK (và vẫn đúng nếu bảng được tạo thiếu on delete set null).
      await run(
        `update public.quiz_sets set folder_id = null, updated_at = $3::timestamptz
         where user_id = $1::uuid and folder_id = $2::text`,
        [userId, folderId, new Date().toISOString()]
      );
      const rows = await run<{ id: string }>(
        'delete from public.quiz_folders where user_id = $1::uuid and id = $2::text returning id',
        [userId, folderId]
      );
      return rows.length > 0;
    });
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export async function saveQuizSet(
  userId: string,
  input: {
    id?: string;
    folderId?: string | null;
    name: string;
    types: QuizQuestionType[];
    questionCount: number;
    model: string;
    /** Truyền khi cần ghi bộ câu hỏi đã soạn sẵn; bỏ trống để chỉ đổi tên/folder. */
    snapshot?: QuizSetSnapshot;
  }
): Promise<QuizSet> {
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new ApiError(400, 'Tên bài quiz không được để trống.');

  const folderId = input.folderId ? String(input.folderId).trim() : '';
  if (folderId) await assertOwnQuizFolder(userId, folderId);
  const folderValue = folderId || null;

  const id = String(input.id || '').trim();
  if (id) {
    const updateSet = async (returningColumns: string) => {
      const sets = [
        'folder_id = $3::text',
        'name = $4::text',
        'types = $5::jsonb',
        'question_count = $6::int',
        'model = $7::text',
      ];
      const params: unknown[] = [
        userId,
        id,
        folderValue,
        name,
        jsonb(input.types),
        input.questionCount,
        input.model,
      ];
      if (input.snapshot) {
        sets.push(
          'questions = $8::jsonb',
          'reading_passage = $9::jsonb',
          'generated_model = $10::text',
          'generated_at = $11::timestamptz',
          'pool_size = $12::int'
        );
        params.push(
          jsonb(input.snapshot.questions),
          jsonb(input.snapshot.readingPassage),
          input.snapshot.generatedModel,
          input.snapshot.generatedAt,
          input.snapshot.poolSize
        );
      }
      const updatedPlaceholder = `$${params.length + 1}::timestamptz`;
      sets.push(`updated_at = ${updatedPlaceholder}`);
      params.push(new Date().toISOString());

      return query<QuizSetRow>(
        `update public.quiz_sets set ${sets.join(', ')}
         where user_id = $1::uuid and id = $2::text
         returning ${returningColumns}`,
        params
      );
    };

    let rows: QuizSetRow[];
    try {
      rows = await updateSet(QUIZ_SET_COLUMNS);
    } catch (error) {
      if (!isMissingQuizSetSnapshotError(error)) throw toApiError(error, 500);
      if (input.snapshot) {
        throw new ApiError(500, MISSING_SNAPSHOT_COLUMNS_MESSAGE);
      }
      try {
        rows = await updateSet(LEGACY_QUIZ_SET_COLUMNS);
      } catch (legacyError) {
        throw toApiError(legacyError, 500);
      }
    }
    const row = one(rows);
    if (!row) throw new ApiError(404, 'Không tìm thấy bài quiz của bạn.');
    return rowToQuizSet(row);
  }

  const createdAt = Date.now();
  const newId = `quiz-set-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  const insertSet = async () => {
    const cols = [
      'id',
      'user_id',
      'folder_id',
      'name',
      'types',
      'question_count',
      'model',
      'created_at',
    ];
    const casts = ['text', 'uuid', 'text', 'text', 'jsonb', 'int', 'text', 'bigint'];
    const params: unknown[] = [
      newId,
      userId,
      folderValue,
      name,
      jsonb(input.types),
      input.questionCount,
      input.model,
      createdAt,
    ];
    if (input.snapshot) {
      cols.push(
        'questions',
        'reading_passage',
        'generated_model',
        'generated_at',
        'pool_size'
      );
      casts.push('jsonb', 'jsonb', 'text', 'timestamptz', 'int');
      params.push(
        jsonb(input.snapshot.questions),
        jsonb(input.snapshot.readingPassage),
        input.snapshot.generatedModel,
        input.snapshot.generatedAt,
        input.snapshot.poolSize
      );
    }
    const placeholders = cols.map((_, idx) => `$${idx + 1}::${casts[idx]}`);
    return query<QuizSetRow>(
      `insert into public.quiz_sets (${cols.join(', ')})
       values (${placeholders.join(', ')})
       returning ${QUIZ_SET_COLUMNS}`,
      params
    );
  };

  let rows: QuizSetRow[];
  try {
    rows = await insertSet();
  } catch (error) {
    if (isMissingQuizSetSnapshotError(error)) {
      throw new ApiError(500, MISSING_SNAPSHOT_COLUMNS_MESSAGE);
    }
    throw toApiError(error, 500);
  }
  const row = one(rows);
  if (!row) throw new ApiError(500, 'Không lưu được bài quiz.');
  return rowToQuizSet(row);
}

export async function deleteQuizSet(userId: string, setId: string): Promise<boolean> {
  try {
    const rows = await query<{ id: string }>(
      'delete from public.quiz_sets where user_id = $1::uuid and id = $2::text returning id',
      [userId, setId]
    );
    return rows.length > 0;
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Đọc một bài quiz kèm snapshot câu hỏi của chính user; không có trả null. */
export async function fetchQuizSetForUser(
  userId: string,
  setId: string
): Promise<QuizSetWithSnapshot | null> {
  const selectSet = (columns: string) =>
    query<QuizSetRow>(
      `select ${columns} from public.quiz_sets
       where user_id = $1::uuid and id = $2::text limit 1`,
      [userId, setId]
    );

  let rows: QuizSetRow[];
  try {
    rows = await selectSet(QUIZ_SET_COLUMNS);
  } catch (error) {
    if (!isMissingQuizSetSnapshotError(error)) throw toApiError(error, 500);
    try {
      rows = await selectSet(LEGACY_QUIZ_SET_COLUMNS);
    } catch (legacyError) {
      throw toApiError(legacyError, 500);
    }
  }
  const row = one(rows);
  return row ? rowToQuizSetWithSnapshot(row) : null;
}

/** Ghi bộ câu hỏi đã soạn vào bài quiz cũ (chưa có snapshot) mà không đổi cấu hình. */
export async function saveQuizSetSnapshot(
  userId: string,
  setId: string,
  snapshot: QuizSetSnapshot
): Promise<void> {
  try {
    await query(
      `update public.quiz_sets
       set questions = $3::jsonb,
           reading_passage = $4::jsonb,
           generated_model = $5::text,
           generated_at = $6::timestamptz,
           pool_size = $7::int,
           updated_at = $8::timestamptz
       where user_id = $1::uuid and id = $2::text`,
      [
        userId,
        setId,
        jsonb(snapshot.questions),
        jsonb(snapshot.readingPassage),
        snapshot.generatedModel,
        snapshot.generatedAt,
        snapshot.poolSize,
        new Date().toISOString(),
      ]
    );
  } catch (error) {
    if (isMissingQuizSetSnapshotError(error)) {
      throw new ApiError(500, MISSING_SNAPSHOT_COLUMNS_MESSAGE);
    }
    throw toApiError(error, 500);
  }
}
