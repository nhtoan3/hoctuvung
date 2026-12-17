import { ApiError } from '../errors.js';
import {
  QuizFolder,
  QuizQuestion,
  QuizQuestionType,
  QuizReadingPassage,
  QuizSet,
} from '../types.js';
import { client } from './client.js';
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

function isMissingQuizSetSnapshotError(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = String(error.message || '');
  if (error.code === '42703' || error.code === 'PGRST204') return true;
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

function isMissingTableError(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const message = String(error.message || '');
  return (
    error.code === '42P01' ||
    error.code === '42703' ||
    /quiz_folders|quiz_sets|quiz_set_id|reading_passage/i.test(message) &&
      /does not exist|column|schema cache/i.test(message)
  );
}

async function assertOwnQuizFolder(userId: string, folderId: string): Promise<void> {
  const { data, error } = await client()
    .from('quiz_folders')
    .select('id')
    .eq('user_id', userId)
    .eq('id', folderId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy folder quiz của bạn.');
}

export async function fetchQuizLibrary(
  userId: string
): Promise<{ folders: QuizFolder[]; sets: QuizSet[] }> {
  const { data: folderData, error: folderError } = await client()
    .from('quiz_folders')
    .select('id, user_id, name, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (folderError) {
    if (isMissingTableError(folderError)) throw new ApiError(500, folderError.message);
    throw new ApiError(500, folderError.message);
  }

  const querySets = (columns: string) =>
    client()
      .from('quiz_sets')
      .select(columns)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
  let setResult = await querySets(QUIZ_SET_COLUMNS);
  if (setResult.error && isMissingQuizSetSnapshotError(setResult.error)) {
    // Chưa chạy SQL lưu bộ câu hỏi: vẫn đọc được danh sách cấu hình cũ.
    setResult = await querySets(LEGACY_QUIZ_SET_COLUMNS);
  }
  if (setResult.error) throw new ApiError(500, setResult.error.message);

  return {
    folders: ((folderData || []) as QuizFolderRow[]).map(rowToQuizFolder),
    sets: ((setResult.data || []) as unknown as QuizSetRow[]).map(rowToQuizSet),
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
    const { data, error } = await client()
      .from('quiz_folders')
      .update({ name, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', id)
      .select('id, user_id, name, created_at')
      .maybeSingle();
    if (error) throw new ApiError(500, error.message);
    if (!data) throw new ApiError(404, 'Không tìm thấy folder quiz của bạn.');
    return rowToQuizFolder(data as QuizFolderRow);
  }

  const createdAt = Date.now();
  const newId = `quiz-folder-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  const { data, error } = await client()
    .from('quiz_folders')
    .insert({
      id: newId,
      user_id: userId,
      name,
      created_at: createdAt,
    })
    .select('id, user_id, name, created_at')
    .single();
  if (error) throw new ApiError(500, error.message);
  return rowToQuizFolder(data as QuizFolderRow);
}

export async function deleteQuizFolder(userId: string, folderId: string): Promise<boolean> {
  // Chủ động đưa các bài quiz trong folder về "chưa xếp folder" để không phụ
  // thuộc hành vi FK (và vẫn đúng nếu bảng được tạo thiếu on delete set null).
  const { error: detachError } = await client()
    .from('quiz_sets')
    .update({ folder_id: null, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('folder_id', folderId);
  if (detachError) throw new ApiError(500, detachError.message);

  const { data, error } = await client()
    .from('quiz_folders')
    .delete()
    .eq('user_id', userId)
    .eq('id', folderId)
    .select('id');
  if (error) throw new ApiError(500, error.message);
  return Array.isArray(data) && data.length > 0;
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

  const snapshotPayload: Record<string, unknown> = input.snapshot
    ? {
        questions: input.snapshot.questions,
        reading_passage: input.snapshot.readingPassage,
        generated_model: input.snapshot.generatedModel,
        generated_at: input.snapshot.generatedAt,
        pool_size: input.snapshot.poolSize,
      }
    : {};

  const id = String(input.id || '').trim();
  if (id) {
    const updateSet = (columns: string) =>
      client()
        .from('quiz_sets')
        .update({
          folder_id: folderId || null,
          name,
          types: input.types,
          question_count: input.questionCount,
          model: input.model,
          ...snapshotPayload,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId)
        .eq('id', id)
        .select(columns)
        .maybeSingle();

    let result = await updateSet(QUIZ_SET_COLUMNS);
    if (result.error && isMissingQuizSetSnapshotError(result.error)) {
      if (input.snapshot) throw new ApiError(500, MISSING_SNAPSHOT_COLUMNS_MESSAGE);
      result = await updateSet(LEGACY_QUIZ_SET_COLUMNS);
    }
    const { data, error } = result;
    if (error) throw new ApiError(500, error.message);
    if (!data) throw new ApiError(404, 'Không tìm thấy bài quiz của bạn.');
    return rowToQuizSet(data as unknown as QuizSetRow);
  }

  const createdAt = Date.now();
  const newId = `quiz-set-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  const { data, error } = await client()
    .from('quiz_sets')
    .insert({
      id: newId,
      user_id: userId,
      folder_id: folderId || null,
      name,
      types: input.types,
      question_count: input.questionCount,
      model: input.model,
      ...snapshotPayload,
      created_at: createdAt,
    })
    .select(QUIZ_SET_COLUMNS)
    .single();
  if (error) {
    if (isMissingQuizSetSnapshotError(error)) {
      throw new ApiError(500, MISSING_SNAPSHOT_COLUMNS_MESSAGE);
    }
    throw new ApiError(500, error.message);
  }
  return rowToQuizSet(data as unknown as QuizSetRow);
}

export async function deleteQuizSet(userId: string, setId: string): Promise<boolean> {
  const { data, error } = await client()
    .from('quiz_sets')
    .delete()
    .eq('user_id', userId)
    .eq('id', setId)
    .select('id');
  if (error) throw new ApiError(500, error.message);
  return Array.isArray(data) && data.length > 0;
}

/** Đọc một bài quiz kèm snapshot câu hỏi của chính user; không có trả null. */
export async function fetchQuizSetForUser(
  userId: string,
  setId: string
): Promise<QuizSetWithSnapshot | null> {
  const query = (columns: string) =>
    client()
      .from('quiz_sets')
      .select(columns)
      .eq('user_id', userId)
      .eq('id', setId)
      .maybeSingle();

  let result = await query(QUIZ_SET_COLUMNS);
  if (result.error && isMissingQuizSetSnapshotError(result.error)) {
    result = await query(LEGACY_QUIZ_SET_COLUMNS);
  }
  const { data, error } = result;
  if (error) throw new ApiError(500, error.message);
  return data ? rowToQuizSetWithSnapshot(data as unknown as QuizSetRow) : null;
}

/** Ghi bộ câu hỏi đã soạn vào bài quiz cũ (chưa có snapshot) mà không đổi cấu hình. */
export async function saveQuizSetSnapshot(
  userId: string,
  setId: string,
  snapshot: QuizSetSnapshot
): Promise<void> {
  const { error } = await client()
    .from('quiz_sets')
    .update({
      questions: snapshot.questions,
      reading_passage: snapshot.readingPassage,
      generated_model: snapshot.generatedModel,
      generated_at: snapshot.generatedAt,
      pool_size: snapshot.poolSize,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('id', setId);
  if (error) {
    if (isMissingQuizSetSnapshotError(error)) {
      throw new ApiError(500, MISSING_SNAPSHOT_COLUMNS_MESSAGE);
    }
    throw new ApiError(500, error.message);
  }
}
