import { ApiError } from '../errors.js';
import {
  VocabItem,
  VocabWordAnalysis,
  VocabWordAnalysisPart,
  VocabWordAnalysisSimilar,
} from '../types.js';
import { callGeminiText } from './reading.js';

/**
 * Phân tích cấu tạo từ vựng trong một bài học bằng AI:
 * - parts: các thành tố/chữ ghép lại theo đúng thứ tự tạo thành chữ Hán của từ;
 * - explanation: giải thích ngắn nghĩa/loại từ của các thành tố;
 * - similar: các từ khác chung ít nhất một chữ Hán (ưu tiên từ trong bài).
 * Server hậu kiểm toàn bộ đầu ra AI (parts ghép đúng chữ, similar chung chữ,
 * inLesson xác định theo dữ liệu bài) rồi mới trả về frontend.
 */

/** Số từ tối đa mỗi lần phân tích (frontend tự chia lô 20 từ). */
export const MAX_VOCAB_ANALYSIS_ITEMS = 20;
const MAX_VOCAB_ANALYSIS_SIMILAR = 8;
const MAX_ANALYSIS_PARTS = 12;
const MAX_HANZI_CHARS = 40;
const MAX_PINYIN_CHARS = 120;
const MAX_MEANING_CHARS = 200;
const MAX_EXPLANATION_CHARS = 600;
const MAX_REASON_CHARS = 160;
const MAX_PROMPT_LESSON_WORDS = 300;
/** Hạn tổng cho cả chuỗi model dự phòng của một lượt phân tích. */
const ANALYSIS_DEADLINE_MS = 60000;

const RATE_WINDOW_MS = 10 * 60 * 1000;
/** Cho phép tối đa 20 lượt phân tích từ vựng / 10 phút / tài khoản. */
const ANALYSIS_MAX_PER_WINDOW = 20;

/** userId -> các mốc thời gian phân tích cấu tạo gần đây (chống lạm dụng chi phí AI). */
const analysisLog = new Map<string, number[]>();

export function allowVocabWordAnalysis(userId: string): boolean {
  const now = Date.now();
  const recent = (analysisLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= ANALYSIS_MAX_PER_WINDOW) {
    analysisLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  analysisLog.set(userId, recent);

  if (analysisLog.size > 500) {
    for (const [key, times] of analysisLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) analysisLog.delete(key);
    }
  }
  return true;
}

function clamp(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Chuẩn hóa danh sách itemId client gửi lên: số nguyên dương, không trùng, tối đa 20. */
export function normalizeAnalysisItemIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    throw new ApiError(400, 'Danh sách từ cần phân tích không hợp lệ.');
  }
  const ids = [
    ...new Set(
      raw
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    ),
  ];
  if (ids.length === 0) {
    throw new ApiError(400, 'Chưa chọn từ nào để phân tích.');
  }
  if (ids.length > MAX_VOCAB_ANALYSIS_ITEMS) {
    throw new ApiError(
      400,
      `Mỗi lần chỉ phân tích được tối đa ${MAX_VOCAB_ANALYSIS_ITEMS} từ.`
    );
  }
  return ids;
}

function hanziChars(text: string): string[] {
  return Array.from(text).filter((ch) => /[\u3400-\u9fff]/.test(ch));
}

function sharesHanzi(word: string, candidate: string): boolean {
  const wordSet = new Set(hanziChars(word));
  if (wordSet.size === 0) return true;
  return hanziChars(candidate).some((ch) => wordSet.has(ch));
}

function buildPrompt(input: {
  targets: VocabItem[];
  lessonItems: VocabItem[];
  lessonName?: string;
}): string {
  const targetLines = input.targets.map((item, index) => {
    const pinyin = item.pinyin ? ` [${clamp(item.pinyin, MAX_PINYIN_CHARS)}]` : '';
    const meaning = item.meaning ? ` — ${clamp(item.meaning, MAX_MEANING_CHARS)}` : '';
    return `${index + 1}. ${clamp(item.hanzi, MAX_HANZI_CHARS)}${pinyin}${meaning}`;
  });

  const seen = new Set<string>();
  const lessonLines: string[] = [];
  for (const item of input.lessonItems) {
    const hanzi = clamp(item.hanzi, MAX_HANZI_CHARS).replace(/\s+/g, '');
    if (!hanzi || seen.has(hanzi)) continue;
    seen.add(hanzi);
    lessonLines.push(`- ${hanzi}${item.meaning ? ` — ${clamp(item.meaning, 120)}` : ''}`);
    if (lessonLines.length >= MAX_PROMPT_LESSON_WORDS) break;
  }

  return [
    'Bạn là giáo viên tiếng Trung phân tích từ vựng cho người Việt học tiếng Trung.',
    `Hãy phân tích đúng ${input.targets.length} từ dưới đây và trả về kết quả theo đúng thứ tự.`,
    '',
    'Yêu cầu với từng từ:',
    '- parts: tách từ thành các thành tố (chữ Hán hoặc từ con) có nghĩa, theo đúng thứ tự xuất hiện. Nối nội dung `text` của tất cả các phần theo thứ tự PHẢI bằng đúng chữ Hán của từ (không thêm/bớt/đổi chữ). Từ đơn 1 chữ Hán thì parts có 1 phần là chính chữ đó.',
    '- Với mỗi phần: text là chữ Hán của phần đó; pinyin có dấu thanh (các âm tiết cách nhau bằng khoảng trắng, chọn cách đọc đúng theo nghĩa của từ); meaning là nghĩa tiếng Việt ngắn gọn (tối đa 60 ký tự).',
    '- explanation: giải thích ngắn gọn bằng tiếng Việt (tối đa 300 ký tự) về cấu tạo từ, quan hệ giữa các thành tố và nghĩa ghép của cả từ.',
    '- similar: tối đa 8 từ khác có chung ít nhất một chữ Hán với từ đang phân tích (KHÔNG gồm chính từ đó). Ưu tiên các từ có trong danh sách từ của bài bên dưới; nếu không đủ mới gợi ý từ thông dụng khác có liên quan. Mỗi mục gồm hanzi (chữ Hán), pinyin, meaning (nghĩa tiếng Việt) và reason (lý do tương đồng ngắn gọn bằng tiếng Việt, tối đa 100 ký tự). Không bịa từ có chữ Hán không chung với từ đang phân tích.',
    '',
    `Các từ cần phân tích${input.lessonName ? ` (trong bài "${clamp(input.lessonName, 120)}")` : ''}:`,
    ...targetLines,
    '',
    'Danh sách toàn bộ từ vựng của bài (để ưu tiên chọn từ tương đồng trong bài):',
    ...(lessonLines.length > 0 ? lessonLines : ['(bài chưa có danh sách từ khác)']),
    '',
    'Trả về DUY NHẤT JSON đúng dạng sau, không thêm chữ nào ngoài JSON:',
    `{"results":[${input.targets
      .map(
        () =>
          '{"hanzi":"...","parts":[{"text":"...","pinyin":"...","meaning":"..."}],"explanation":"...","similar":[{"hanzi":"...","pinyin":"...","meaning":"...","reason":"..."}]}'
      )
      .join(',')}]}`,
    `- results: đúng ${input.targets.length} phần tử, giữ nguyên thứ tự các từ ở trên.`,
  ].join('\n');
}

function sanitizeParts(raw: unknown, wordHanzi: string): VocabWordAnalysisPart[] {
  const rawParts = Array.isArray(raw) ? raw.slice(0, MAX_ANALYSIS_PARTS) : [];
  const parts: VocabWordAnalysisPart[] = [];
  for (const entry of rawParts) {
    const part = toRecord(entry);
    const text = clamp(part.text, MAX_HANZI_CHARS).replace(/\s+/g, '');
    if (!text) continue;
    parts.push({
      text,
      pinyin: clamp(part.pinyin, MAX_PINYIN_CHARS),
      meaning: clamp(part.meaning, MAX_MEANING_CHARS),
    });
  }
  if (parts.length > 0 && parts.map((part) => part.text).join('') === wordHanzi) {
    return parts;
  }
  // AI tách sai cấu tạo: fallback tách từng ký tự của từ để không trả parts vô nghĩa.
  return Array.from(wordHanzi).map((ch) => ({ text: ch, pinyin: '', meaning: '' }));
}

function sanitizeSimilar(
  raw: unknown,
  word: VocabItem,
  lessonByHanzi: Map<string, VocabItem>
): VocabWordAnalysisSimilar[] {
  const rawList = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>([word.hanzi]);
  const similar: VocabWordAnalysisSimilar[] = [];
  for (const entry of rawList) {
    if (similar.length >= MAX_VOCAB_ANALYSIS_SIMILAR) break;
    const item = toRecord(entry);
    const hanzi = clamp(item.hanzi ?? item.word ?? item.text, MAX_HANZI_CHARS).replace(
      /\s+/g,
      ''
    );
    if (!hanzi || seen.has(hanzi)) continue;
    if (!sharesHanzi(word.hanzi, hanzi)) continue;
    seen.add(hanzi);
    const lessonItem = lessonByHanzi.get(hanzi);
    similar.push({
      hanzi,
      pinyin: lessonItem
        ? clamp(lessonItem.pinyin, MAX_PINYIN_CHARS)
        : clamp(item.pinyin, MAX_PINYIN_CHARS),
      meaning: lessonItem
        ? clamp(lessonItem.meaning, MAX_MEANING_CHARS)
        : clamp(item.meaning, MAX_MEANING_CHARS),
      inLesson: Boolean(lessonItem),
      reason: clamp(item.reason, MAX_REASON_CHARS),
    });
  }
  return similar;
}

export async function analyzeVocabWordsInLesson(input: {
  targets: VocabItem[];
  lessonItems: VocabItem[];
  lessonName?: string;
  /** Model người dùng chọn (đã qua parseReadingModel); bỏ trống = mặc định máy chủ. */
  model?: string;
}): Promise<{ results: VocabWordAnalysis[]; model: string }> {
  const prompt = buildPrompt(input);
  const { raw, model } = await callGeminiText({
    prompt,
    model: input.model,
    temperature: 0.2,
    maxOutputTokens: 4096,
    deadlineMs: ANALYSIS_DEADLINE_MS,
    failureLabel: 'Không phân tích được cấu tạo từ vựng lúc này',
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(502, 'Gemini trả dữ liệu không hợp lệ. Thử lại sau ít phút.');
  }

  const rawResults = toRecord(parsed).results;
  if (!Array.isArray(rawResults) || rawResults.length !== input.targets.length) {
    throw new ApiError(
      502,
      'Gemini trả kết quả không đúng số từ cần phân tích. Thử lại sau ít phút.'
    );
  }

  const lessonByHanzi = new Map<string, VocabItem>();
  for (const item of input.lessonItems) {
    const hanzi = clamp(item.hanzi, MAX_HANZI_CHARS).replace(/\s+/g, '');
    if (hanzi && !lessonByHanzi.has(hanzi)) lessonByHanzi.set(hanzi, item);
  }

  const results = input.targets.map((target, index) => {
    let entry = toRecord(rawResults[index]);
    const entryHanzi = clamp(entry.hanzi, MAX_HANZI_CHARS).replace(/\s+/g, '');
    if (entryHanzi && entryHanzi !== target.hanzi) {
      // AI trả lệch thứ tự: tìm lại đúng mục theo chữ Hán.
      const matched = rawResults.find((candidate) => {
        const candidateHanzi = clamp(toRecord(candidate).hanzi, MAX_HANZI_CHARS).replace(
          /\s+/g,
          ''
        );
        return candidateHanzi === target.hanzi;
      });
      if (matched) entry = toRecord(matched);
    }
    return {
      hanzi: target.hanzi,
      parts: sanitizeParts(entry.parts, target.hanzi),
      explanation: clamp(entry.explanation, MAX_EXPLANATION_CHARS),
      similar: sanitizeSimilar(entry.similar, target, lessonByHanzi),
    };
  });

  return { results, model };
}
