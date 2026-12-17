import { ApiError } from '../errors.js';
import {
  attachReadingPassageToFolder,
  assertOwnLessonFolder,
} from '../repositories/folderRepository.js';
import { fetchOwnLessons } from '../repositories/lessonRepository.js';
import {
  fetchQuizAttempts,
  fetchQuizSessionForUser,
  saveQuizSession,
  submitQuizSession,
} from '../repositories/quizRepository.js';
import { saveReadingPassage } from '../repositories/readingRepository.js';
import { QuizSession } from '../types.js';
import { asBody, str } from '../utils/validation.js';
import {
  allowQuizAiGeneration,
  buildMcqQuestions,
  buildQuizPool,
  generateOrderingQuestions,
  gradeQuizQuestions,
  MAX_QUIZ_READING_WORDS,
  parseQuizCount,
  parseQuizMode,
  selectReadingWords,
  toPublicQuizQuestions,
} from './quiz.js';
import {
  allowReadingGeneration,
  generateReadingPassage,
  MIN_READING_ITEMS,
  parseReadingModel,
} from './reading.js';

/** Lượt chưa nộp: chỉ gửi bản câu hỏi đã ẩn đáp án chuẩn cho client. */
function toClientQuizSession(session: QuizSession): QuizSession {
  return { ...session, questions: toPublicQuizQuestions(session.questions) };
}

export async function createQuizSession(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const count = parseQuizCount(body.count);
  const mode = parseQuizMode(body.mode);
  const model = parseReadingModel(body.model) || undefined;

  const pool = buildQuizPool(await fetchOwnLessons(userId));
  if (pool.length < 4) {
    throw new ApiError(
      400,
      'Bạn cần ít nhất 4 từ vựng khác nhau trong các bài của mình để tạo quiz. Hãy thêm từ vào bài học trước.'
    );
  }

  let questions;
  let usedModel = '';
  if (mode === 'mcq') {
    questions = buildMcqQuestions(pool, count);
  } else {
    if (!allowQuizAiGeneration(userId)) {
      throw new ApiError(429, 'Bạn tạo quiz sắp xếp quá nhanh, thử lại sau ít phút.');
    }
    const generated = await generateOrderingQuestions({
      pool,
      requestedCount: count,
      model,
    });
    questions = generated.questions;
    usedModel = generated.model;
  }
  if (questions.length === 0) {
    throw new ApiError(400, 'Không tạo được câu hỏi từ các từ hiện có trong bài của bạn.');
  }

  const session = await saveQuizSession({
    userId,
    mode,
    requestedCount: count,
    questions,
    model: usedModel,
  });
  return {
    session: toClientQuizSession(session),
    model: usedModel,
    poolSize: pool.length,
    questionCount: questions.length,
    requestedCount: count,
  };
}

export async function submitQuiz(userId: string, rawId: unknown, rawBody: unknown) {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Lượt quiz thiếu id.');
  const body = asBody(rawBody);

  const session = await fetchQuizSessionForUser(id, userId);
  if (!session) throw new ApiError(404, 'Không tìm thấy lượt quiz.');
  if (session.submittedAt || session.score !== null) {
    throw new ApiError(400, 'Lượt quiz này đã nộp rồi.');
  }

  // Kích thước kho từ chỉ để ghi vào detail; lỗi đọc lại không chặn việc nộp.
  let poolSize = 0;
  try {
    poolSize = buildQuizPool(await fetchOwnLessons(userId)).length;
  } catch {
    poolSize = 0;
  }

  const graded = gradeQuizQuestions(session.questions, body.answers, poolSize, session.model);
  const updated = await submitQuizSession({
    sessionId: id,
    userId,
    answers: graded.answers,
    score: graded.result.percent,
    detail: graded.result,
  });
  if (!updated) throw new ApiError(400, 'Lượt quiz này đã nộp rồi.');
  return { session: updated, result: graded.result };
}

export function listQuizSessions(userId: string) {
  return fetchQuizAttempts(userId);
}

export async function getQuizSession(userId: string, rawId: unknown) {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Lượt quiz thiếu id.');
  const session = await fetchQuizSessionForUser(id, userId);
  if (!session) throw new ApiError(404, 'Không tìm thấy lượt quiz.');
  return { session: session.submittedAt ? session : toClientQuizSession(session) };
}

/**
 * Đoạn văn dài từ toàn bộ kho từ của user (200–300 chữ Hán, lưu vào reading_passages như luyện đọc cũ).
 * Tạo qua popup "Tạo bài" kèm folderId: validate folder trước khi gọi AI rồi gắn đoạn vào folder.
 * `lessonRefs` tùy chọn: chỉ sinh từ các bài đã chọn (bài của chính user); thiếu/rỗng = tất cả bài như cũ.
 */
export async function generateQuizReadingPassage(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const folderId = str(body.folderId).trim();
  if (folderId) await assertOwnLessonFolder(userId, folderId);
  const lessons = await fetchOwnLessons(userId);
  const rawRefs = Array.isArray(body.lessonRefs) ? body.lessonRefs : [];
  const wanted = new Set<string>();
  for (const raw of rawRefs.slice(0, 200)) {
    if (!raw || typeof raw !== 'object') continue;
    const ref = raw as Record<string, unknown>;
    const ownerId = str(ref.ownerId).trim();
    const lessonId = str(ref.lessonId).trim();
    if (ownerId && lessonId) wanted.add(`${ownerId}:${lessonId}`);
  }
  const selectedLessons = wanted.size
    ? lessons.filter((lesson) => wanted.has(`${userId}:${lesson.id}`))
    : lessons;
  const pool = buildQuizPool(selectedLessons);
  if (pool.length < MIN_READING_ITEMS) {
    throw new ApiError(
      400,
      `Bạn cần ít nhất ${MIN_READING_ITEMS} từ vựng khác nhau trong các bài của mình để tạo đoạn văn. Hãy thêm từ vào bài học trước.`
    );
  }
  if (!allowReadingGeneration(userId)) {
    throw new ApiError(429, 'Bạn tạo đoạn văn quá nhanh, thử lại sau ít phút.');
  }

  const promptWords = selectReadingWords(pool, MAX_QUIZ_READING_WORDS);
  const sourceRefs = selectedLessons
    .filter((lesson) => lesson.kind === 'vocab')
    .map((lesson) => ({
      ownerId: userId,
      lessonId: lesson.id,
      lessonName: lesson.name || '',
    }));
  const generated = await generateReadingPassage({
    words: promptWords,
    // Hậu kiểm phạm vi theo kho của các bài đã chọn, kể cả từ không nằm trong mẫu prompt.
    scopeWords: pool,
    lessonName: !wanted.size
      ? 'Tất cả bài học của tôi'
      : selectedLessons.length === 1
        ? selectedLessons[0].name || 'Bài học đã chọn'
        : 'Các bài học đã chọn',
    model: parseReadingModel(body.model) || undefined,
    longForm: true,
  });
  const passage = await saveReadingPassage({
    userId,
    sourceRefs,
    title: generated.title,
    titleMeaning: generated.titleMeaning,
    sourceWords: promptWords,
    sentences: generated.sentences,
    questions: generated.questions,
  });
  if (folderId) {
    try {
      await attachReadingPassageToFolder(userId, folderId, passage.id, { skipViewCheck: true });
    } catch {
      // Chưa chạy SQL join folder cho đoạn văn: đoạn vẫn được lưu trong DB (xem qua
      // tìm kiếm/tab Luyện đọc/link trực tiếp) — không để lỗi gắn folder làm hỏng
      // lượt sinh đoạn đã thành công.
    }
  }
  return {
    passage,
    model: generated.model,
    poolSize: pool.length,
    usedWordCount: promptWords.length,
  };
}
