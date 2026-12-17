import { ApiError } from '../errors.js';
import {
  attachReadingPassageToFolder,
  assertOwnLessonFolder,
} from '../repositories/folderRepository.js';
import { fetchOwnLessons } from '../repositories/lessonRepository.js';
import {
  fetchQuizSetForUser,
  normalizeQuizSetTypes,
  saveQuizSetSnapshot,
} from '../repositories/quizLibraryRepository.js';
import {
  fetchQuizAttempts,
  fetchQuizSessionForUser,
  saveQuizSession,
  submitQuizSession,
} from '../repositories/quizRepository.js';
import { saveReadingPassage } from '../repositories/readingRepository.js';
import {
  Lesson,
  QuizQuestion,
  QuizQuestionType,
  QuizReadingPassage,
  QuizSession,
  QuizSessionMode,
} from '../types.js';
import { asBody, str } from '../utils/validation.js';
import {
  allowQuizAiGeneration,
  allowQuizGrading,
  buildMcqQuestions,
  buildQuizPool,
  buildTranslationQuestions,
  generateOrderingQuestions,
  gradeQuizQuestions,
  parseQuizCount,
  parseQuizMode,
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

const QUIZ_TYPE_ORDER: readonly QuizQuestionType[] = [
  'mcq',
  'ordering',
  'translation',
  'reading',
];

function distributeCount(count: number, types: QuizQuestionType[]): Map<QuizQuestionType, number> {
  const shares = new Map<QuizQuestionType, number>();
  if (types.length === 0) return shares;
  const base = Math.floor(count / types.length);
  const remainder = count % types.length;
  types.forEach((type, index) => {
    shares.set(type, base + (index < remainder ? 1 : 0));
  });
  return shares;
}

/** Sinh 1 đoạn văn đọc hiểu dài + câu hỏi cho bài quiz (lưu vào reading_passages như cũ). */
async function generateQuizReadingPart(
  userId: string,
  lessons: Lesson[],
  pool: ReturnType<typeof buildQuizPool>,
  model?: string
): Promise<{
  readingPassage: QuizReadingPassage;
  questions: QuizQuestion[];
  model: string;
}> {
  if (!allowReadingGeneration(userId)) {
    throw new ApiError(429, 'Bạn tạo quiz quá nhanh, thử lại sau ít phút.');
  }
  // Đưa toàn bộ từ vựng các bài của user vào prompt (không lấy mẫu/cắt bớt).
  const promptWords = pool;
  const sourceRefs = lessons
    .filter((lesson) => lesson.kind === 'vocab')
    .map((lesson) => ({
      ownerId: userId,
      lessonId: lesson.id,
      lessonName: lesson.name || '',
    }));
  const generated = await generateReadingPassage({
    words: promptWords,
    scopeWords: pool,
    lessonName: 'Tất cả bài học của tôi',
    model,
    longForm: true,
  });
  if (generated.questions.length === 0) {
    throw new ApiError(
      502,
      'Không tạo được câu hỏi đọc hiểu cho đoạn văn. Hãy thử lại sau ít phút hoặc chọn model khác.'
    );
  }
  const passage = await saveReadingPassage({
    userId,
    sourceRefs,
    title: generated.title,
    titleMeaning: generated.titleMeaning,
    sourceWords: promptWords,
    sentences: generated.sentences,
    questions: generated.questions,
  });
  const readingPassage: QuizReadingPassage = {
    id: passage.id,
    title: generated.title,
    titleMeaning: generated.titleMeaning,
    sourceWords: promptWords,
    sentences: generated.sentences,
  };
  const questions: QuizQuestion[] = generated.questions.map((item, idx) => ({
    id: idx + 1,
    type: 'reading',
    prompt: item.question,
    referenceAnswer: item.answer,
  }));
  return { readingPassage, questions, model: generated.model };
}

export interface GeneratedQuizContent {
  questions: QuizQuestion[];
  readingPassage: QuizReadingPassage | null;
  model: string;
  poolSize: number;
  mode: QuizSessionMode;
  types: QuizQuestionType[];
  requestedCount: number;
}

/**
 * Soạn toàn bộ câu hỏi cho một cấu hình quiz từ kho từ vựng các bài vocab của
 * chính user (dùng chung cho lúc lưu bài quiz và lúc tạo lượt legacy).
 */
export async function generateQuizContentForUser(
  userId: string,
  input: { types: QuizQuestionType[]; count: number; model?: string }
): Promise<GeneratedQuizContent> {
  const types = QUIZ_TYPE_ORDER.filter((type) => input.types.includes(type));
  if (types.length === 0) {
    throw new ApiError(400, 'Chọn ít nhất một dạng câu hỏi cho bài quiz.');
  }
  const count = input.count;
  const model = parseReadingModel(input.model) || undefined;

  const lessons = await fetchOwnLessons(userId);
  const pool = buildQuizPool(lessons);
  if (pool.length < 4) {
    throw new ApiError(
      400,
      'Bạn cần ít nhất 4 từ vựng khác nhau trong các bài của mình để tạo quiz. Hãy thêm từ vào bài học trước.'
    );
  }

  const nonReadingTypes = types.filter((type) => type !== 'reading');
  const shares = distributeCount(count, nonReadingTypes);

  let questions: QuizQuestion[] = [];
  let usedModel = '';
  let readingPassage: QuizReadingPassage | null = null;

  for (const type of types) {
    if (type === 'mcq') {
      questions.push(...buildMcqQuestions(pool, shares.get('mcq') ?? 0));
    } else if (type === 'translation') {
      questions.push(...buildTranslationQuestions(pool, shares.get('translation') ?? 0));
    } else if (type === 'ordering') {
      if (!allowQuizAiGeneration(userId)) {
        throw new ApiError(429, 'Bạn tạo quiz sắp xếp quá nhanh, thử lại sau ít phút.');
      }
      const generated = await generateOrderingQuestions({
        pool,
        requestedCount: shares.get('ordering') ?? 0,
        model,
      });
      usedModel = usedModel || generated.model;
      questions.push(...generated.questions);
    } else if (type === 'reading') {
      const reading = await generateQuizReadingPart(userId, lessons, pool, model);
      usedModel = usedModel || reading.model;
      readingPassage = reading.readingPassage;
      questions.push(...reading.questions);
    }
  }

  questions = questions.map((question, index) => ({ ...question, id: index + 1 }));
  if (questions.length === 0) {
    throw new ApiError(400, 'Không tạo được câu hỏi từ các từ hiện có trong bài của bạn.');
  }

  const mode: QuizSessionMode = types.length > 1 ? 'mixed' : types[0];
  return {
    questions,
    readingPassage,
    model: usedModel,
    poolSize: pool.length,
    mode,
    types,
    requestedCount: count,
  };
}

export async function createQuizSession(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const quizSetId = str(body.quizSetId).trim();

  // Bài quiz đã lưu sẵn cấu hình: dùng bộ câu hỏi đã soạn trong DB (chỉ soạn
  // bổ sung một lần nếu là bài quiz cũ chưa có snapshot).
  if (quizSetId) {
    const set = await fetchQuizSetForUser(userId, quizSetId);
    if (!set) throw new ApiError(404, 'Không tìm thấy bài quiz của bạn.');

    let questions = set.questions;
    let readingPassage = set.readingPassage;
    let generatedModel = set.generatedModel;
    let poolSize = set.poolSize;
    if (questions.length === 0) {
      const generated = await generateQuizContentForUser(userId, {
        types: set.types,
        count: set.questionCount,
        model: set.model,
      });
      questions = generated.questions;
      readingPassage = generated.readingPassage;
      generatedModel = generated.model;
      poolSize = generated.poolSize;
      await saveQuizSetSnapshot(userId, quizSetId, {
        questions,
        readingPassage,
        generatedModel,
        generatedAt: new Date().toISOString(),
        poolSize,
      });
    }

    const mode: QuizSessionMode = set.types.length > 1 ? 'mixed' : set.types[0];
    const session = await saveQuizSession({
      userId,
      mode,
      requestedCount: set.questionCount,
      questions,
      model: generatedModel,
      quizSetId,
      quizSetName: set.name,
      readingPassage,
    });
    return {
      session: toClientQuizSession(session),
      model: generatedModel,
      poolSize: poolSize || questions.length,
      questionCount: questions.length,
      requestedCount: set.questionCount,
    };
  }

  // Tương thích API cũ: gọi tạo lượt trực tiếp không qua bài quiz đã lưu.
  const count = parseQuizCount(body.count ?? body.questionCount);
  let types: QuizQuestionType[];
  if (body.types !== undefined) {
    types = normalizeQuizSetTypes(body.types);
    if (types.length === 0) {
      throw new ApiError(400, 'Chọn ít nhất một dạng câu hỏi cho bài quiz.');
    }
  } else {
    types = [parseQuizMode(body.mode)];
  }
  const generated = await generateQuizContentForUser(userId, {
    types,
    count,
    model: str(body.model),
  });
  const session = await saveQuizSession({
    userId,
    mode: generated.mode,
    requestedCount: generated.requestedCount,
    questions: generated.questions,
    model: generated.model,
    readingPassage: generated.readingPassage,
  });
  return {
    session: toClientQuizSession(session),
    model: generated.model,
    poolSize: generated.poolSize,
    questionCount: generated.questions.length,
    requestedCount: generated.requestedCount,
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

  const hasAiGrading = session.questions.some(
    (question) => question.type === 'translation' || question.type === 'reading'
  );
  if (hasAiGrading && !allowQuizGrading(userId)) {
    throw new ApiError(429, 'Bạn nộp quiz quá nhanh, thử lại sau ít phút.');
  }

  const graded = await gradeQuizQuestions(
    session.questions,
    body.answers,
    poolSize,
    session.model,
    session.readingPassage
  );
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

  const promptWords = pool;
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
