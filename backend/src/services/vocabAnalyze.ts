import { GEMINI_API_KEY } from '../config.js';
import { ApiError } from '../errors.js';
import { callGeminiText } from './reading.js';
import { Radical, VocabAnalysisResult } from '../types.js';

/**
 * Phân tích từ vựng bằng AI khi user thêm từ vào bài học: sinh pinyin đúng
 * theo nghĩa (chữ đa âm) và bộ thủ CHỈ lấy từ thư viện bộ thủ hệ thống
 * (bảng `radicals`, gồm cả biến thể). Đầu ra được hậu kiểm ở server trước
 * khi trả về frontend; frontend vẫn giữ pinyin/bộ thủ local làm fallback.
 */

/** Số từ tối đa mỗi lần phân tích (frontend tự chia batch lớn hơn thành các cụm 100). */
export const MAX_VOCAB_ANALYZE_WORDS = 100;
const MAX_HANZI_CHARS = 100;
const MAX_MEANING_CHARS = 500;
const MAX_PINYIN_CHARS = 300;
/** Hạn tổng cho cả chuỗi model dự phòng của một lượt phân tích. */
const ANALYZE_DEADLINE_MS = 60000;

const RATE_WINDOW_MS = 10 * 60 * 1000;
/** Cho phép tối đa 20 lượt phân tích / 10 phút / tài khoản (khuôn chat). */
const ANALYZE_MAX_PER_WINDOW = 20;

/** userId -> các mốc thời gian phân tích gần đây (chống lạm dụng chi phí AI). */
const analyzeLog = new Map<string, number[]>();

/** Cho phép tối đa 20 lượt phân tích từ vựng / 10 phút / tài khoản. */
export function allowVocabAnalysis(userId: string): boolean {
  const now = Date.now();
  const recent = (analyzeLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= ANALYZE_MAX_PER_WINDOW) {
    analyzeLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  analyzeLog.set(userId, recent);

  if (analyzeLog.size > 500) {
    for (const [key, times] of analyzeLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) analyzeLog.delete(key);
    }
  }
  return true;
}

function clamp(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

/** Một từ gửi lên để phân tích: chữ Hán + nghĩa tiếng Việt (nghĩa giúp chọn cách đọc của chữ đa âm). */
export interface VocabAnalyzeWord {
  hanzi: string;
  meaning: string;
}

/**
 * Chuẩn hóa danh sách từ client gửi lên:
 * - phải là mảng, tối đa MAX_VOCAB_ANALYZE_WORDS phần tử,
 * - giữ nguyên thứ tự, bỏ phần tử không có chữ Hán.
 */
export function normalizeVocabAnalyzeWords(raw: unknown): VocabAnalyzeWord[] {
  if (!Array.isArray(raw)) {
    throw new ApiError(400, 'Danh sách từ vựng không hợp lệ.');
  }
  if (raw.length > MAX_VOCAB_ANALYZE_WORDS) {
    throw new ApiError(
      400,
      `Mỗi lần chỉ phân tích được tối đa ${MAX_VOCAB_ANALYZE_WORDS} từ.`
    );
  }
  const words: VocabAnalyzeWord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const source = item as Record<string, unknown>;
    const hanzi = clamp(source.hanzi, MAX_HANZI_CHARS);
    if (!hanzi) continue;
    words.push({ hanzi, meaning: clamp(source.meaning, MAX_MEANING_CHARS) });
  }
  if (words.length === 0) {
    throw new ApiError(400, 'Chưa có từ nào để phân tích.');
  }
  return words;
}

export interface RadicalMetaInfo {
  /** Bộ thủ gốc (ví dụ 水) — dùng để hiển thị tên Hán Việt. */
  radical: string;
  name: string;
  meaning: string;
}

function splitVariants(value: string): string[] {
  return String(value || '')
    .split(/[,，、;；/\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Tập bộ thủ hợp lệ của hệ thống: mỗi ký tự có thể xuất hiện trong kết quả
 * (radical gốc và mọi biến thể) map về thông tin của bộ gốc để format hiển thị.
 */
export function buildAllowedRadicalMap(library: Radical[]): Map<string, RadicalMetaInfo> {
  const allowed = new Map<string, RadicalMetaInfo>();
  for (const row of library) {
    const radical = String(row.radical ?? '').trim();
    if (!radical) continue;
    const meta: RadicalMetaInfo = {
      radical,
      name: String(row.name ?? '').trim(),
      meaning: String(row.meaning ?? '').trim(),
    };
    if (!allowed.has(radical)) allowed.set(radical, meta);
    for (const variant of splitVariants(row.variants || '')) {
      if (!allowed.has(variant)) allowed.set(variant, meta);
    }
  }
  return allowed;
}

/** Danh sách bộ thủ hệ thống gửi kèm prompt, dạng `月 (nguyệt, trăng); 水/氵 (thủy, nước)`. */
export function buildRadicalPromptList(library: Radical[]): string {
  const parts: string[] = [];
  for (const row of library) {
    const radical = String(row.radical ?? '').trim();
    if (!radical) continue;
    const variants = splitVariants(row.variants || '');
    const head = variants.length > 0 ? `${radical}/${variants.join('/')}` : radical;
    const name = String(row.name ?? '').trim();
    const meaning = String(row.meaning ?? '').trim();
    const gloss = [name, meaning].filter(Boolean).join(', ');
    parts.push(gloss ? `${head} (${gloss})` : head);
  }
  return parts.join('; ');
}

const HANZI_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u2e80-\u2eff]/u;

/**
 * Làm sạch pinyin AI trả: rỗng/chứa chữ Hán/không có âm tiết Latin thì coi như
 * không có. Khi từ toàn chữ Hán, số âm tiết phải khớp số chữ (mỗi chữ một âm
 * tiết) — lệch là AI trả sai định dạng nên bỏ để frontend giữ pinyin local.
 */
function cleanPinyin(raw: unknown, hanzi: string): string {
  const value = clamp(raw, MAX_PINYIN_CHARS).replace(/\s+/g, ' ');
  if (!value) return '';
  if (/[\u3400-\u9fff]/.test(value)) return '';
  // Pinyin có dấu thanh (ā á ǎ à … ü) nằm trong Latin Extended; không có chữ Latin nào → không hợp lệ.
  if (!/[A-Za-zĀ-ž]/.test(value)) return '';
  const hanziChars = Array.from(hanzi).filter((char) => HANZI_CHAR_RE.test(char));
  const allHanzi =
    hanziChars.length > 0 &&
    Array.from(hanzi).every((char) => /\s/.test(char) || HANZI_CHAR_RE.test(char));
  if (allHanzi) {
    const syllables = value.split(/\s+/).filter(Boolean);
    if (syllables.length !== hanziChars.length) return '';
  }
  return value;
}

/**
 * Lọc mảng bộ thủ AI trả về đúng tập hợp lệ của hệ thống:
 * chỉ giữ ký tự thuộc thư viện (gốc + biến thể), khử trùng theo thứ tự xuất
 * hiện, tối đa một bộ cho mỗi chữ Hán của từ. Chấp nhận cả dạng chuỗi
 * (ví dụ "月,小" hoặc "bộ nguyệt (月)") để dung với model trả sai định dạng.
 */
export function cleanRadicalChars(
  raw: unknown,
  hanzi: string,
  allowed: Map<string, RadicalMetaInfo>
): string[] {
  if (allowed.size === 0) return [];
  const candidates: string[] = [];
  const pushFrom = (value: string) => {
    for (const char of Array.from(value)) {
      if (allowed.has(char)) candidates.push(char);
    }
  };
  if (Array.isArray(raw)) {
    for (const item of raw) pushFrom(String(item ?? ''));
  } else if (typeof raw === 'string') {
    pushFrom(raw);
  }

  const hanziCount = Array.from(hanzi).filter((char) => HANZI_CHAR_RE.test(char)).length;
  const cap = Math.max(1, hanziCount);
  const result: string[] = [];
  for (const char of candidates) {
    if (result.length >= cap) break;
    if (!result.includes(char)) result.push(char);
  }
  return result;
}

/** Format giống `detectRadicals()` phía frontend: `bộ <tên> (<chữ>), ...`. */
export function formatRadicals(
  chars: string[],
  allowed: Map<string, RadicalMetaInfo>
): string {
  if (chars.length === 0) return '';
  const parts = chars.map((char) => {
    const meta = allowed.get(char);
    // Sanitize dấu phẩy/ngoặc trong tên để không phá parseRadicalParts phía frontend.
    const safeName = meta ? meta.name.replace(/[,，()]/g, ' ').replace(/\s+/g, ' ').trim() : '';
    return safeName ? `${safeName} (${char})` : char;
  });
  return `bộ ${parts.join(', ')}`;
}

/**
 * Gọi AI phân tích pinyin + bộ thủ cho danh sách từ. `library` là thư viện bộ
 * thủ hệ thống lấy từ `fetchRadicals()` ở route (trống thì chỉ trả pinyin,
 * bộ thủ để rỗng để frontend giữ giá trị local).
 * Lỗi: 503 thiếu key, 502 khi toàn bộ chuỗi model lỗi hoặc AI trả sai định dạng.
 */
export async function analyzeVocabWords(input: {
  words: VocabAnalyzeWord[];
  library: Radical[];
  /** Model người dùng chọn (phải qua isAllowedReadingModel); bỏ trống = mặc định máy chủ. */
  model?: string;
}): Promise<{ results: VocabAnalysisResult[]; model: string }> {
  if (!GEMINI_API_KEY) {
    throw new ApiError(
      503,
      'Máy chủ chưa cấu hình GEMINI_API_KEY nên chưa dùng được phân tích AI. Pinyin và bộ thủ hiện tại là do máy tự tạo.'
    );
  }

  const allowed = buildAllowedRadicalMap(input.library);
  const radicalList = buildRadicalPromptList(input.library);

  const prompt = [
    'Bạn là giáo viên tiếng Trung phân tích từ vựng cho người Việt học tiếng Trung.',
    `Hãy phân tích đúng ${input.words.length} từ dưới đây và trả về kết quả theo đúng thứ tự.`,
    '',
    'Yêu cầu:',
    '- pinyin: pinyin có dấu thanh (ví dụ yǒu, xué xí), các âm tiết cách nhau bằng một khoảng trắng. Chọn cách đọc đúng theo NGHĨA của từ (chữ đa âm phải đọc theo nghĩa đã cho, ví dụ 行 trong từ có nghĩa "đi lại" đọc xíng, trong "ngân hàng" đọc háng).',
    '- radicals: với MỖI chữ Hán trong từ, chọn đúng MỘT bộ thủ chính của chữ đó.',
    radicalList
      ? `- radicals CHỈ được chọn từ danh sách bộ thủ của hệ thống dưới đây (ký tự trước dấu "/" là bộ gốc, các ký tự sau là biến thể hợp lệ của nó — được dùng biến thể nếu chữ dùng dạng biến thể đó). TUYỆT ĐỐI không dùng bộ thủ ngoài danh sách này: ${radicalList}`
      : '- Hệ thống hiện không có danh sách bộ thủ nào: trả radicals là mảng rỗng cho mọi từ.',
    '- Nếu một chữ Hán của từ không có bộ thủ trong danh sách trên thì bỏ qua chữ đó trong radicals, không được bịa bộ thủ khác thay thế.',
    '',
    'Các từ cần phân tích:',
    ...input.words.map(
      (word, index) =>
        `${index + 1}. ${word.hanzi}${word.meaning ? ` — ${word.meaning}` : ''}`
    ),
    '',
    'Trả về DUY NHẤT JSON đúng dạng sau, không thêm chữ nào ngoài JSON:',
    `{"results":[${input.words
      .map(() => '{"pinyin":"pinyin có dấu thanh","radicals":["<ký tự bộ thủ>"]}')
      .join(',')}]}`,
    `- results: đúng ${input.words.length} phần tử, giữ nguyên thứ tự các từ ở trên.`,
    '- pinyin: chỉ chứa pinyin có dấu thanh, không kèm chữ Hán, không kèm nghĩa.',
    '- radicals: mảng các ký tự bộ thủ (mỗi phần tử đúng một ký tự trong danh sách hệ thống), theo thứ tự các chữ trong từ; mảng rỗng nếu không có bộ thủ nào hợp lệ.',
  ].join('\n');

  const { raw, model } = await callGeminiText({
    prompt,
    model: input.model,
    temperature: 0.2,
    maxOutputTokens: 8192,
    deadlineMs: ANALYZE_DEADLINE_MS,
    failureLabel: 'Không phân tích được từ vựng lúc này',
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(502, 'Gemini trả dữ liệu không hợp lệ. Thử lại sau ít phút.');
  }

  const rawResults = (parsed as { results?: unknown })?.results;
  if (!Array.isArray(rawResults) || rawResults.length !== input.words.length) {
    throw new ApiError(502, 'Gemini trả sai số lượng từ phân tích. Thử lại sau ít phút.');
  }

  const results: VocabAnalysisResult[] = input.words.map((word, index) => {
    const item =
      rawResults[index] && typeof rawResults[index] === 'object' && !Array.isArray(rawResults[index])
        ? (rawResults[index] as Record<string, unknown>)
        : {};
    const chars = cleanRadicalChars(item.radicals, word.hanzi, allowed);
    return {
      hanzi: word.hanzi,
      pinyin: cleanPinyin(item.pinyin, word.hanzi),
      radicals: formatRadicals(chars, allowed),
    };
  });

  return { results, model };
}
