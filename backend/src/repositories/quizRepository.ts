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
import {
  jsonb,
  one,
  pgErrorMessage,
  pgErrorCode,
  query,
  toApiError,
} from './client.js';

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
function isMissingLibraryColumnError(error: unknown): boolean {
  if (!error) return false;
  const code = pgErrorCode(error);
  const message = pgErrorMessage(error);
  if (code !== '42703' && code !== 'PGRST204' && code !== '42P01') {
    if (!/column|schema cache/i.test(message)) return false;
  }
  return /quiz_set_id|quiz_set_name|reading_passage/i.test(message) || code === '42703';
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
  const insertAttempt = async (columns: string, includeLibraryColumns: boolean) => {
    const cols = [
      'user_id',
      'mode',
      'direction',
      'requested_count',
      'questions',
      'answers',
      'score',
      'detail',
      'model',
      'submitted_at',
    ];
    const casts: (string | null)[] = [
      'uuid',
      'text',
      'text',
      'int',
      'jsonb',
      'jsonb',
      'numeric',
      null,
      'text',
      'timestamptz',
    ];
    const params: unknown[] = [
      input.userId,
      input.mode,
      'mix',
      input.requestedCount,
      jsonb(input.questions),
      null,
      null,
      jsonb({}),
      input.model,
      null,
    ];
    const push = (col: string, cast: string | null, value: unknown) => {
      cols.push(col);
      casts.push(cast);
      params.push(value);
    };
    if (includeLibraryColumns) {
      if (input.quizSetId) push('quiz_set_id', 'text', input.quizSetId);
      if (input.quizSetName) push('quiz_set_name', 'text', input.quizSetName);
      if (input.readingPassage) push('reading_passage', 'jsonb', jsonb(input.readingPassage));
    }
    const placeholders = cols.map((_, idx) => {
      const cast = casts[idx];
      return `$${idx + 1}${cast ? `::${cast}` : ''}`;
    });
    return query<QuizAttemptRow>(
      `insert into public.quiz_attempts (${cols.join(', ')})
       values (${placeholders.join(', ')})
       returning ${columns}`,
      params
    );
  };

  let rows: QuizAttemptRow[];
  try {
    rows = await insertAttempt(QUIZ_COLUMNS, true);
  } catch (error) {
    if (!isMissingLibraryColumnError(error)) throw toApiError(error, 500);
    // Chưa chạy SQL thư viện: vẫn lưu được lượt quiz kiểu cũ.
    try {
      rows = await insertAttempt(LEGACY_QUIZ_COLUMNS, false);
    } catch (legacyError) {
      throw toApiError(legacyError, 500);
    }
  }
  const row = one(rows);
  if (!row) throw new ApiError(500, 'Không lưu được lượt quiz.');
  return rowToQuizSession(row);
}

/** Đọc một lượt quiz của chính user; lượt của người khác trả null (route báo 404). */
export async function fetchQuizSessionForUser(
  sessionId: string,
  userId: string
): Promise<QuizSession | null> {
  const selectAttempt = (columns: string) =>
    query<QuizAttemptRow>(
      `select ${columns} from public.quiz_attempts
       where id = $1::uuid and user_id = $2::uuid limit 1`,
      [sessionId, userId]
    );

  let rows: QuizAttemptRow[];
  try {
    rows = await selectAttempt(QUIZ_COLUMNS);
  } catch (error) {
    if (!isMissingLibraryColumnError(error)) throw toApiError(error, 500);
    try {
      rows = await selectAttempt(LEGACY_QUIZ_COLUMNS);
    } catch (legacyError) {
      throw toApiError(legacyError, 500);
    }
  }
  const row = one(rows);
  return row ? rowToQuizSession(row) : null;
}

/** Lịch sử các lượt đã nộp của user (metadata nhẹ, mới nộp trước). */
export async function fetchQuizAttempts(userId: string): Promise<QuizAttemptSummary[]> {
  const selectAttempts = (columns: string) =>
    query<QuizAttemptRow>(
      `select ${columns} from public.quiz_attempts
       where user_id = $1::uuid and submitted_at is not null
       order by submitted_at desc limit 50`,
      [userId]
    );

  let rows: QuizAttemptRow[];
  try {
    rows = await selectAttempts(QUIZ_COLUMNS);
  } catch (error) {
    if (!isMissingLibraryColumnError(error)) throw toApiError(error, 500);
    try {
      rows = await selectAttempts(LEGACY_QUIZ_COLUMNS);
    } catch (legacyError) {
      throw toApiError(legacyError, 500);
    }
  }
  return rows.map(rowToQuizSummary);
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
  const updateAttempt = (columns: string) =>
    query<QuizAttemptRow>(
      `update public.quiz_attempts
       set answers = $3::jsonb, score = $4::numeric, detail = $5::jsonb, submitted_at = $6::timestamptz
       where id = $1::uuid and user_id = $2::uuid and score is null
       returning ${columns}`,
      [
        input.sessionId,
        input.userId,
        jsonb(input.answers),
        input.score,
        jsonb(input.detail),
        new Date().toISOString(),
      ]
    );

  let rows: QuizAttemptRow[];
  try {
    rows = await updateAttempt(QUIZ_COLUMNS);
  } catch (error) {
    if (!isMissingLibraryColumnError(error)) throw toApiError(error, 500);
    try {
      rows = await updateAttempt(LEGACY_QUIZ_COLUMNS);
    } catch (legacyError) {
      throw toApiError(legacyError, 500);
    }
  }
  const row = one(rows);
  return row ? rowToQuizSession(row) : null;
}
