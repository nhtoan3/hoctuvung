import { GEMINI_API_KEY, GEMINI_MODEL } from '../config.js';
import { ApiError } from '../errors.js';

/** Số dòng tối đa mỗi lần dịch để tránh lạm dụng / quá tải. */
export const MAX_TRANSLATE_LINES = 200;
/** Độ dài tối đa mỗi dòng. */
export const MAX_TRANSLATE_CHARS = 1000;

const GOOGLE_TIMEOUT_MS = 12000;
const GEMINI_TIMEOUT_MS = 25000;
const GOOGLE_CONCURRENCY = 6;

function cleanTexts(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new ApiError(400, 'Danh sách câu cần dịch không hợp lệ.');
  }
  return raw
    .slice(0, MAX_TRANSLATE_LINES)
    .map((value) => String(value ?? '').trim().slice(0, MAX_TRANSLATE_CHARS));
}

/**
 * Dịch từng câu bằng Gemini (nếu có key). Trả về mảng cùng độ dài.
 * Ném lỗi để lớp ngoài thử provider khác.
 */
async function translateWithGemini(texts: string[]): Promise<string[]> {
  const prompt = [
    'Bạn là công cụ dịch Trung → Việt. Dịch tự nhiên, đúng ngữ cảnh hội thoại.',
    `Trả về DUY NHẤT JSON dạng {"meanings": ["...", ...]} gồm đúng ${texts.length} phần tử,`,
    'giữ nguyên thứ tự. Không thêm chữ nào ngoài JSON.',
    '',
    'Các câu:',
    ...texts.map((text, index) => `${index + 1}. ${text}`),
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 8192,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini trả về HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const raw = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();
  if (!raw) throw new Error('Gemini không trả nội dung.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Gemini trả JSON không hợp lệ.');
  }

  const meanings = (parsed as { meanings?: unknown })?.meanings;
  if (!Array.isArray(meanings) || meanings.length !== texts.length) {
    throw new Error('Gemini trả sai số lượng câu.');
  }
  return meanings.map((value) => String(value ?? '').trim());
}

/** Dịch một câu bằng endpoint miễn phí của Google Translate. */
async function translateLineWithGoogle(text: string): Promise<string> {
  if (!text) return '';
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=vi&dt=t&q=' +
    encodeURIComponent(text);

  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
    },
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Google Translate trả về HTTP ${response.status}`);

  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    throw new Error('Google Translate trả dữ liệu không hợp lệ.');
  }
  const translated = (payload[0] as unknown[])
    .map((segment) => (Array.isArray(segment) ? String(segment[0] ?? '') : ''))
    .join('')
    .trim();
  return translated;
}

async function translateWithGoogle(texts: string[]): Promise<string[]> {
  const results = new Array<string>(texts.length).fill('');
  let cursor = 0;

  const worker = async () => {
    while (cursor < texts.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await translateLineWithGoogle(texts[index]);
      } catch {
        results[index] = '';
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(GOOGLE_CONCURRENCY, texts.length) }, () => worker())
  );

  if (results.every((value) => !value)) {
    throw new Error('Không dịch được câu nào bằng Google Translate.');
  }
  return results;
}

/**
 * Dịch danh sách câu tiếng Trung sang tiếng Việt.
 * Ưu tiên Gemini khi có key, sau đó rơi về Google Translate miễn phí.
 */
export async function translateLines(raw: unknown): Promise<string[]> {
  const texts = cleanTexts(raw);
  if (texts.length === 0) return [];
  if (texts.every((text) => !text)) {
    throw new ApiError(400, 'Chưa có câu nào để dịch.');
  }

  if (GEMINI_API_KEY) {
    try {
      return await translateWithGemini(texts);
    } catch {
      // Rơi về Google Translate bên dưới.
    }
  }

  try {
    return await translateWithGoogle(texts);
  } catch {
    throw new ApiError(
      502,
      'Không dịch được nội dung. Kiểm tra kết nối mạng hoặc thêm GEMINI_API_KEY cho máy chủ.'
    );
  }
}
