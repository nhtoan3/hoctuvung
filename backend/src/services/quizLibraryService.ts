import { ApiError } from '../errors.js';
import { QuizQuestionType } from '../types.js';
import { asBody, str } from '../utils/validation.js';
import {
  deleteQuizFolder,
  deleteQuizSet,
  fetchQuizLibrary,
  fetchQuizSetForUser,
  normalizeQuizSetTypes,
  saveQuizFolder,
  saveQuizSet,
  type QuizSetSnapshot,
} from '../repositories/quizLibraryRepository.js';
import { parseQuizCount } from './quiz.js';
import { generateQuizContentForUser } from './quizService.js';
import { parseReadingModel } from './reading.js';

export function getQuizLibrary(userId: string) {
  return fetchQuizLibrary(userId);
}

export async function createOrRenameQuizFolder(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const id = str(body.id).trim();
  const name = str(body.name).trim().slice(0, 80);
  if (!name) throw new ApiError(400, 'Tên folder quiz không được để trống.');
  return saveQuizFolder(userId, { id: id || undefined, name });
}

export async function removeQuizFolder(userId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Folder quiz thiếu id.');
  const deleted = await deleteQuizFolder(userId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy folder quiz.');
}

export async function createOrUpdateQuizSet(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const id = str(body.id).trim();
  const name = str(body.name).trim().slice(0, 120);
  if (!name) throw new ApiError(400, 'Tên bài quiz không được để trống.');

  const types: QuizQuestionType[] = normalizeQuizSetTypes(body.types);
  if (types.length === 0) {
    throw new ApiError(400, 'Chọn ít nhất một dạng câu hỏi cho bài quiz.');
  }
  if (types.length > 4) {
    throw new ApiError(400, 'Bài quiz có tối đa 4 dạng câu hỏi.');
  }

  const questionCount = parseQuizCount(body.questionCount);
  const model = parseReadingModel(body.model);
  const rawFolderId = body.folderId;
  const folderId =
    rawFolderId === null || rawFolderId === undefined ? '' : str(rawFolderId).trim();

  const existing = id ? await fetchQuizSetForUser(userId, id) : null;
  if (id && !existing) {
    throw new ApiError(404, 'Không tìm thấy bài quiz của bạn.');
  }

  // Chỉ giữ bộ câu hỏi cũ khi không đổi cấu hình sinh câu hỏi (đổi tên/folder).
  const configUnchanged =
    Boolean(existing) &&
    existing!.questions.length > 0 &&
    existing!.questionCount === questionCount &&
    existing!.model === model &&
    existing!.types.length === types.length &&
    types.every((type) => existing!.types.includes(type));

  let snapshot: QuizSetSnapshot | undefined;
  if (!configUnchanged) {
    const generated = await generateQuizContentForUser(userId, {
      types,
      count: questionCount,
      model,
    });
    snapshot = {
      questions: generated.questions,
      readingPassage: generated.readingPassage,
      generatedModel: generated.model,
      generatedAt: new Date().toISOString(),
      poolSize: generated.poolSize,
    };
  }

  return saveQuizSet(userId, {
    id: id || undefined,
    folderId: folderId || null,
    name,
    types,
    questionCount,
    model,
    ...(snapshot ? { snapshot } : {}),
  });
}

export async function removeQuizSet(userId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Bài quiz thiếu id.');
  const deleted = await deleteQuizSet(userId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy bài quiz.');
}
