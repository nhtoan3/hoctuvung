import { GEMINI_API_KEY, GEMINI_MODEL } from './config.js';
import { ApiError } from './errors.js';
import { ReadingSentence, ReadingSourceWord } from './types.js';

/** Số từ tối thiểu / tối đa mỗi lần sinh đoạn văn. */
export const MIN_READING_ITEMS = 3;
export const MAX_READING_ITEMS = 80;

const GEMINI_TIMEOUT_MS = 30000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_PER_WINDOW = 8;
const MAX_SENTENCES = 20;

/** userId -> các mốc thời gian sinh đoạn văn gần đây (chống lạm dụng chi phí AI). */
const generationLog = new Map<string, number[]>();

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

/**
 * Gọi Gemini sinh một đoạn văn tiếng Trung dùng các từ vựng đã chọn,
 * kèm pinyin và bản dịch tiếng Việt từng câu.
 */
export async function generateReadingPassage(input: {
  words: ReadingSourceWord[];
  lessonName: string;
}): Promise<{ title: string; titleMeaning: string; sentences: ReadingSentence[] }> {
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
    '"sentences":[{"hanzi":"câu tiếng Trung","pinyin":"pinyin cả câu có dấu thanh","meaning":"bản dịch tiếng Việt tự nhiên"}]}',
    '- title: tối đa 12 chữ Hán.',
    '- pinyin: pinyin của cả câu, các âm tiết cách nhau bằng khoảng trắng.',
    '- meaning: dịch sát nghĩa nhưng tự nhiên, không thêm giải thích.',
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  let raw = '';
  // Gemini thỉnh thoảng trả 503 (model quá tải) hoặc 429 — thử lại vài lần
  // với thời gian giãn cách tăng dần. Lỗi cấu hình (400/401/403/404) không thử lại.
  const RETRY_DELAYS_MS = [1000, 2500];
  let lastError = '';
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.8,
            maxOutputTokens: 4096,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        lastError = `Gemini trả về HTTP ${response.status}`;
        const retryable = [408, 429, 500, 502, 503, 504].includes(response.status);
        if (!retryable || attempt === RETRY_DELAYS_MS.length) break;
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        continue;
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
      lastError = '';
      break;
    } catch (error) {
      // Lỗi mạng/timeout: thử lại nếu còn lượt.
      lastError = error instanceof Error ? error.message : 'lỗi không xác định';
      if (attempt < RETRY_DELAYS_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        continue;
      }
    }
  }
  if (!raw) {
    throw new ApiError(
      502,
      `Không tạo được đoạn văn lúc này (${lastError || 'lỗi không xác định'}). Máy chủ AI có thể đang quá tải — thử lại sau ít phút.`
    );
  }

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

  return {
    title: clamp(source.title, 80),
    titleMeaning: clamp(source.titleMeaning, 200),
    sentences,
  };
}
