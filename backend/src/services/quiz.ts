import { ApiError } from '../errors.js';
import {
  buildAllowedReadingChars,
  callGeminiText,
  findOutOfScopeChars,
} from './reading.js';
import {
  Lesson,
  QuizDirection,
  QuizGradeResult,
  QuizQuestion,
  QuizSessionMode,
  QuizTargetWord,
} from '../types.js';

/** Số câu được chọn cho một lượt quiz tổng hợp. */
export const QUIZ_COUNTS = [20, 30, 50] as const;
/** Số từ tối đa đưa vào prompt khi sinh đoạn văn dài từ toàn bộ kho của user. */
export const MAX_QUIZ_READING_WORDS = 300;

/** Số câu sắp xếp AI biên trong một lần gọi Gemini. */
const ORDERING_BATCH_SIZE = 10;
/** Số miếng ghép tối thiểu / tối đa của một câu sắp xếp. */
const MIN_TOKENS = 3;
const MAX_TOKENS = 7;

const RATE_WINDOW_MS = 10 * 60 * 1000;
const QUIZ_AI_MAX_PER_WINDOW = 6;

/** userId -> các mốc thời gian tạo lượt sắp xếp (AI) gần đây. */
const quizAiLog = new Map<string, number[]>();

/** Cho phép tối đa 6 lượt quiz sắp xếp bằng AI / 10 phút / tài khoản. */
export function allowQuizAiGeneration(userId: string): boolean {
  const now = Date.now();
  const recent = (quizAiLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= QUIZ_AI_MAX_PER_WINDOW) {
    quizAiLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  quizAiLog.set(userId, recent);

  if (quizAiLog.size > 500) {
    for (const [key, times] of quizAiLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) quizAiLog.delete(key);
    }
  }
  return true;
}

export function parseQuizCount(raw: unknown): number {
  const count = Number(raw);
  if (!(QUIZ_COUNTS as readonly number[]).includes(count)) {
    throw new ApiError(400, 'Số câu quiz phải là 20, 30 hoặc 50.');
  }
  return count;
}

export function parseQuizMode(raw: unknown): QuizSessionMode {
  const mode = typeof raw === 'string' ? raw.trim() : '';
  if (mode !== 'mcq' && mode !== 'ordering') {
    throw new ApiError(400, 'Hình thức quiz phải là trắc nghiệm hoặc sắp xếp câu.');
  }
  return mode;
}

/** Một từ trong kho dùng để sinh quiz (đã dedupe theo hanzi). */
export interface QuizPoolWord {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Khoá nghĩa đã chuẩn hoá (bỏ ngoặc chú thích) để tránh hai lựa chọn cùng nghĩa. */
function normalizeMeaningKey(value: string): string {
  return value.replace(/\([^)]*\)/g, '').trim().toLowerCase();
}

/**
 * Gom kho từ từ các bài của chính user: chỉ bài từ vựng (bỏ bài hội thoại),
 * bỏ từ thiếu chữ Hán/nghĩa, dedupe theo hanzi đã trim (giữ bản đầu).
 */
export function buildQuizPool(lessons: Lesson[]): QuizPoolWord[] {
  const seen = new Set<string>();
  const pool: QuizPoolWord[] = [];
  for (const lesson of lessons) {
    if (lesson.kind !== 'vocab' && lesson.kind !== undefined) continue;
    for (const item of lesson.items || []) {
      const hanzi = String(item.hanzi ?? '').trim();
      const meaning = String(item.meaning ?? '').trim();
      if (!hanzi || !meaning || seen.has(hanzi)) continue;
      seen.add(hanzi);
      pool.push({ hanzi, pinyin: String(item.pinyin ?? '').trim(), meaning });
    }
  }
  return pool;
}

/**
 * Chọn tối đa `limit` từ cho prompt sinh đoạn văn: kho không vượt limit thì
 * lấy tất cả; lớn hơn thì chọn đều khắp kho theo bước nhảy để phủ nhiều bài
 * thay vì chỉ lấy các từ đầu danh sách.
 */
export function selectReadingWords(pool: QuizPoolWord[], limit: number): QuizPoolWord[] {
  if (limit <= 0) return [];
  if (pool.length <= limit) return [...pool];
  const step = pool.length / limit;
  const result: QuizPoolWord[] = [];
  for (let index = 0; index < limit; index += 1) {
    result.push(pool[Math.floor(index * step)]);
  }
  return result;
}

function displayValue(word: QuizPoolWord, direction: QuizDirection): string {
  return direction === 'hanzi-to-meaning' ? word.meaning : word.hanzi;
}

function displayKey(word: QuizPoolWord, direction: QuizDirection): string {
  return direction === 'hanzi-to-meaning'
    ? normalizeMeaningKey(word.meaning)
    : word.hanzi;
}

/**
 * Sinh câu trắc nghiệm 4 lựa chọn bằng cách lấy mẫu nhiễu từ chính kho từ:
 * đáp án và ba lựa chọn sai đều là từ thật của user nên không bịa nghĩa.
 * Hai hướng xen kẽ nhau trong cùng lượt. Số câu thực tế không vượt quá
 * số từ khác nhau trong kho (thiếu từ thì giảm, caller báo lại cho user).
 */
export function buildMcqQuestions(
  pool: QuizPoolWord[],
  requestedCount: number
): QuizQuestion[] {
  if (new Set(pool.map((word) => normalizeMeaningKey(word.meaning))).size < 4) {
    throw new ApiError(
      400,
      'Bạn cần ít nhất 4 từ có nghĩa khác nhau trong các bài của mình để tạo quiz trắc nghiệm.'
    );
  }

  const targets = shuffle(pool).slice(0, Math.min(requestedCount, pool.length));
  const baseDirections: QuizDirection[] = targets.map((_, idx) =>
    idx % 2 === 0 ? 'hanzi-to-meaning' : 'meaning-to-hanzi'
  );
  const directions = shuffle(baseDirections);
  const questions: QuizQuestion[] = [];

  for (let idx = 0; idx < targets.length; idx += 1) {
    const target = targets[idx];
    const direction = directions[idx];
    const correctKey = displayKey(target, direction);

    const seenKeys = new Set([correctKey]);
    const distractors: string[] = [];
    for (const candidate of shuffle(pool)) {
      if (candidate.hanzi === target.hanzi) continue;
      const key = displayKey(candidate, direction);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      distractors.push(displayValue(candidate, direction));
      if (distractors.length === 3) break;
    }
    if (distractors.length < 3) continue;

    const optionRows = shuffle([
      { value: displayValue(target, direction), correct: true },
      ...distractors.map((value) => ({ value, correct: false })),
    ]);

    questions.push({
      id: questions.length + 1,
      type: 'mcq',
      direction,
      prompt: direction === 'hanzi-to-meaning' ? target.hanzi : target.meaning,
      promptPinyin: direction === 'hanzi-to-meaning' ? target.pinyin : undefined,
      options: optionRows.map((row) => row.value),
      correctIndex: optionRows.findIndex((row) => row.correct),
      answerHanzi: target.hanzi,
      answerPinyin: target.pinyin,
      answerMeaning: target.meaning,
    });
  }
  return questions;
}

function clamp(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

/** Bỏ khoảng trắng/dấu câu/ký hiệu để khớp câu với các miếng ghép nối lại. */
function normalizeForJoin(value: string): string {
  return value.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
}

function chineseCharCount(value: string): number {
  return [...value].filter((char) => /[\u3400-\u9fff]/.test(char)).length;
}

/** Xáo các miếng ghép sao cho thứ tự hiển thị khác thứ tự đúng (nếu xáo được). */
function shuffledPieces(tokens: string[]): string[] {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidate = shuffle(tokens);
    if (candidate.join('\u0001') !== tokens.join('\u0001')) return candidate;
  }
  return [...tokens];
}

interface ParsedOrderingItem {
  targetWord: QuizTargetWord;
  sentence: string;
  pinyin: string;
  meaning: string;
  tokens: string[];
}

/**
 * Kiểm tra một lô câu AI biên: câu chứa nguyên từ đích, các miếng ghép nối lại
 * đúng bằng câu, số miếng 3–7 và mọi chữ Hán đều nằm trong phạm vi đã học
 * (toàn bộ kho từ của user + từ ngữ pháp tối thiểu, dùng chung với luyện đọc).
 */
function parseOrderingBatch(
  rawText: string,
  targets: QuizPoolWord[],
  allowedChars: Set<string>
): { valid: ParsedOrderingItem[]; offenders: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: [], offenders: [] };
  }
  const record = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<
    string,
    unknown
  >;
  const items: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record.items)
      ? record.items
      : [];

  const valid: ParsedOrderingItem[] = [];
  const usedTargets = new Set<string>();
  const offenders: string[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    const hanzi = clamp(item.hanzi, 200);
    if (!hanzi) continue;

    const declaredTarget = clamp(item.target, 100);
    const target =
      targets.find((word) => word.hanzi === declaredTarget) ||
      targets.find(
        (word) => !usedTargets.has(word.hanzi) && hanzi.includes(word.hanzi)
      );
    if (!target || usedTargets.has(target.hanzi)) continue;
    if (!hanzi.includes(target.hanzi)) continue;

    const tokens = (Array.isArray(item.tokens) ? item.tokens : [])
      .map((value) => clamp(value, 50))
      .filter(Boolean)
      .slice(0, MAX_TOKENS + 2);
    if (tokens.length < MIN_TOKENS || tokens.length > MAX_TOKENS) continue;
    if (normalizeForJoin(tokens.join('')) !== normalizeForJoin(hanzi)) continue;

    const charCount = chineseCharCount(hanzi);
    if (charCount < 6 || charCount > 24) continue;

    const outOfScope = findOutOfScopeChars(hanzi, allowedChars);
    if (outOfScope.length > 0) {
      for (const char of outOfScope) {
        if (!offenders.includes(char)) offenders.push(char);
      }
      continue;
    }

    usedTargets.add(target.hanzi);
    valid.push({
      targetWord: { hanzi: target.hanzi, pinyin: target.pinyin, meaning: target.meaning },
      sentence: hanzi,
      pinyin: clamp(item.pinyin, 300),
      meaning: clamp(item.meaning, 500),
      tokens,
    });
  }
  return { valid, offenders };
}

function buildOrderingPrompt(targets: QuizPoolWord[], offenders: string[]): string {
  const lines = [
    'Bạn là giáo viên tiếng Trung soạn bài tập sắp xếp câu cho người Việt.',
    'Với MỖI từ đích dưới đây, hãy viết đúng MỘT câu tiếng Trung tự nhiên (6–20 chữ Hán) có chứa NGUYÊN VĂN từ đích đó.',
    '- Các từ nội dung khác trong câu chỉ được là các từ đích đã liệt kê; được thêm từ ngữ pháp tối thiểu để nối câu (ví dụ: 我、我们、的、了、在、是、不、没有、很、也、都、还、就、和、跟、从、到、对、给、把、被、让、用、因为、所以、但是、如果、那么、然后、已经、正在、会、能、可以、应该、要、想、请、个、只、本、张、里、外、上下、前后、一起). Không thêm danh từ/động từ/tính từ/địa danh/tên riêng mới ngoài danh sách.',
    '- Nếu không diễn đạt được thì viết câu ngắn đơn giản chỉ với từ đích + từ ngữ pháp, không được bịa từ mới.',
    '- Tách câu thành 3–7 miếng ghép theo từ/cụm từ tự nhiên (trường `tokens`), KHÔNG tách từng chữ đơn lẻ; nối các miếng lại phải đúng bằng câu (không thêm/bớt chữ, bỏ dấu chấm cuối câu). Tránh hai miếng giống hệt nhau trong cùng câu.',
    '- Field `meaning` là bản dịch tiếng Việt của cả câu. `target` phải là chữ Hán nguyên văn của từ đích.',
    ...(offenders.length > 0
      ? [
          `- Lưu ý: lần sinh trước có các chữ ngoài phạm vi từ vựng: ${offenders.join('')}. Lần này tuyệt đối không dùng các chữ đó.`,
        ]
      : []),
    '',
    'Các từ đích:',
    ...targets.map(
      (word, idx) =>
        `${idx + 1}. ${word.hanzi}${word.pinyin ? ` (${word.pinyin})` : ''} — ${word.meaning}`
    ),
    '',
    'Chỉ trả JSON đúng định dạng: {"items":[{"target":"...","hanzi":"...","pinyin":"...","meaning":"...","tokens":["..."]}]}',
  ];
  return lines.join('\n');
}

/**
 * Dùng AI biên câu sắp xếp quanh các từ đích lấy mẫu từ kho của user.
 * Sinh theo lô 10 câu; lô vi phạm phạm vi từ vựng thì sinh lại các câu còn
 * thiếu một lần kèm danh sách chữ ngoài phạm vi, vẫn vi phạm thì bỏ câu đó.
 * Chỉ lỗi cứng khi số câu hợp lệ dưới một nửa số câu yêu cầu.
 */
export async function generateOrderingQuestions(input: {
  pool: QuizPoolWord[];
  requestedCount: number;
  model?: string;
}): Promise<{ questions: QuizQuestion[]; model: string }> {
  const targets = shuffle(input.pool).slice(
    0,
    Math.min(input.requestedCount, input.pool.length)
  );
  const allowedChars = buildAllowedReadingChars(input.pool);
  const byTarget = new Map<string, ParsedOrderingItem>();
  let usedModel = '';

  for (let start = 0; start < targets.length; start += ORDERING_BATCH_SIZE) {
    let pending = targets.slice(start, start + ORDERING_BATCH_SIZE);
    let offenders: string[] = [];

    for (let attempt = 0; attempt < 2 && pending.length > 0; attempt += 1) {
      let raw = '';
      try {
        const result = await callGeminiText({
          prompt: buildOrderingPrompt(pending, offenders),
          model: input.model,
          temperature: attempt === 0 ? 0.7 : 0.5,
          maxOutputTokens: 4096,
          deadlineMs: 60000,
          failureLabel: 'Không biên được câu sắp xếp',
        });
        raw = result.raw;
        usedModel = result.model;
      } catch (error) {
        // Thiếu API key (503) thì dừng ngay; lỗi một lô (502) thì bỏ lô đó.
        if (error instanceof ApiError && error.status === 503) throw error;
        break;
      }

      const parsed = parseOrderingBatch(raw, pending, allowedChars);
      for (const item of parsed.valid) byTarget.set(item.targetWord.hanzi, item);
      offenders = parsed.offenders;
      pending = pending.filter((word) => !byTarget.has(word.hanzi));
    }
  }

  const validItems = targets
    .map((word) => byTarget.get(word.hanzi))
    .filter((item): item is ParsedOrderingItem => Boolean(item));

  if (validItems.length < Math.ceil(targets.length * 0.5)) {
    throw new ApiError(
      502,
      'Không biên được đủ câu sắp xếp từ các từ của bạn. Hãy thử lại sau ít phút, chọn model khác, hoặc giảm số câu.'
    );
  }

  const questions: QuizQuestion[] = validItems.map((item, idx) => ({
    id: idx + 1,
    type: 'ordering',
    sentence: item.sentence,
    pinyin: item.pinyin,
    meaning: item.meaning,
    tokens: item.tokens,
    pieces: shuffledPieces(item.tokens),
    targetWord: item.targetWord,
  }));
  return { questions, model: usedModel };
}

/** Bản snapshot gửi cho client khi lượt chưa nộp: ẩn mọi đáp án chuẩn. */
export function toPublicQuizQuestions(questions: QuizQuestion[]): QuizQuestion[] {
  return questions.map((question) => {
    if (question.type === 'mcq') {
      return {
        id: question.id,
        type: question.type,
        direction: question.direction,
        prompt: question.prompt,
        promptPinyin: question.promptPinyin,
        options: question.options,
      };
    }
    return {
      id: question.id,
      type: question.type,
      meaning: question.meaning,
      pieces: question.pieces,
      targetWord: question.targetWord,
    };
  });
}

function sameTokenSequence(actual: string[], expected: string[]): boolean {
  return (
    actual.length === expected.length &&
    actual.every((value, idx) => normalizeForJoin(value) === normalizeForJoin(expected[idx]))
  );
}

/**
 * Chấm một lượt quiz từ snapshot trong DB (không tin dữ liệu client gửi):
 * MCQ so index đã chọn với đáp án chuẩn; sắp xếp so chuỗi miếng ghép.
 * Câu bỏ trống tính sai. Trả mảng answers đã chuẩn hoá để lưu cùng detail.
 */
export function gradeQuizQuestions(
  questions: QuizQuestion[],
  rawAnswers: unknown,
  poolSize: number,
  model: string
): { answers: unknown[]; result: QuizGradeResult } {
  const input = Array.isArray(rawAnswers) ? rawAnswers : [];
  const answers: unknown[] = [];
  const results = questions.map((question, index) => {
    const value = input[index];

    if (question.type === 'mcq') {
      const actual = typeof value === 'number' ? value : Number(value);
      const chosen = Number.isInteger(actual) ? actual : null;
      answers.push(chosen);
      return {
        index,
        correct: chosen !== null && chosen === question.correctIndex,
        correctAnswer: question.correctIndex ?? null,
      };
    }

    const actualTokens = Array.isArray(value)
      ? value.map((item) => String(item ?? '')).slice(0, MAX_TOKENS + 2)
      : [];
    answers.push(actualTokens);
    const expected = question.tokens || [];
    return {
      index,
      correct: expected.length > 0 && sameTokenSequence(actualTokens, expected),
      correctAnswer: expected.length > 0 ? expected : null,
    };
  });

  const score = results.filter((row) => row.correct).length;
  const total = questions.length;
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;
  return {
    answers,
    result: { score, total, percent, results, poolSize, model },
  };
}
