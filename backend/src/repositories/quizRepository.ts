import { ApiError } from '../errors.js';
import {
  QuizAttemptSummary,
  QuizDirection,
  QuizGradeResult,
  QuizQuestion,
  QuizReadingPassage,
  QuizSession,
  QuizSessionMode,
  ReadingSentence,
  ReadingSourceWord,
} from '../types.js';
import { client } from './client.js';

// ============================================================
// Quiz tổng hợp (quiz_attempts)
// ============================================================

interface QuizAttemptRow {
  id: string;
  user_id: string;
  mode: string;
  requested_count: number;
  questions: unknown;
  answers: unknown;
  score: number | null;
  detail: unknown;
  model: string;
  created_at: string;
  submitted_at: string | null;
  quiz_set_id?: string | null;
  quiz_set_name?: string | null;
  reading_passage?: unknown;
}

const LEGACY_QUIZ_COLUMNS =
  'id, user_id, mode, requested_count, questions, answers, score, detail, model, created_at, submitted_at';
const QUIZ_COLUMNS = `${LEGACY_QUIZ_COLUMNS}, quiz_set_id, quiz_set_name, reading_passage`;

/** Lỗi do chưa chạy `supabase-quiz-library.sql` (thiếu cột mới/cột cũ chưa có). */
function isMissingLibraryColumnError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  const message = String(error.message || '');
  if (error.code !== '42703' && error.code !== 'PGRST204' && error.code !== '42P01') {
    if (!/column|schema cache/i.test(message)) return false;
  }
  return /quiz_set_id|quiz_set_name|reading_passage/i.test(message) || error.code === '42703';
}

const QUIZ_MODES: readonly QuizSessionMode[] = [
  'mcq',
  'ordering',
  'translation',
  'reading',
  'mixed',
];

function normalizeQuizMode(raw: unknown): QuizSessionMode {
  const mode = typeof raw === 'string' ? raw.trim() : '';
  return (QUIZ_MODES as readonly string[]).includes(mode) ? (mode as QuizSessionMode) : 'mcq';
}

function normalizeQuestionType(raw: unknown): QuizQuestion['type'] {
  return raw === 'ordering' || raw === 'translation' || raw === 'reading'
    ? raw
    : 'mcq';
}

function normalizeQuizStringList(raw: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, maxItems).map((value) => String(value ?? '').trim().slice(0, maxLength));
}

function normalizeReadingSentences(raw: unknown): ReadingSentence[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 40)
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const source = item as Record<string, unknown>;
      const hanzi = String(source.hanzi ?? '').trim().slice(0, 200);
      if (!hanzi) return null;
      return {
        hanzi,
        pinyin: String(source.pinyin ?? '').trim().slice(0, 300),
        meaning: String(source.meaning ?? '').trim().slice(0, 500),
      };
    })
    .filter((item): item is ReadingSentence => item !== null);
}

function normalizeReadingWords(raw: unknown): ReadingSourceWord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 1000)
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const source = item as Record<string, unknown>;
      const hanzi = String(source.hanzi ?? '').trim().slice(0, 200);
      if (!hanzi) return null;
      return {
        hanzi,
        pinyin: String(source.pinyin ?? '').trim().slice(0, 300),
        meaning: String(source.meaning ?? '').trim().slice(0, 500),
      };
    })
    .filter((item): item is ReadingSourceWord => item !== null);
}

/** Số câu tối đa của một lượt/bài quiz (50 câu + 5 câu đọc hiểu cộng thêm). */
export const MAX_QUIZ_QUESTIONS = 60;

export function normalizeQuizReadingPassage(raw: unknown): QuizReadingPassage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const sentences = normalizeReadingSentences(source.sentences);
  if (sentences.length === 0) return null;
  return {
    id: String(source.id ?? '').trim().slice(0, 200),
    title: String(source.title ?? '').trim().slice(0, 300),
    titleMeaning: String(source.titleMeaning ?? '').trim().slice(0, 500),
    sourceWords: normalizeReadingWords(source.sourceWords),
    sentences,
  };
}

export function normalizeQuizQuestions(raw: unknown): QuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const questions: QuizQuestion[] = [];
  for (const [idx, item] of raw.slice(0, MAX_QUIZ_QUESTIONS).entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const source = item as Record<string, unknown>;
    const type = normalizeQuestionType(source.type);
    const id = Number(source.id);
    const question: QuizQuestion = {
      id: Number.isInteger(id) && id > 0 ? id : idx + 1,
      type,
    };
    if (type === 'mcq') {
      question.direction =
        source.direction === 'meaning-to-hanzi'
          ? ('meaning-to-hanzi' satisfies QuizDirection)
          : source.direction === 'hanzi-to-meaning'
            ? ('hanzi-to-meaning' satisfies QuizDirection)
            : undefined;
      question.prompt = String(source.prompt ?? '').trim().slice(0, 500);
      question.promptPinyin = String(source.promptPinyin ?? '').trim().slice(0, 300);
      question.options = normalizeQuizStringList(source.options, 4, 500);
      const correctIndex = Number(source.correctIndex);
      question.correctIndex =
        Number.isInteger(correctIndex) && correctIndex >= 0 ? correctIndex : undefined;
      question.answerHanzi = String(source.answerHanzi ?? '').trim().slice(0, 200);
      question.answerPinyin = String(source.answerPinyin ?? '').trim().slice(0, 300);
      question.answerMeaning = String(source.answerMeaning ?? '').trim().slice(0, 500);
    } else if (type === 'translation') {
      question.direction =
        source.direction === 'meaning-to-hanzi'
          ? ('meaning-to-hanzi' satisfies QuizDirection)
          : 'hanzi-to-meaning';
      question.prompt = String(source.prompt ?? '').trim().slice(0, 500);
      question.promptPinyin = String(source.promptPinyin ?? '').trim().slice(0, 300);
      question.answerHanzi = String(source.answerHanzi ?? '').trim().slice(0, 200);
      question.answerPinyin = String(source.answerPinyin ?? '').trim().slice(0, 300);
      question.answerMeaning = String(source.answerMeaning ?? '').trim().slice(0, 500);
    } else if (type === 'reading') {
      question.prompt = String(source.prompt ?? '').trim().slice(0, 500);
      question.referenceAnswer = String(source.referenceAnswer ?? '').trim().slice(0, 500);
    } else {
      question.sentence = String(source.sentence ?? '').trim().slice(0, 300);
      question.pinyin = String(source.pinyin ?? '').trim().slice(0, 300);
      question.meaning = String(source.meaning ?? '').trim().slice(0, 500);
      question.tokens = normalizeQuizStringList(source.tokens, 10, 50);
      question.pieces = normalizeQuizStringList(source.pieces, 10, 50);
      const target =
        source.targetWord && typeof source.targetWord === 'object' && !Array.isArray(source.targetWord)
          ? (source.targetWord as Record<string, unknown>)
          : null;
      if (target) {
        const hanzi = String(target.hanzi ?? '').trim().slice(0, 200);
        if (hanzi) {
          question.targetWord = {
            hanzi,
            pinyin: String(target.pinyin ?? '').trim().slice(0, 300),
            meaning: String(target.meaning ?? '').trim().slice(0, 500),
          };
        }
      }
    }
    questions.push(question);
  }
  return questions;
}

function normalizeQuizDetail(raw: unknown): QuizGradeResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const detail = raw as Record<string, unknown>;
  if (!Array.isArray(detail.results)) return null;
  return {
    score: Number(detail.score) || 0,
    total: Number(detail.total) || 0,
    percent: Number(detail.percent) || 0,
    results: (detail.results as Record<string, unknown>[]).slice(0, MAX_QUIZ_QUESTIONS).map((item, idx) => {
      const rawAnswer = item.correctAnswer;
      const feedback = String(item.feedback ?? '').trim().slice(0, 500);
      return {
        index: Number.isFinite(Number(item.index)) ? Number(item.index) : idx,
        correct: item.correct === true,
        correctAnswer: Array.isArray(rawAnswer)
          ? normalizeQuizStringList(rawAnswer, 10, 50)
          : typeof rawAnswer === 'number' && Number.isFinite(rawAnswer)
            ? rawAnswer
            : typeof rawAnswer === 'string'
              ? rawAnswer.trim().slice(0, 500)
              : null,
        ...(feedback ? { feedback } : {}),
      };
    }),
    poolSize: Number(detail.poolSize) || 0,
    model: String(detail.model ?? ''),
  };
}

function rowToQuizSession(row: QuizAttemptRow): QuizSession {
  const questions = normalizeQuizQuestions(row.questions);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    mode: normalizeQuizMode(row.mode),
    requestedCount: Number(row.requested_count) || questions.length,
    questionCount: questions.length,
    questions,
    answers: Array.isArray(row.answers) ? (row.answers as unknown[]).slice(0, MAX_QUIZ_QUESTIONS) : null,
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    detail: normalizeQuizDetail(row.detail),
    model: String(row.model || ''),
    ...(row.quiz_set_id ? { quizSetId: String(row.quiz_set_id) } : {}),
    ...(row.quiz_set_name ? { quizSetName: String(row.quiz_set_name) } : {}),
    readingPassage: normalizeQuizReadingPassage(row.reading_passage),
    createdAt: String(row.created_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
  };
}

function rowToQuizSummary(row: QuizAttemptRow): QuizAttemptSummary {
  return {
    id: String(row.id),
    mode: normalizeQuizMode(row.mode),
    requestedCount: Number(row.requested_count) || 0,
    questionCount: Array.isArray(row.questions) ? row.questions.length : 0,
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    model: String(row.model || ''),
    ...(row.quiz_set_id ? { quizSetId: String(row.quiz_set_id) } : {}),
    ...(row.quiz_set_name ? { quizSetName: String(row.quiz_set_name) } : {}),
    createdAt: String(row.created_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
  };
}

/** Lưu lượt quiz vừa sinh ở trạng thái pending (chưa nộp, score = null). */
export async function saveQuizSession(input: {
  userId: string;
  mode: QuizSessionMode;
  requestedCount: number;
  questions: QuizQuestion[];
  model: string;
  quizSetId?: string;
  quizSetName?: string;
  readingPassage?: QuizReadingPassage | null;
}): Promise<QuizSession> {
  const payload: Record<string, unknown> = {
    user_id: input.userId,
    mode: input.mode,
    direction: 'mix',
    requested_count: input.requestedCount,
    questions: input.questions,
    answers: null,
    score: null,
    detail: {},
    model: input.model,
    submitted_at: null,
  };
  if (input.quizSetId) payload.quiz_set_id = input.quizSetId;
  if (input.quizSetName) payload.quiz_set_name = input.quizSetName;
  if (input.readingPassage) payload.reading_passage = input.readingPassage;

  const attemptInsert = (columns: string, body: Record<string, unknown>) =>
    client().from('quiz_attempts').insert(body).select(columns).single();

  let { data, error } = await attemptInsert(QUIZ_COLUMNS, payload);
  if (error && isMissingLibraryColumnError(error)) {
    // Chưa chạy SQL thư viện: vẫn lưu được lượt quiz kiểu cũ.
    const legacyPayload = { ...payload };
    delete legacyPayload.quiz_set_id;
    delete legacyPayload.quiz_set_name;
    delete legacyPayload.reading_passage;
    ({ data, error } = await attemptInsert(LEGACY_QUIZ_COLUMNS, legacyPayload));
  }
  if (error) throw new ApiError(500, error.message);
  return rowToQuizSession(data as unknown as QuizAttemptRow);
}

/** Đọc một lượt quiz của chính user; lượt của người khác trả null (route báo 404). */
export async function fetchQuizSessionForUser(
  sessionId: string,
  userId: string
): Promise<QuizSession | null> {
  const query = (columns: string) =>
    client()
      .from('quiz_attempts')
      .select(columns)
      .eq('id', sessionId)
      .eq('user_id', userId)
      .maybeSingle();

  let { data, error } = await query(QUIZ_COLUMNS);
  if (error && isMissingLibraryColumnError(error)) {
    ({ data, error } = await query(LEGACY_QUIZ_COLUMNS));
  }
  if (error) throw new ApiError(500, error.message);
  return data ? rowToQuizSession(data as unknown as QuizAttemptRow) : null;
}

/** Lịch sử các lượt đã nộp của user (metadata nhẹ, mới nộp trước). */
export async function fetchQuizAttempts(userId: string): Promise<QuizAttemptSummary[]> {
  const query = (columns: string) =>
    client()
      .from('quiz_attempts')
      .select(columns)
      .eq('user_id', userId)
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(50);

  let { data, error } = await query(QUIZ_COLUMNS);
  if (error && isMissingLibraryColumnError(error)) {
    ({ data, error } = await query(LEGACY_QUIZ_COLUMNS));
  }
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as unknown as QuizAttemptRow[]).map(rowToQuizSummary);
}

/**
 * Ghi kết quả nộp bài vào lượt pending. Lượt đã nộp (score không null) không
 * cập nhật được nữa — trả null để route báo lỗi, tránh chấm đè.
 */
export async function submitQuizSession(input: {
  sessionId: string;
  userId: string;
  answers: unknown[];
  score: number;
  detail: QuizGradeResult;
}): Promise<QuizSession | null> {
  const update = (columns: string) =>
    client()
      .from('quiz_attempts')
      .update({
        answers: input.answers,
        score: input.score,
        detail: input.detail,
        submitted_at: new Date().toISOString(),
      })
      .eq('id', input.sessionId)
      .eq('user_id', input.userId)
      .is('score', null)
      .select(columns)
      .maybeSingle();

  let { data, error } = await update(QUIZ_COLUMNS);
  if (error && isMissingLibraryColumnError(error)) {
    ({ data, error } = await update(LEGACY_QUIZ_COLUMNS));
  }
  if (error) throw new ApiError(500, error.message);
  return data ? rowToQuizSession(data as unknown as QuizAttemptRow) : null;
}
