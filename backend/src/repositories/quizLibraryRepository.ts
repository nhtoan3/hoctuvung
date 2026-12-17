import { ApiError } from '../errors.js';
import { QuizFolder, QuizQuestionType, QuizSet } from '../types.js';
import { client } from './client.js';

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
  created_at: number | string;
  updated_at?: string;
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
  return {
    id: String(row.id),
    folderId: row.folder_id ? String(row.folder_id) : null,
    name: String(row.name || ''),
    types: types.length > 0 ? types : ['mcq'],
    questionCount: Number(row.question_count) || 20,
    model: String(row.model || ''),
    createdAt: Number(row.created_at) || Date.now(),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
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

  const { data: setData, error: setError } = await client()
    .from('quiz_sets')
    .select(
      'id, user_id, folder_id, name, types, question_count, model, created_at, updated_at'
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (setError) throw new ApiError(500, setError.message);

  return {
    folders: ((folderData || []) as QuizFolderRow[]).map(rowToQuizFolder),
    sets: ((setData || []) as QuizSetRow[]).map(rowToQuizSet),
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
  }
): Promise<QuizSet> {
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new ApiError(400, 'Tên bài quiz không được để trống.');

  const folderId = input.folderId ? String(input.folderId).trim() : '';
  if (folderId) await assertOwnQuizFolder(userId, folderId);

  const id = String(input.id || '').trim();
  if (id) {
    const { data, error } = await client()
      .from('quiz_sets')
      .update({
        folder_id: folderId || null,
        name,
        types: input.types,
        question_count: input.questionCount,
        model: input.model,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('id', id)
      .select(
        'id, user_id, folder_id, name, types, question_count, model, created_at, updated_at'
      )
      .maybeSingle();
    if (error) throw new ApiError(500, error.message);
    if (!data) throw new ApiError(404, 'Không tìm thấy bài quiz của bạn.');
    return rowToQuizSet(data as QuizSetRow);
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
      created_at: createdAt,
    })
    .select(
      'id, user_id, folder_id, name, types, question_count, model, created_at, updated_at'
    )
    .single();
  if (error) throw new ApiError(500, error.message);
  return rowToQuizSet(data as QuizSetRow);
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

/** Đọc một bài quiz của chính user; không có trả null. */
export async function fetchQuizSetForUser(
  userId: string,
  setId: string
): Promise<QuizSet | null> {
  const { data, error } = await client()
    .from('quiz_sets')
    .select(
      'id, user_id, folder_id, name, types, question_count, model, created_at, updated_at'
    )
    .eq('user_id', userId)
    .eq('id', setId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  return data ? rowToQuizSet(data as QuizSetRow) : null;
}
