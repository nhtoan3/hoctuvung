import { gradeQuestions } from '../domain/grading.js';
import { ApiError } from '../errors.js';
import { fetchDialogueAttempts, saveDialogueAttempt } from '../repositories/dialogueRepository.js';
import { fetchLessonForViewer } from '../repositories/lessonRepository.js';
import { AttemptResult } from '../types.js';
import { asBody, str } from '../utils/validation.js';
import { translateLines } from './translate.js';

export async function submitDialogueAttempt(userId: string, rawLessonId: unknown, rawBody: unknown) {
  const lessonId = str(rawLessonId).trim();
  const body = asBody(rawBody);
  const ownerId = str(body.ownerId).trim();
  if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
  if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

  const answers = Array.isArray(body.answers) ? body.answers : [];
  const lesson = await fetchLessonForViewer(ownerId, lessonId, userId);
  if (lesson.kind !== 'dialogue' || !lesson.dialogue) {
    throw new ApiError(400, 'Bài học này không phải bài hội thoại.');
  }

  const result = gradeQuestions(lesson.dialogue.questions || [], answers);
  const attempt = await saveDialogueAttempt({
    userId,
    ownerId,
    lessonId,
    kind: 'questions',
    score: result.percent,
    payload: { answers },
    detail: result,
  });

  return { result, attempt };
}

export async function listDialogueAttempts(
  userId: string,
  rawLessonId: unknown,
  rawOwnerId: unknown,
  rawKind: unknown
) {
  const lessonId = str(rawLessonId).trim();
  const ownerId = str(rawOwnerId).trim();
  const kind = rawKind === 'pronunciation' ? 'pronunciation' : 'questions';
  if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
  if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

  return fetchDialogueAttempts(userId, ownerId, lessonId, kind);
}

export async function translateDialogue(rawTexts: unknown): Promise<string[]> {
  return translateLines(rawTexts);
}

// Giữ import kiểu AttemptResult cho tài liệu hoá kiểu trả về của service.
export type DialogueAttemptResult = AttemptResult;
