import { ApiError } from '../errors.js';
import { fetchRadicals } from '../repositories/radicalRepository.js';
import { asBody } from '../utils/validation.js';
import {
  allowVocabAnalysis,
  analyzeVocabWords,
  normalizeVocabAnalyzeWords,
} from './vocabAnalyze.js';
import { parseReadingModel } from './reading.js';

export async function analyzeVocabulary(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const words = normalizeVocabAnalyzeWords(body.words);
  if (!allowVocabAnalysis(userId)) {
    throw new ApiError(429, 'Bạn phân tích từ vựng quá nhanh, thử lại sau ít phút.');
  }
  // Thư viện bộ thủ hệ thống là ràng buộc cứng cho đầu ra AI; không đọc được
  // (chưa chạy SQL radicals) thì degrade xuống chỉ phân tích pinyin thay vì chặn.
  let library: Awaited<ReturnType<typeof fetchRadicals>> = [];
  try {
    library = await fetchRadicals();
  } catch {
    library = [];
  }
  const { results, model } = await analyzeVocabWords({
    words,
    library,
    model: parseReadingModel(body.model) || undefined,
  });
  return { results, model };
}
