import { ApiError } from '../errors.js';
import { fetchLessonForViewer } from '../repositories/lessonRepository.js';
import {
  fetchLessonVocabAnalysisRecord,
  saveLessonVocabAnalysisSnapshot,
  type LessonVocabAnalysisRecord,
} from '../repositories/lessonVocabAnalysisRepository.js';
import {
  Lesson,
  LessonVocabAnalysis,
  LessonVocabAnalysisEntry,
  VocabAnalysisWord,
} from '../types.js';
import { asBody, str } from '../utils/validation.js';
import { parseReadingModel } from './reading.js';
import {
  MAX_VOCAB_ANALYSIS_ITEMS,
  allowVocabWordAnalysis,
  analyzeVocabWords,
} from './vocabWordAnalysis.js';

/** Số từ ngữ cảnh tối đa đưa vào prompt để ưu tiên từ tương đồng trong bài. */
const MAX_CONTEXT_WORDS = 300;

function parseLessonId(raw: unknown): string {
  const lessonId = str(raw).trim();
  if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
  return lessonId;
}

function parseOwnerId(raw: unknown): string {
  const ownerId = str(raw).trim();
  if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');
  return ownerId;
}

/** Lấy bài học nếu user xem được và đúng là bài từ vựng. */
async function fetchVocabLesson(
  ownerId: string,
  lessonId: string,
  userId: string,
  kindError: string
): Promise<Lesson> {
  const lesson = await fetchLessonForViewer(ownerId, lessonId, userId);
  if (lesson.kind !== 'vocab') throw new ApiError(400, kindError);
  return lesson;
}

/**
 * Ghép snapshot đã lưu với danh sách từ hiện tại của bài:
 * - từ mới thêm → chưa phân tích;
 * - từ bị xoá khỏi bài → bỏ khỏi danh sách;
 * - chữ Hán bị sửa → coi như chưa phân tích (tránh hiển thị kết quả của từ khác).
 */
function buildEntries(
  lesson: Lesson,
  saved: LessonVocabAnalysisEntry[]
): LessonVocabAnalysisEntry[] {
  const savedById = new Map<number, LessonVocabAnalysisEntry>();
  for (const entry of saved) savedById.set(entry.itemId, entry);

  const entries: LessonVocabAnalysisEntry[] = [];
  for (const item of lesson.items) {
    const hanzi = item.hanzi.trim();
    if (!hanzi) continue;
    const previous = savedById.get(item.id);
    entries.push({
      itemId: item.id,
      hanzi,
      pinyin: item.pinyin || '',
      meaning: item.meaning || '',
      analysis: previous && previous.hanzi === hanzi ? previous.analysis : null,
    });
  }
  return entries;
}

/** Ngữ cảnh ưu tiên từ trong lô trước, rồi các từ còn lại của bài. */
function buildContextWords(
  entries: LessonVocabAnalysisEntry[],
  targets: LessonVocabAnalysisEntry[]
): VocabAnalysisWord[] {
  const context: VocabAnalysisWord[] = [];
  const seen = new Set<string>();
  const push = (entry: LessonVocabAnalysisEntry) => {
    if (seen.has(entry.hanzi) || context.length >= MAX_CONTEXT_WORDS) return;
    seen.add(entry.hanzi);
    context.push({ hanzi: entry.hanzi, pinyin: entry.pinyin, meaning: entry.meaning });
  };
  for (const entry of targets) push(entry);
  for (const entry of entries) push(entry);
  return context;
}

function toDetail(
  ownerId: string,
  lessonId: string,
  entries: LessonVocabAnalysisEntry[],
  record?: LessonVocabAnalysisRecord
): LessonVocabAnalysis {
  return {
    lessonId,
    ownerId,
    entries,
    wordCount: entries.length,
    analyzedCount: entries.filter((entry) => entry.analysis !== null).length,
    generatedModel: record?.generatedModel || '',
    ...(record?.generatedAt ? { generatedAt: record.generatedAt } : {}),
    ...(record?.updatedAt ? { updatedAt: record.updatedAt } : {}),
  };
}

export async function getLessonVocabAnalysis(
  userId: string,
  rawLessonId: unknown,
  rawOwnerId: unknown
): Promise<LessonVocabAnalysis> {
  const lessonId = parseLessonId(rawLessonId);
  const ownerId = parseOwnerId(rawOwnerId);
  const lesson = await fetchVocabLesson(
    ownerId,
    lessonId,
    userId,
    'Chỉ xem được phân tích của bài học từ vựng.'
  );
  const record = await fetchLessonVocabAnalysisRecord(userId, ownerId, lessonId);
  const entries = buildEntries(lesson, record?.entries ?? []);
  return toDetail(ownerId, lessonId, entries, record ?? undefined);
}

/** Danh sách itemIds gửi lên (undefined = toàn bộ từ của bài). */
function parseItemIds(raw: unknown): number[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new ApiError(400, 'Danh sách từ cần phân tích không hợp lệ.');
  }
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const value of raw) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ApiError(400, 'Danh sách từ cần phân tích không hợp lệ.');
    }
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length === 0) throw new ApiError(400, 'Chưa chọn từ nào để phân tích.');
  return ids;
}

/**
 * Phân tích một lô tối đa 20 từ của bài từ vựng bằng AI rồi lưu snapshot theo bài.
 * Lỗi AI ném trước khi ghi DB nên kết quả đã lưu trước đó còn nguyên.
 */
export async function analyzeLessonVocabAnalysis(
  userId: string,
  rawLessonId: unknown,
  rawBody: unknown
): Promise<LessonVocabAnalysis> {
  const lessonId = parseLessonId(rawLessonId);
  const body = asBody(rawBody);
  const ownerId = parseOwnerId(body.ownerId);

  const lesson = await fetchVocabLesson(
    ownerId,
    lessonId,
    userId,
    'Chỉ phân tích được bài học từ vựng.'
  );
  const record = await fetchLessonVocabAnalysisRecord(userId, ownerId, lessonId);
  const entries = buildEntries(lesson, record?.entries ?? []);
  if (entries.length === 0) {
    throw new ApiError(400, 'Bài học chưa có từ vựng để phân tích.');
  }

  const rawIds = parseItemIds(body.itemIds);
  const requestedIds = rawIds ?? entries.map((entry) => entry.itemId);
  const indexById = new Map<number, number>();
  entries.forEach((entry, index) => indexById.set(entry.itemId, index));
  const targetIndexes: number[] = [];
  for (const id of requestedIds) {
    const index = indexById.get(id);
    if (index !== undefined) targetIndexes.push(index);
  }
  if (targetIndexes.length === 0) {
    throw new ApiError(400, 'Không tìm thấy từ vựng cần phân tích trong bài học.');
  }
  if (targetIndexes.length > MAX_VOCAB_ANALYSIS_ITEMS) {
    throw new ApiError(
      400,
      `Mỗi lần chỉ phân tích tối đa ${MAX_VOCAB_ANALYSIS_ITEMS} từ vựng.`
    );
  }

  const model = parseReadingModel(body.model);
  if (!allowVocabWordAnalysis(userId)) {
    throw new ApiError(429, 'Bạn phân tích từ vựng quá nhanh, thử lại sau ít phút.');
  }

  const targets = targetIndexes.map((index) => entries[index]);
  const contextWords = buildContextWords(entries, targets);
  const generated = await analyzeVocabWords({
    targets: targets.map((entry) => ({
      hanzi: entry.hanzi,
      pinyin: entry.pinyin,
      meaning: entry.meaning,
    })),
    contextWords,
    sourceName: lesson.name || undefined,
    model,
  });

  const nextEntries = entries.map((entry) => ({ ...entry }));
  generated.results.forEach((analysis, position) => {
    const index = targetIndexes[position];
    const entry = nextEntries[index];
    nextEntries[index] = {
      ...entry,
      analysis: { ...analysis, hanzi: entry.hanzi },
    };
  });

  const saved = await saveLessonVocabAnalysisSnapshot(userId, ownerId, lessonId, {
    entries: nextEntries,
    contextWords,
    generatedModel: generated.model,
    generatedAt: new Date().toISOString(),
  });
  return toDetail(ownerId, lessonId, nextEntries, saved);
}
