import { ApiError } from '../errors.js';
import {
  buildAllowedReadingChars,
  callGeminiText,
  findOutOfScopeChars,
  gradeReadingAnswers,
} from './reading.js';
import {
  Lesson,
  QuizDirection,
  QuizGradeResult,
  QuizGradeResultItem,
  QuizQuestion,
  QuizReadingPassage,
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
/** userId -> các mốc thời gian nộp lượt quiz có câu AI chấm (dịch / đọc hiểu). */
const quizGradingLog = new Map<string, number[]>();
const QUIZ_GRADING_MAX_PER_WINDOW = 20;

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

/** Cho phép tối đa 20 lượt nộp quiz có AI chấm (dịch / đọc hiểu) / 10 phút / tài khoản. */
export function allowQuizGrading(userId: string): boolean {
  const now = Date.now();
  const recent = (quizGradingLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= QUIZ_GRADING_MAX_PER_WINDOW) {
    quizGradingLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  quizGradingLog.set(userId, recent);

  if (quizGradingLog.size > 500) {
    for (const [key, times] of quizGradingLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) quizGradingLog.delete(key);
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

export function parseQuizMode(raw: unknown): 'mcq' | 'ordering' {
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

/**
 * Sinh câu tự luận dịch Hán ↔ Nghĩa: mỗi câu lấy một từ trong kho, trộn hai
 * hướng — hiện chữ Hán để gõ nghĩa, hoặc hiện nghĩa để gõ chữ Hán. Server giữ
 * đáp án chuẩn để AI chấm tương đương nghĩa khi nộp bài.
 */
export function buildTranslationQuestions(
  pool: QuizPoolWord[],
  requestedCount: number
): QuizQuestion[] {
  const targets = shuffle(pool).slice(0, Math.min(requestedCount, pool.length));
  const baseDirections: QuizDirection[] = targets.map((_, idx) =>
    idx % 2 === 0 ? 'hanzi-to-meaning' : 'meaning-to-hanzi'
  );
  const directions = shuffle(baseDirections);
  return targets.map((target, idx) => {
    const direction = directions[idx];
    return {
      id: idx + 1,
      type: 'translation',
      direction,
      prompt: direction === 'hanzi-to-meaning' ? target.hanzi : target.meaning,
      promptPinyin: direction === 'hanzi-to-meaning' ? target.pinyin : undefined,
      answerHanzi: target.hanzi,
      answerPinyin: target.pinyin,
      answerMeaning: target.meaning,
    };
  });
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
    parsed = JSON.parse(
      rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
    );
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
    if (charCount < 4 || charCount > 24) continue;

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

/** Động từ/chữ cơ bản được phép thêm khi biên câu sắp xếp (giúp câu ngắn, tự nhiên). */
const ORDERING_EXTRA_CHARS = '来去回吃喝看听说做买卖住坐走开写读玩找送带人';

/** Từ nối câu được phép dùng khi AI biên câu sắp xếp (khớp với tập chữ ngữ pháp). */
const ORDERING_GRAMMAR_WORDS =
  '我、你、您、他、她、它、我们、你们、他们、她们、它们、自己、这、那、这些、那些、这里、那里、什么、谁、怎么、为什么、哪里、多少、几、吗、呢、吧、的、了、着、过、在、是、不、没有、很、也、都、还、又、就、才、再、只、太、真、更、最、非常、和、跟、与、从、到、对、给、把、被、让、用、因为、所以、但是、可是、如果、那么、然后、后来、已经、正在、会、能、可以、应该、要、想、请、个、只、本、张、里、外、上、下、前、后、中间、一起、一二三四五六七八九十两、来、去、回、吃、喝、看、听、说、做、买、卖、住、坐、走、开、写、读、玩、找、送、带、人';

/** Số từ vựng tối đa liệt kê trong prompt để model biết chữ nào được phép dùng. */
const MAX_PROMPT_VOCAB_WORDS = 200;

function buildOrderingPrompt(
  targets: QuizPoolWord[],
  offenders: string[],
  pool: QuizPoolWord[]
): string {
  const targetKeys = new Set(targets.map((word) => word.hanzi));
  const extraWords = selectReadingWords(
    pool.filter((word) => !targetKeys.has(word.hanzi)),
    MAX_PROMPT_VOCAB_WORDS
  ).map((word) => word.hanzi);
  const lines = [
    'Bạn là giáo viên tiếng Trung soạn bài tập sắp xếp câu cho người Việt.',
    'Với MỖI từ đích dưới đây, hãy viết đúng MỘT câu tiếng Trung tự nhiên, ngắn gọn (4–16 chữ Hán) có chứa NGUYÊN VĂN từ đích đó.',
    `- Từ nội dung được phép dùng: các từ đích, các từ vựng đã học của học viên (nếu có liệt kê bên dưới), và từ nối câu tối thiểu (${ORDERING_GRAMMAR_WORDS}). TUYỆT ĐỐI không thêm danh từ/động từ/tính từ/địa danh/tên riêng/chữ Hán nào khác ngoài các nguồn này.`,
    '- Nếu không diễn đạt được tự nhiên, hãy viết câu thật đơn giản chỉ gồm từ đích + từ nối được phép ở trên; tuyệt đối không bịa thêm từ mới.',
    '- Tách câu thành 3–7 miếng ghép theo từ/cụm từ tự nhiên (trường `tokens`), KHÔNG tách từng chữ đơn lẻ; nối các miếng lại phải đúng bằng câu (không thêm/bớt chữ, bỏ dấu câu cuối câu). Tránh hai miếng giống hệt nhau trong cùng câu.',
    '- Field `meaning` là bản dịch tiếng Việt của cả câu. `target` phải là chữ Hán nguyên văn của từ đích.',
    ...(extraWords.length > 0
      ? [`- Từ vựng khác của học viên được phép dùng: ${extraWords.join('、')}`]
      : []),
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
  for (const char of ORDERING_EXTRA_CHARS) allowedChars.add(char);
  const byTarget = new Map<string, ParsedOrderingItem>();
  let usedModel = '';

  for (let start = 0; start < targets.length; start += ORDERING_BATCH_SIZE) {
    let pending = targets.slice(start, start + ORDERING_BATCH_SIZE);
    let offenders: string[] = [];

    for (let attempt = 0; attempt < 3 && pending.length > 0; attempt += 1) {
      let raw = '';
      try {
        const result = await callGeminiText({
          prompt: buildOrderingPrompt(pending, offenders, input.pool),
          model: input.model,
          temperature: attempt === 0 ? 0.7 : attempt === 1 ? 0.5 : 0.35,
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

  if (validItems.length === 0) {
    throw new ApiError(
      502,
      'Không biên được câu sắp xếp từ các từ của bạn. Hãy thử lại sau ít phút, chọn model khác, hoặc giảm số câu.'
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
    if (question.type === 'translation') {
      return {
        id: question.id,
        type: question.type,
        direction: question.direction,
        prompt: question.prompt,
        promptPinyin: question.promptPinyin,
      };
    }
    if (question.type === 'reading') {
      return {
        id: question.id,
        type: question.type,
        prompt: question.prompt,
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

/** Chấm tự luận dịch Hán ↔ Nghĩa bằng Gemini, chấp nhận cách diễn đạt tương đương nghĩa. */
export async function gradeTranslationAnswers(input: {
  items: {
    direction: QuizDirection;
    prompt: string;
    answerHanzi: string;
    answerPinyin: string;
    answerMeaning: string;
    answer: string;
  }[];
  model?: string;
}): Promise<{ items: { correct: boolean; feedback: string }[]; model: string }> {
  if (input.items.length === 0) return { items: [], model: '' };
  const lines = [
    'Bạn là giáo viên tiếng Trung chấm bài dịch cho người Việt.',
    'Mỗi mục dưới đây là một câu tự luận: Hán→Nghĩa (hiện chữ Hán, học viên gõ nghĩa tiếng Việt) hoặc Nghĩa→Hán (hiện nghĩa tiếng Việt, học viên gõ chữ Hán).',
    'Quy tắc chấm:',
    '- Hán→Nghĩa: đúng nếu câu trả lời tương đương nghĩa của từ (chấp nhận cách diễn đạt khác hoặc thiếu từ phụ nhỏ nếu vẫn đúng ý chính); sai nghĩa là sai.',
    '- Nghĩa→Hán: đúng nếu chữ Hán học viên gõ có nghĩa tương đương với nghĩa đã cho (chấp nhận từ đồng nghĩa rõ ràng); sai chữ hoặc sai nghĩa là sai.',
    '- Câu bỏ trống hoặc lạc đề là sai.',
    '- Feedback ngắn gọn bằng tiếng Việt, nêu vì sao đúng/chưa đúng; nếu sai thì nhắc đáp án chuẩn.',
    '',
    'Các câu cần chấm:',
    ...input.items.map((item, index) => {
      if (item.direction === 'meaning-to-hanzi') {
        return `${index}. Kiểu: Nghĩa→Hán | Đề (nghĩa tiếng Việt): ${clamp(item.prompt, 300)} | Đáp án chuẩn (chữ Hán): ${clamp(item.answerHanzi, 200)}${
          item.answerPinyin ? ` (${clamp(item.answerPinyin, 200)})` : ''
        } | Học viên: ${clamp(item.answer, 500) || '(bỏ trống)'}`;
      }
      return `${index}. Kiểu: Hán→Nghĩa | Đề (chữ Hán): ${clamp(item.prompt, 300)}${
        item.answerPinyin ? ` (${clamp(item.answerPinyin, 200)})` : ''
      } | Đáp án chuẩn (nghĩa tiếng Việt): ${clamp(item.answerMeaning, 500)} | Học viên: ${
        clamp(item.answer, 500) || '(bỏ trống)'
      }`;
    }),
    '',
    `Trả về DUY NHẤT JSON đúng dạng sau với đúng ${input.items.length} phần tử, index từ 0 đến ${
      input.items.length - 1
    }, không thêm chữ nào ngoài JSON:`,
    '{"results":[{"index":0,"correct":true,"feedback":"nhận xét ngắn bằng tiếng Việt"}]}',
  ];

  const { raw, model } = await callGeminiText({
    prompt: lines.join('\n'),
    model: input.model,
    temperature: 0.2,
    maxOutputTokens: Math.min(4096, 500 + input.items.length * 120),
    failureLabel: 'Không chấm được câu trả lời lúc này',
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(502, 'AI trả kết quả chấm không hợp lệ. Thử chấm lại sau ít phút.');
  }
  const source = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<
    string,
    unknown
  >;
  const byIndex = new Map<number, Record<string, unknown>>();
  if (Array.isArray(source.results)) {
    for (const item of source.results) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const index = Number(record.index);
      if (Number.isInteger(index)) byIndex.set(index, record);
    }
  }
  const items = input.items.map((_, index) => {
    const record = byIndex.get(index);
    const correct = record?.correct === true;
    return {
      correct,
      feedback:
        clamp(record?.feedback, 300) ||
        (correct ? 'Đúng ý chính.' : 'Chưa đúng. Hãy xem lại đáp án chuẩn.'),
    };
  });
  return { items, model };
}

/**
 * Chấm một lượt quiz từ snapshot trong DB (không tin dữ liệu client gửi):
 * MCQ so index đã chọn; sắp xếp so chuỗi miếng ghép; tự luận dịch và đọc hiểu
 * do AI chấm tương đương nghĩa. Câu bỏ trống tính sai. Trả mảng answers đã
 * chuẩn hoá để lưu cùng detail.
 */
export async function gradeQuizQuestions(
  questions: QuizQuestion[],
  rawAnswers: unknown,
  poolSize: number,
  model: string,
  readingPassage?: QuizReadingPassage | null
): Promise<{ answers: unknown[]; result: QuizGradeResult }> {
  const input = Array.isArray(rawAnswers) ? rawAnswers : [];
  const answers: unknown[] = questions.map(() => null);
  const results: QuizGradeResultItem[] = questions.map((_, index) => ({
    index,
    correct: false,
    correctAnswer: null,
  }));

  const translationIndexes: number[] = [];
  const readingIndexes: number[] = [];

  questions.forEach((question, index) => {
    const value = input[index];

    if (question.type === 'mcq') {
      const actual = typeof value === 'number' ? value : Number(value);
      const chosen = Number.isInteger(actual) ? actual : null;
      answers[index] = chosen;
      results[index] = {
        index,
        correct: chosen !== null && chosen === question.correctIndex,
        correctAnswer: question.correctIndex ?? null,
      };
      return;
    }

    if (question.type === 'ordering') {
      const actualTokens = Array.isArray(value)
        ? value.map((item) => String(item ?? '')).slice(0, MAX_TOKENS + 2)
        : [];
      answers[index] = actualTokens;
      const expected = question.tokens || [];
      results[index] = {
        index,
        correct: expected.length > 0 && sameTokenSequence(actualTokens, expected),
        correctAnswer: expected.length > 0 ? expected : null,
      };
      return;
    }

    const text = clamp(value, 500);
    answers[index] = text;
    if (question.type === 'translation') translationIndexes.push(index);
    else if (question.type === 'reading') readingIndexes.push(index);
  });

  let gradingModel = '';

  if (translationIndexes.length > 0) {
    const items = translationIndexes.map((qIndex) => {
      const question = questions[qIndex];
      return {
        direction: question.direction ?? ('hanzi-to-meaning' as QuizDirection),
        prompt: question.prompt ?? '',
        answerHanzi: question.answerHanzi ?? '',
        answerPinyin: question.answerPinyin ?? '',
        answerMeaning: question.answerMeaning ?? '',
        answer: String(answers[qIndex] ?? ''),
      };
    });
    const expectedFor = (item: (typeof items)[number]) =>
      item.direction === 'meaning-to-hanzi'
        ? `${item.answerHanzi}${item.answerPinyin ? ` (${item.answerPinyin})` : ''}`.trim()
        : item.answerMeaning;
    const anyAnswered = items.some((item) => item.answer.length > 0);
    if (anyAnswered) {
      const graded = await gradeTranslationAnswers({
        items,
        model: model || undefined,
      });
      gradingModel = graded.model || gradingModel;
      translationIndexes.forEach((qIndex, pos) => {
        const gradedItem = graded.items[pos];
        results[qIndex] = {
          index: qIndex,
          correct: gradedItem?.correct === true,
          correctAnswer: expectedFor(items[pos]) || null,
          feedback: gradedItem?.feedback || '',
        };
      });
    } else {
      translationIndexes.forEach((qIndex, pos) => {
        results[qIndex] = {
          index: qIndex,
          correct: false,
          correctAnswer: expectedFor(items[pos]) || null,
          feedback: 'Bỏ trống.',
        };
      });
    }
  }

  if (readingIndexes.length > 0) {
    const readingAnswers = readingIndexes.map((qIndex) => String(answers[qIndex] ?? ''));
    const anyAnswered = readingAnswers.some((answer) => answer.length > 0);
    if (anyAnswered) {
      const graded = await gradeReadingAnswers({
        title: readingPassage?.title || 'Đoạn văn đọc hiểu',
        sentences: readingPassage?.sentences || [],
        questions: readingIndexes.map((qIndex) => ({
          question: questions[qIndex].prompt ?? '',
          answer: questions[qIndex].referenceAnswer ?? '',
        })),
        answers: readingAnswers,
        model: model || undefined,
      });
      gradingModel = graded.model || gradingModel;
      readingIndexes.forEach((qIndex, pos) => {
        const gradedItem = graded.results[pos];
        results[qIndex] = {
          index: qIndex,
          correct: gradedItem?.correct === true,
          correctAnswer: gradedItem?.correctAnswer ?? questions[qIndex].referenceAnswer ?? null,
          feedback: gradedItem?.feedback || '',
        };
      });
    } else {
      readingIndexes.forEach((qIndex) => {
        results[qIndex] = {
          index: qIndex,
          correct: false,
          correctAnswer: questions[qIndex].referenceAnswer ?? null,
          feedback: 'Bỏ trống.',
        };
      });
    }
  }

  const score = results.filter((row) => row.correct).length;
  const total = questions.length;
  const percent = total > 0 ? Math.round((score / total) * 100) : 0;
  return {
    answers,
    result: { score, total, percent, results, poolSize, model: gradingModel || model },
  };
}
