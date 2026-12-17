import { ApiError } from '../errors.js';
import { fetchLessonForViewer } from '../repositories/lessonRepository.js';
import {
  deleteReadingPassage,
  fetchMyReadingPassages,
  fetchPublicReadingPassages,
  fetchReadingPassageAttempts,
  fetchReadingPassageForViewer,
  fetchReadingPassages,
  saveReadingPassage,
  saveReadingPassageAttempt,
  updateReadingPassageSharing,
} from '../repositories/readingRepository.js';
import { ReadingSourceRef } from '../types.js';
import { asBody, str } from '../utils/validation.js';
import {
  allowReadingGeneration,
  allowReadingGrading,
  generateReadingPassage,
  gradeReadingAnswers,
  listReadingModels,
  MAX_READING_CONTEXT_LENGTH,
  MAX_READING_ITEMS,
  MIN_READING_ITEMS,
  parseReadingModel,
} from './reading.js';

const MAX_READING_SOURCES = 6;

interface ReadingSourceInput {
  ownerId: string;
  lessonId: string;
  itemIds: number[];
}

function parseReadingItemIds(raw: unknown): number[] {
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  return [
    ...new Set(
      list
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    ),
  ];
}

/** Ngữ cảnh sinh đoạn văn người dùng chọn/nhập (tùy chọn); gộp khoảng trắng + cắt theo giới hạn server. */
function parseReadingContext(raw: unknown): string {
  return str(raw)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_READING_CONTEXT_LENGTH);
}

/** Sinh + lưu đoạn văn từ nhiều bài nguồn (từ thật lấy từ lesson.items, dedupe theo hanzi). */
async function generatePassageFromSources(
  userId: string,
  sources: ReadingSourceInput[],
  model?: string,
  context?: string
) {
  if (sources.length === 0) throw new ApiError(400, 'Thiếu danh sách bài nguồn.');
  if (sources.length > MAX_READING_SOURCES) {
    throw new ApiError(400, `Mỗi đoạn văn chỉ gộp từ tối đa ${MAX_READING_SOURCES} bài học.`);
  }

  const words: { hanzi: string; pinyin: string; meaning: string }[] = [];
  const seenHanzi = new Set<string>();
  const sourceRefs: ReadingSourceRef[] = [];

  for (const source of sources) {
    const lesson = await fetchLessonForViewer(source.ownerId, source.lessonId, userId);
    if (lesson.kind !== 'vocab') {
      throw new ApiError(400, 'Chỉ tạo đoạn văn được từ bài học từ vựng.');
    }
    sourceRefs.push({
      ownerId: source.ownerId,
      lessonId: source.lessonId,
      lessonName: lesson.name || '',
    });
    const idSet = new Set(source.itemIds);
    for (const item of lesson.items) {
      if (!idSet.has(item.id)) continue;
      const hanzi = item.hanzi.trim();
      if (!hanzi || seenHanzi.has(hanzi)) continue;
      seenHanzi.add(hanzi);
      words.push({ hanzi, pinyin: item.pinyin, meaning: item.meaning });
    }
  }

  if (words.length < MIN_READING_ITEMS) {
    throw new ApiError(400, `Chọn ít nhất ${MIN_READING_ITEMS} từ vựng để tạo đoạn văn.`);
  }
  if (words.length > MAX_READING_ITEMS) {
    throw new ApiError(400, `Mỗi lần chỉ tạo được đoạn văn từ tối đa ${MAX_READING_ITEMS} từ.`);
  }

  if (!allowReadingGeneration(userId)) {
    throw new ApiError(429, 'Bạn tạo đoạn văn quá nhanh, thử lại sau ít phút.');
  }

  const lessonName = sourceRefs.map((ref) => ref.lessonName).filter(Boolean).join(', ') || 'Bài học';
  const generated = await generateReadingPassage({ words, lessonName, model, context });
  const passage = await saveReadingPassage({
    userId,
    sourceRefs,
    title: generated.title,
    titleMeaning: generated.titleMeaning,
    sourceWords: words,
    sentences: generated.sentences,
    questions: generated.questions,
  });
  return { passage, model: generated.model };
}

export async function generateFromLesson(
  userId: string,
  rawLessonId: unknown,
  rawBody: unknown
): Promise<{ passage: Awaited<ReturnType<typeof saveReadingPassage>>; model: string }> {
  const lessonId = str(rawLessonId).trim();
  const body = asBody(rawBody);
  const ownerId = str(body.ownerId).trim();
  if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
  if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

  const itemIds = parseReadingItemIds(body.itemIds);
  const model = parseReadingModel(body.model);
  return generatePassageFromSources(
    userId,
    [{ ownerId, lessonId, itemIds }],
    model,
    parseReadingContext(body.context) || undefined
  );
}

export async function generateFromSources(
  userId: string,
  rawBody: unknown
): Promise<{ passage: Awaited<ReturnType<typeof saveReadingPassage>>; model: string }> {
  const body = asBody(rawBody);
  const rawSources: unknown[] = Array.isArray(body.sources) ? body.sources : [];
  const sources: ReadingSourceInput[] = rawSources.map((raw) => {
    const item = asBody(raw);
    return {
      ownerId: str(item.ownerId).trim(),
      lessonId: str(item.lessonId).trim(),
      itemIds: parseReadingItemIds(item.itemIds),
    };
  });
  if (sources.some((source) => !source.ownerId || !source.lessonId)) {
    throw new ApiError(400, 'Thiếu ownerId/lessonId của một bài nguồn.');
  }
  return generatePassageFromSources(
    userId,
    sources,
    parseReadingModel(body.model),
    parseReadingContext(body.context) || undefined
  );
}

export function listModels() {
  return listReadingModels();
}

export function listMyPassages(userId: string) {
  return fetchMyReadingPassages(userId);
}

export function listPublicPassages(viewerId?: string) {
  return fetchPublicReadingPassages(viewerId);
}

export async function getPassageForViewer(rawId: unknown, viewerId?: string) {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
  return fetchReadingPassageForViewer(id, viewerId);
}

export async function sharePassage(
  userId: string,
  rawId: unknown,
  rawBody: unknown
): Promise<{ ok: true }> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
  const body = asBody(rawBody);
  const isPublic = body.isPublic === true;
  const rawShared: unknown[] = Array.isArray(body.sharedWith) ? body.sharedWith : [];
  if (rawShared.length > 100) throw new ApiError(400, 'Danh sách chia sẻ quá dài.');
  const sharedWith = rawShared.map((value) => str(value).trim()).filter(Boolean);
  await updateReadingPassageSharing(id, userId, isPublic, sharedWith);
  return { ok: true };
}

export async function listLessonPassages(
  userId: string,
  rawLessonId: unknown,
  rawOwnerId: unknown
) {
  const lessonId = str(rawLessonId).trim();
  const ownerId = str(rawOwnerId).trim();
  if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
  if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

  return fetchReadingPassages(userId, ownerId, lessonId);
}

export async function deletePassage(userId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
  const deleted = await deleteReadingPassage(userId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy đoạn văn.');
}

/** Câu hỏi hiểu đoạn văn: AI chấm câu trả lời tự luận và lưu lượt làm của user. */
export async function gradePassage(userId: string, rawId: unknown, rawBody: unknown) {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
  const body = asBody(rawBody);
  const passage = await fetchReadingPassageForViewer(id, userId);
  const questions = passage.questions || [];
  if (questions.length === 0) {
    throw new ApiError(400, 'Đoạn văn này chưa có câu hỏi. Hãy tạo đoạn văn mới.');
  }
  const rawAnswers: unknown[] = Array.isArray(body.answers) ? body.answers : [];
  const answers = questions.map((_, index) => str(rawAnswers[index]).trim().slice(0, 500));
  if (!allowReadingGrading(userId)) {
    throw new ApiError(429, 'Bạn chấm bài quá nhanh, thử lại sau ít phút.');
  }
  const result = await gradeReadingAnswers({
    title: passage.title,
    sentences: passage.sentences,
    questions,
    answers,
    model: parseReadingModel(body.model) || undefined,
  });
  const attempt = await saveReadingPassageAttempt({
    passageId: passage.id,
    userId,
    score: result.percent,
    answers,
    detail: result,
  });
  return { result, attempt };
}

export async function listPassageAttempts(userId: string, rawId: unknown) {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
  // Chỉ xem được lượt làm khi xem được chính đoạn văn đó.
  await fetchReadingPassageForViewer(id, userId);
  return fetchReadingPassageAttempts(userId, id);
}
