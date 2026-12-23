import { ApiError } from '../errors.js';
import { fetchLessonForViewer } from '../repositories/lessonRepository.js';
import { VocabItem } from '../types.js';
import { asBody, str } from '../utils/validation.js';
import { parseReadingModel } from './reading.js';
import {
  allowVocabWordAnalysis,
  analyzeVocabWordsInLesson,
  normalizeAnalysisItemIds,
} from './vocabWordAnalysis.js';

/**
 * Phân tích cấu tạo + từ tương đồng cho các từ được chọn trong một bài vocab.
 * Chỉ cần quyền XEM bài (chủ / được chia sẻ / công khai) nhưng phải đăng nhập
 * và tốn lượt gọi AI (rate-limit tính theo người gọi API).
 */
export async function analyzeLessonVocabulary(
  userId: string,
  rawLessonId: unknown,
  rawBody: unknown
): Promise<{ results: Awaited<ReturnType<typeof analyzeVocabWordsInLesson>>['results']; model: string }> {
  const lessonId = str(rawLessonId).trim();
  const body = asBody(rawBody);
  const ownerId = str(body.ownerId).trim();
  if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
  if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

  const model = parseReadingModel(body.model);
  const itemIds = normalizeAnalysisItemIds(body.itemIds);

  const lesson = await fetchLessonForViewer(ownerId, lessonId, userId);
  if ((lesson.kind || 'vocab') !== 'vocab') {
    throw new ApiError(400, 'Chỉ phân tích được từ vựng của bài học từ vựng.');
  }

  const byId = new Map(lesson.items.map((item) => [item.id, item]));
  const targets: VocabItem[] = [];
  for (const id of itemIds) {
    const item = byId.get(id);
    if (item && item.hanzi.trim()) targets.push(item);
  }
  if (targets.length === 0) {
    throw new ApiError(400, 'Không tìm thấy từ vựng để phân tích trong bài.');
  }

  if (!allowVocabWordAnalysis(userId)) {
    throw new ApiError(429, 'Bạn phân tích từ vựng quá nhanh, thử lại sau ít phút.');
  }

  return analyzeVocabWordsInLesson({
    targets,
    lessonItems: lesson.items,
    lessonName: lesson.name,
    model: model || undefined,
  });
}
