import { GEMINI_API_KEY, GEMINI_MODEL } from './config.js';
import { ApiError } from './errors.js';
import {
  ReadingGradeResult,
  ReadingQuestion,
  ReadingSentence,
  ReadingSourceWord,
} from './types.js';

/** Số từ tối thiểu / tối đa mỗi lần sinh đoạn văn. */
export const MIN_READING_ITEMS = 3;
export const MAX_READING_ITEMS = 120;
/** Số câu hỏi kiểm tra hiểu sinh kèm mỗi đoạn văn. */
export const READING_QUESTION_COUNT = 5;

const GEMINI_TIMEOUT_MS = 30000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_PER_WINDOW = 8;
const MAX_SENTENCES = 20;
/** Tổng thời gian tối đa cho cả chuỗi model dự phòng trong một lần sinh. */
const GENERATION_DEADLINE_MS = 90000;

/** Một model Gemini có free tier mà người dùng có thể chọn để sinh đoạn văn. */
export interface FreeGeminiModel {
  id: string;
  label: string;
  description: string;
}

/**
 * Các model có hạng mục free trên Gemini API (kiểm chứng 12/2026).
 * Thứ tự mặc định: flash-lite nhanh + quota lớn trước, các Flash mạnh hơn sau,
 * cuối cùng là bản cũ (chỉ còn với project đã dùng trước đây — chuỗi dự phòng
 * sẽ tự bỏ qua nếu project không có quyền dùng).
 */
export const FREE_GEMINI_MODELS: FreeGeminiModel[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    description: 'Nhanh, quota free lớn — hợp sinh đoạn văn ngắn',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    description: 'Flash mới nhất cho project mới, viết tự nhiên hơn',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    description: 'Thế hệ Flash trước, quota riêng',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    description: 'Nhẹ và nhanh, quota riêng',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description: 'Model free mạnh nhất hiện tại',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    description: 'Bản cũ — chỉ còn với project đã dùng trước đây',
  },
];

/** Danh sách model gửi cho frontend: luôn gồm model mặc định của máy chủ. */
export function listReadingModels(): { models: FreeGeminiModel[]; defaultModel: string } {
  const models = [...FREE_GEMINI_MODELS];
  if (GEMINI_MODEL && !models.some((model) => model.id === GEMINI_MODEL)) {
    models.unshift({
      id: GEMINI_MODEL,
      label: GEMINI_MODEL,
      description: 'Model mặc định cấu hình trên máy chủ (GEMINI_MODEL)',
    });
  }
  return { models, defaultModel: GEMINI_MODEL };
}

/** Model người dùng gửi lên chỉ hợp lệ khi nằm trong danh sách free hoặc là mặc định máy chủ. */
export function isAllowedReadingModel(model: string): boolean {
  const id = model.trim();
  return Boolean(id) && (id === GEMINI_MODEL || FREE_GEMINI_MODELS.some((m) => m.id === id));
}

/**
 * Chuỗi thử model cho một lần sinh: model người dùng chọn trước,
 * rồi model mặc định của máy chủ, rồi lần lượt các model free còn lại.
 */
export function resolveReadingModelChain(preferredModel?: string): string[] {
  const chain = [preferredModel?.trim() || '', GEMINI_MODEL, ...FREE_GEMINI_MODELS.map((m) => m.id)];
  return [...new Set(chain.filter(Boolean))];
}

/** userId -> các mốc thời gian sinh đoạn văn gần đây (chống lạm dụng chi phí AI). */
const generationLog = new Map<string, number[]>();

/** userId -> các mốc thời gian chấm bài gần đây (tách khỏi lượt sinh đoạn văn). */
const gradingLog = new Map<string, number[]>();
const GRADING_MAX_PER_WINDOW = 12;

/** Cho phép tối đa 8 lần sinh đoạn văn / 10 phút / tài khoản. */
export function allowReadingGeneration(userId: string): boolean {
  const now = Date.now();
  const recent = (generationLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= RATE_MAX_PER_WINDOW) {
    generationLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  generationLog.set(userId, recent);

  // Dọn tài khoản không còn hoạt động để map không phình mãi.
  if (generationLog.size > 500) {
    for (const [key, times] of generationLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) generationLog.delete(key);
    }
  }
  return true;
}

/** Cho phép tối đa 12 lần chấm câu hỏi đoạn văn / 10 phút / tài khoản. */
export function allowReadingGrading(userId: string): boolean {
  const now = Date.now();
  const recent = (gradingLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= GRADING_MAX_PER_WINDOW) {
    gradingLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  gradingLog.set(userId, recent);

  if (gradingLog.size > 500) {
    for (const [key, times] of gradingLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) gradingLog.delete(key);
    }
  }
  return true;
}

function clamp(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

function normalizeSentence(raw: unknown): ReadingSentence | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const hanzi = clamp(source.hanzi, 200);
  if (!hanzi) return null;
  return {
    hanzi,
    pinyin: clamp(source.pinyin, 300),
    meaning: clamp(source.meaning, 500),
  };
}

/** Câu hỏi + đáp án kiểm tra hiểu đều bằng tiếng Trung (phải chứa chữ Hán). */
function hasChineseChar(value: string): boolean {
  return /[\u3400-\u9fff]/.test(value);
}

function normalizeQuestion(raw: unknown): ReadingQuestion | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const question = clamp(source.question, 300);
  const answer = clamp(source.answer, 300);
  // Chỉ giữ câu hỏi/đáp án tiếng Trung; model lỡ trả tiếng Việt thì bỏ câu đó
  // thay vì lưu snapshot tiếng Việt vào đoạn văn.
  if (!question || !answer || !hasChineseChar(question) || !hasChineseChar(answer)) return null;
  return { question, answer };
}

/**
 * Gọi Gemini theo chuỗi model dự phòng và trả văn bản thô + model đã dùng.
 * Thử lần lượt: model đã chọn → mặc định máy chủ → các model free còn lại.
 * Model lỗi 404/429/5xx bị bỏ qua (model đầu chuỗi được thử lại 1 lần khi lỗi tạm thời);
 * lỗi cấu hình 400/401/403 dừng ngay vì đổi model không cứu được.
 * Mặc định JSON mode (`responseMimeType: 'application/json'`) như các luồng
 * sinh/chấm đoạn văn; chat truyền `responseMimeType: 'text/plain'` + `contents`
 * nhiều lượt hội thoại + `systemInstruction` riêng ở server.
 */
export async function callGeminiText(input: {
  /** Prompt một lượt (dùng khi không truyền `contents`). */
  prompt?: string;
  /** Hội thoại nhiều lượt dạng Gemini: role `user`/`model`, mỗi lượt một `parts`. */
  contents?: { role: string; parts: { text: string }[] }[];
  systemInstruction?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  /** Mặc định `application/json`; truyền `text/plain` để nhận văn bản thuần. */
  responseMimeType?: string;
  /** Hạn tổng cho cả chuỗi model (mặc định 90 giây). */
  deadlineMs?: number;
  failureLabel: string;
}): Promise<{ raw: string; model: string }> {
  if (!GEMINI_API_KEY) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình GEMINI_API_KEY nên chưa dùng được AI.');
  }

  const chain = resolveReadingModelChain(input.model);
  const RETRYABLE_STATUS = [408, 429, 500, 502, 503, 504];
  const deadlineMs = input.deadlineMs ?? GENERATION_DEADLINE_MS;
  const startedAt = Date.now();
  let raw = '';
  let usedModel = '';
  let lastError = '';

  outer: for (let modelIndex = 0; modelIndex < chain.length; modelIndex += 1) {
    const modelName = chain[modelIndex];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const maxAttempts = modelIndex === 0 ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (modelIndex > 0 && Date.now() - startedAt > deadlineMs) break outer;
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
          body: JSON.stringify({
            ...(input.systemInstruction
              ? { systemInstruction: { parts: [{ text: input.systemInstruction }] } }
              : {}),
            contents:
              input.contents && input.contents.length > 0
                ? input.contents
                : [{ parts: [{ text: input.prompt || '' }] }],
            generationConfig: {
              temperature: input.temperature ?? 0.8,
              maxOutputTokens: input.maxOutputTokens ?? 4096,
              responseMimeType: input.responseMimeType ?? 'application/json',
            },
          }),
        });

        if (!response.ok) {
          lastError = `Gemini (${modelName}) trả về HTTP ${response.status}`;
          const retryable = RETRYABLE_STATUS.includes(response.status);
          // 404/429/5xx: model này không dùng được lúc này → sang model kế.
          // Lỗi tạm thời ở model đầu chuỗi thì thử lại cùng model một lần.
          if (retryable && attempt < maxAttempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            continue;
          }
          if (!retryable && response.status !== 404) {
            // 400/401/403: sai key / sai payload — đổi model cũng không cứu được.
            throw new ApiError(
              502,
              `${input.failureLabel} (${lastError}). Kiểm tra lại GEMINI_API_KEY trên máy chủ.`
            );
          }
          break; // sang model kế tiếp
        }

        const data = (await response.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        raw =
          data.candidates?.[0]?.content?.parts
            ?.map((part) => part.text || '')
            .join('')
            .trim() || '';
        if (!raw) throw new Error('Gemini không trả nội dung.');
        usedModel = modelName;
        lastError = '';
        break outer;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        // Lỗi mạng/timeout: thử lại cùng model (nếu còn lượt) rồi sang model kế.
        lastError = error instanceof Error ? error.message : 'lỗi không xác định';
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          continue;
        }
      }
    }
    // Giãn cách ngắn giữa các model để tránh dồn dập quota.
    if (modelIndex < chain.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  if (!raw) {
    throw new ApiError(
      502,
      `${input.failureLabel} (${lastError || 'lỗi không xác định'}). Đã thử các model dự phòng nhưng đều lỗi — thử lại sau ít phút hoặc chọn model khác.`
    );
  }
  return { raw, model: usedModel };
}

/** Tên cũ cho các luồng sinh/chấm đoạn văn (JSON mode) — giữ nguyên call site. */
const callGeminiJsonText = callGeminiText;

/**
 * Gọi Gemini sinh một đoạn văn tiếng Trung dùng các từ vựng đã chọn,
 * kèm pinyin và bản dịch tiếng Việt từng câu.
 */
export async function generateReadingPassage(input: {
  words: ReadingSourceWord[];
  lessonName: string;
  /** Model người dùng chọn (phải qua isAllowedReadingModel); bỏ trống = mặc định máy chủ. */
  model?: string;
}): Promise<{
  title: string;
  titleMeaning: string;
  sentences: ReadingSentence[];
  /** Câu hỏi kiểm tra hiểu sinh kèm đoạn văn (tối đa READING_QUESTION_COUNT). */
  questions: ReadingQuestion[];
  /** Model thực tế đã sinh thành công (có thể là dự phòng nếu model chính lỗi). */
  model: string;
}> {
  if (!GEMINI_API_KEY) {
    throw new ApiError(
      503,
      'Máy chủ chưa cấu hình GEMINI_API_KEY nên chưa tạo được đoạn văn.'
    );
  }

  const words = input.words.slice(0, MAX_READING_ITEMS);
  const lessonName = clamp(input.lessonName, 120).replace(/\s+/g, ' ') || 'Bài học';

  const prompt = [
    'Bạn là giáo viên tiếng Trung viết bài đọc cho người Việt.',
    'Hãy viết MỘT đoạn văn tiếng Trung liền mạch 5–8 câu, trình độ HSK2–HSK3,',
    'chủ đề tự chọn sao cho tự nhiên, có mở đầu và kết thúc rõ ràng.',
    'Bắt buộc dùng càng nhiều từ vựng dưới đây càng tốt, giữ nguyên chữ Hán của từ.',
    'Mỗi câu dài 8–25 chữ Hán, không đánh số câu trong trường hanzi.',
    '',
    `Từ vựng của bài "${lessonName}":`,
    ...words.map(
      (word, index) =>
        `${index + 1}. ${word.hanzi}${word.pinyin ? ` (${word.pinyin})` : ''}${
          word.meaning ? ` — ${word.meaning}` : ''
        }`
    ),
    '',
    'Trả về DUY NHẤT JSON đúng dạng sau, không thêm chữ nào ngoài JSON:',
    '{"title":"tiêu đề tiếng Trung ngắn","titleMeaning":"nghĩa tiếng Việt của tiêu đề",',
    '"sentences":[{"hanzi":"câu tiếng Trung","pinyin":"pinyin cả câu có dấu thanh","meaning":"bản dịch tiếng Việt tự nhiên"}],',
    '"questions":[{"question":"câu hỏi tiếng Trung kiểm tra việc hiểu đoạn văn","answer":"đáp án chuẩn ngắn gọn bằng tiếng Trung"}]}',
    '- title: tối đa 12 chữ Hán.',
    '- pinyin: pinyin của cả câu, các âm tiết cách nhau bằng khoảng trắng.',
    '- meaning: dịch sát nghĩa nhưng tự nhiên, không thêm giải thích.',
    `- questions: đúng ${READING_QUESTION_COUNT} câu hỏi kiểm tra hiểu nội dung đoạn văn vừa viết, BẰNG TIẾNG TRUNG (chữ Hán giản thể, trình độ HSK2–HSK3),`,
    '  bám sát chi tiết trong đoạn (nhân vật, hành động, nơi chốn, thời gian, nguyên nhân...),',
    '  chỉ hỏi những gì trả lời được từ đoạn văn, dùng từ ngữ đơn giản; câu hỏi không chứa tiếng Việt.',
    '- answer: đáp án chuẩn ngắn gọn đúng một ý, viết bằng tiếng Trung (chữ Hán), không thêm giải thích,',
    '  không chứa tiếng Việt — đây là câu trả lời học viên phải viết lại được bằng tiếng Trung.',
  ].join('\n');

  const { raw, model: usedModel } = await callGeminiJsonText({
    prompt,
    model: input.model,
    temperature: 0.8,
    // Tăng ngân sách token để chứa thêm phần questions cùng đoạn văn.
    maxOutputTokens: 6144,
    failureLabel: 'Không tạo được đoạn văn lúc này',
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(502, 'Gemini trả dữ liệu không hợp lệ. Thử lại sau ít phút.');
  }

  const source = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<
    string,
    unknown
  >;
  const sentences = (Array.isArray(source.sentences) ? source.sentences : [])
    .slice(0, MAX_SENTENCES)
    .map(normalizeSentence)
    .filter((sentence): sentence is ReadingSentence => sentence !== null);

  if (sentences.length < 2) {
    throw new ApiError(502, 'Đoạn văn AI trả về chưa đủ câu. Thử tạo lại.');
  }

  // Câu hỏi sinh kèm: thiếu/hỏng không làm hỏng đoạn văn — chỉ lưu phần dùng được.
  const questions = (Array.isArray(source.questions) ? source.questions : [])
    .slice(0, READING_QUESTION_COUNT)
    .map(normalizeQuestion)
    .filter((question): question is ReadingQuestion => question !== null);

  return {
    title: clamp(source.title, 80),
    titleMeaning: clamp(source.titleMeaning, 200),
    sentences,
    questions,
    model: usedModel,
  };
}

/**
 * Chấm câu trả lời của học viên cho các câu hỏi hiểu đoạn văn bằng Gemini:
 * đúng ý chính là đúng, sai cho nhận xét ngắn + đáp án chuẩn từng câu.
 */
export async function gradeReadingAnswers(input: {
  title: string;
  sentences: ReadingSentence[];
  questions: ReadingQuestion[];
  answers: string[];
  model?: string;
}): Promise<ReadingGradeResult> {
  const questions = input.questions.slice(0, READING_QUESTION_COUNT);
  if (questions.length === 0) {
    throw new ApiError(400, 'Đoạn văn này chưa có câu hỏi để chấm.');
  }
  const answers = questions.map((_, index) =>
    clamp(input.answers[index] ?? '', 500)
  );

  const prompt = [
    'Bạn là giáo viên tiếng Trung chấm bài đọc cho người Việt.',
    'Học viên trả lời các câu hỏi kiểm tra hiểu nội dung đoạn văn bằng tiếng Trung (chữ Hán).',
    'Chấm từng câu: đúng ý chính là đúng (chấp nhận cách diễn đạt tiếng Trung khác nhưng cùng nghĩa,',
    'chấp nhận thiếu chủ ngữ nếu ý vẫn rõ); sai ý, trả lời lạc đề hoặc để trống là sai.',
    'Đáp án chuẩn có thể bằng tiếng Trung (đoạn mới) hoặc tiếng Việt (đoạn cũ) — cứ chấm theo nghĩa tương đương.',
    'Feedback phải ngắn gọn bằng tiếng Việt, nói rõ vì sao đúng/chưa đúng;',
    'nếu sai thì nêu lại ý đúng cần có (trích nguyên đáp án chuẩn tiếng Trung nếu đáp án chuẩn là tiếng Trung).',
    '',
    `Đoạn văn "${clamp(input.title, 120) || 'Đoạn văn luyện đọc'}":`,
    ...input.sentences.map(
      (sentence, index) =>
        `${index + 1}. ${sentence.hanzi}${sentence.meaning ? ` — ${sentence.meaning}` : ''}`
    ),
    '',
    'Câu hỏi, đáp án chuẩn và câu trả lời của học viên:',
    ...questions.map(
      (question, index) =>
        `${index}. Hỏi: ${question.question} | Đáp án chuẩn: ${question.answer} | Học viên: ${
          answers[index] || '(bỏ trống)'
        }`
    ),
    '',
    `Trả về DUY NHẤT JSON đúng dạng sau với đúng ${questions.length} phần tử, index từ 0 đến ${
      questions.length - 1
    }, không thêm chữ nào ngoài JSON:`,
    '{"results":[{"index":0,"correct":true,"feedback":"nhận xét ngắn bằng tiếng Việt"}]}',
  ].join('\n');

  const { raw, model } = await callGeminiJsonText({
    prompt,
    model: input.model,
    temperature: 0.2,
    maxOutputTokens: 2048,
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

  const results = questions.map((question, index) => {
    const record = byIndex.get(index);
    const correct = record?.correct === true;
    return {
      index,
      correct,
      feedback:
        clamp(record?.feedback, 300) ||
        (correct ? 'Đúng ý chính.' : 'Chưa đúng ý. Hãy đọc lại đoạn văn và thử lại.'),
      correctAnswer: question.answer,
    };
  });
  const score = results.filter((item) => item.correct).length;
  return {
    score,
    total: questions.length,
    percent: questions.length > 0 ? Math.round((score / questions.length) * 100) : 0,
    results,
    model,
  };
}
