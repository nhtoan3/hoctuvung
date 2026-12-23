import { ApiError } from '../errors.js';
import { fetchLessonForViewer } from '../repositories/lessonRepository.js';
import {
  deleteVocabAnalysisFolder,
  deleteVocabAnalysisSet,
  fetchVocabAnalysisLibrary,
  fetchVocabAnalysisSetRecord,
  saveVocabAnalysisEntries,
  saveVocabAnalysisFolder,
  saveVocabAnalysisSet,
  type VocabAnalysisSetRecord,
  type VocabAnalysisSetSnapshot,
} from '../repositories/vocabAnalysisLibraryRepository.js';
import {
  VocabAnalysisEntry,
  VocabAnalysisSetDetail,
  VocabAnalysisSource,
  VocabAnalysisSourceRef,
  VocabAnalysisWord,
} from '../types.js';
import { asBody, str } from '../utils/validation.js';
import { parseReadingModel } from './reading.js';
import {
  MAX_VOCAB_ANALYSIS_ITEMS,
  allowVocabWordAnalysis,
  analyzeVocabWords,
} from './vocabWordAnalysis.js';

/** Giới hạn nguồn / từ của một bài phân tích (chống gọi AI quá nhiều). */
export const MAX_VOCAB_ANALYSIS_SOURCES = 20;
export const MAX_VOCAB_ANALYSIS_WORDS = 300;
/** Số từ ngữ cảnh tối đa lưu kèm bài phân tích để ưu tiên từ tương đồng. */
const MAX_CONTEXT_WORDS = 300;

export function getVocabAnalysisLibrary(userId: string) {
  return fetchVocabAnalysisLibrary(userId);
}

export async function createOrRenameVocabAnalysisFolder(userId: string, rawBody: unknown) {
  const body = asBody(rawBody);
  const id = str(body.id).trim();
  const name = str(body.name).trim().slice(0, 80);
  if (!name) throw new ApiError(400, 'Tên folder phân tích không được để trống.');
  return saveVocabAnalysisFolder(userId, { id: id || undefined, name });
}

export async function removeVocabAnalysisFolder(userId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Folder phân tích thiếu id.');
  const deleted = await deleteVocabAnalysisFolder(userId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy folder phân tích.');
}

export async function removeVocabAnalysisSet(userId: string, rawId: unknown): Promise<void> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Bài phân tích thiếu id.');
  const deleted = await deleteVocabAnalysisSet(userId, id);
  if (!deleted) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');
}

/** Danh sách nguồn gửi lên: gộp trùng theo ownerId+lessonId, sort/dedupe itemIds. */
function parseSources(raw: unknown): VocabAnalysisSource[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, { ownerId: string; lessonId: string; itemIds: Set<number> }>();
  for (const entry of raw) {
    const item = asBody(entry);
    const ownerId = str(item.ownerId).trim();
    const lessonId = str(item.lessonId).trim();
    if (!ownerId || !lessonId) {
      throw new ApiError(400, 'Thiếu ownerId/lessonId của một bài nguồn.');
    }
    const itemIds = (Array.isArray(item.itemIds) ? item.itemIds : [])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0);
    if (itemIds.length === 0) {
      throw new ApiError(400, 'Mỗi bài nguồn phải chọn ít nhất một từ vựng.');
    }
    const key = `${ownerId}:${lessonId}`;
    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = { ownerId, lessonId, itemIds: new Set<number>() };
      byKey.set(key, bucket);
    }
    for (const id of itemIds) bucket.itemIds.add(id);
  }
  const sources: VocabAnalysisSource[] = [...byKey.values()].map((bucket) => ({
    ownerId: bucket.ownerId,
    lessonId: bucket.lessonId,
    itemIds: [...bucket.itemIds].sort((a, b) => a - b),
  }));
  if (sources.length > MAX_VOCAB_ANALYSIS_SOURCES) {
    throw new ApiError(
      400,
      `Mỗi bài phân tích chỉ chọn tối đa ${MAX_VOCAB_ANALYSIS_SOURCES} bài học nguồn.`
    );
  }
  return sources;
}

function sourcesSignature(sources: VocabAnalysisSource[]): string {
  return [...sources]
    .map(
      (source) =>
        `${source.ownerId}:${source.lessonId}:${[...source.itemIds].sort((a, b) => a - b).join(',')}`
    )
    .sort()
    .join('|');
}

/** Resolve đúng từ đã chọn từ các bài nguồn (chỉ bài vocab + quyền xem của user). */
async function resolveSnapshot(
  userId: string,
  sources: VocabAnalysisSource[]
): Promise<{
  entries: VocabAnalysisEntry[];
  contextWords: VocabAnalysisWord[];
  sourceRefs: VocabAnalysisSourceRef[];
}> {
  const entries: VocabAnalysisEntry[] = [];
  const seenSelected = new Set<string>();
  const contextWords: VocabAnalysisWord[] = [];
  const seenContext = new Set<string>();
  const sourceRefs: VocabAnalysisSourceRef[] = [];
  const lessons: Awaited<ReturnType<typeof fetchLessonForViewer>>[] = [];

  const pushContext = (word: VocabAnalysisWord) => {
    if (seenContext.has(word.hanzi) || contextWords.length >= MAX_CONTEXT_WORDS) return;
    seenContext.add(word.hanzi);
    contextWords.push(word);
  };

  for (const source of sources) {
    const lesson = await fetchLessonForViewer(source.ownerId, source.lessonId, userId);
    if ((lesson.kind || 'vocab') !== 'vocab') {
      throw new ApiError(400, 'Chỉ chọn được từ vựng từ bài học từ vựng.');
    }
    lessons.push(lesson);
    sourceRefs.push({
      ownerId: source.ownerId,
      lessonId: source.lessonId,
      lessonName: lesson.name || '',
    });

    const byId = new Map(lesson.items.map((item) => [item.id, item]));
    for (const id of source.itemIds) {
      const item = byId.get(id);
      if (!item) continue;
      const hanzi = item.hanzi.trim();
      if (!hanzi || seenSelected.has(hanzi)) continue;
      if (entries.length >= MAX_VOCAB_ANALYSIS_WORDS) {
        throw new ApiError(
          400,
          `Mỗi bài phân tích chỉ chọn tối đa ${MAX_VOCAB_ANALYSIS_WORDS} từ vựng (sau khi gộp từ trùng).`
        );
      }
      seenSelected.add(hanzi);
      const word: VocabAnalysisWord = {
        hanzi,
        pinyin: item.pinyin || '',
        meaning: item.meaning || '',
      };
      entries.push({ ...word, analysis: null });
    }
  }

  if (entries.length === 0) {
    throw new ApiError(400, 'Không tìm thấy từ vựng đã chọn trong các bài nguồn.');
  }

  // Ngữ cảnh ưu tiên từ đã chọn trước, rồi mới tới các từ khác trong các bài nguồn.
  for (const entry of entries) {
    pushContext({ hanzi: entry.hanzi, pinyin: entry.pinyin, meaning: entry.meaning });
  }
  for (const lesson of lessons) {
    for (const item of lesson.items) {
      const hanzi = item.hanzi.trim();
      if (!hanzi) continue;
      pushContext({ hanzi, pinyin: item.pinyin || '', meaning: item.meaning || '' });
    }
  }

  return { entries, contextWords, sourceRefs };
}

function toPublicDetail(record: VocabAnalysisSetRecord): VocabAnalysisSetDetail {
  const { contextWords: _contextWords, ...detail } = record;
  return detail;
}

export async function createOrUpdateVocabAnalysisSet(
  userId: string,
  rawBody: unknown
): Promise<VocabAnalysisSetDetail> {
  const body = asBody(rawBody);
  const id = str(body.id).trim();
  const name = str(body.name).trim().slice(0, 120);
  if (!name) throw new ApiError(400, 'Tên bài phân tích không được để trống.');

  const model = parseReadingModel(body.model);
  const rawFolderId = body.folderId;
  const folderId =
    rawFolderId === null || rawFolderId === undefined ? '' : str(rawFolderId).trim();

  const existing = id ? await fetchVocabAnalysisSetRecord(userId, id) : null;
  if (id && !existing) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');

  const sourcesProvided = Array.isArray(body.sources);
  let sources: VocabAnalysisSource[];
  if (sourcesProvided) {
    sources = parseSources(body.sources);
    if (sources.length === 0) {
      throw new ApiError(400, 'Chọn ít nhất một bài từ vựng để phân tích.');
    }
  } else if (existing) {
    sources = existing.sources;
  } else {
    throw new ApiError(400, 'Chọn ít nhất một bài từ vựng để phân tích.');
  }

  // Chỉ tạo snapshot mới khi tạo bài hoặc lựa chọn nguồn thực sự đổi;
  // đổi tên / folder / model giữ nguyên kết quả đã lưu.
  const selectionChanged =
    !existing || sourcesSignature(sources) !== sourcesSignature(existing.sources);

  let snapshot: VocabAnalysisSetSnapshot | undefined;
  let sourceRefs: VocabAnalysisSourceRef[] = existing?.sourceRefs ?? [];
  if (selectionChanged) {
    const resolved = await resolveSnapshot(userId, sources);
    snapshot = { entries: resolved.entries, contextWords: resolved.contextWords };
    sourceRefs = resolved.sourceRefs;
  }

  const record = await saveVocabAnalysisSet(userId, {
    id: id || undefined,
    folderId: folderId || null,
    name,
    model,
    sources,
    sourceRefs,
    ...(snapshot ? { snapshot } : {}),
  });
  return toPublicDetail(record);
}

export async function fetchVocabAnalysisSetDetail(
  userId: string,
  rawId: unknown
): Promise<VocabAnalysisSetDetail> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Bài phân tích thiếu id.');
  const record = await fetchVocabAnalysisSetRecord(userId, id);
  if (!record) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');
  return toPublicDetail(record);
}

function parseAnalysisIndexes(raw: unknown, total: number): number[] {
  if (raw === undefined || raw === null) {
    return Array.from({ length: total }, (_, index) => index);
  }
  if (!Array.isArray(raw)) {
    throw new ApiError(400, 'Danh sách vị trí từ cần phân tích không hợp lệ.');
  }
  if (raw.length === 0) throw new ApiError(400, 'Chưa chọn từ nào để phân tích.');
  const seen = new Set<number>();
  const indexes: number[] = [];
  for (const value of raw) {
    const index = Number(value);
    if (!Number.isInteger(index) || index < 0 || index >= total) {
      throw new ApiError(400, 'Vị trí từ cần phân tích không hợp lệ.');
    }
    if (seen.has(index)) continue;
    seen.add(index);
    indexes.push(index);
  }
  if (indexes.length === 0) throw new ApiError(400, 'Chưa chọn từ nào để phân tích.');
  if (indexes.length > MAX_VOCAB_ANALYSIS_ITEMS) {
    throw new ApiError(
      400,
      `Mỗi lần chỉ phân tích tối đa ${MAX_VOCAB_ANALYSIS_ITEMS} từ vựng.`
    );
  }
  return indexes;
}

/**
 * Phân tích một lô tối đa 20 từ của bài phân tích đã lưu bằng AI,
 * rồi ghi đè kết quả vào snapshot. Lỗi AI không ghi đè snapshot cũ.
 */
export async function analyzeVocabAnalysisSet(
  userId: string,
  rawSetId: unknown,
  rawBody: unknown
): Promise<VocabAnalysisSetDetail> {
  const setId = str(rawSetId).trim();
  if (!setId) throw new ApiError(400, 'Bài phân tích thiếu id.');

  const record = await fetchVocabAnalysisSetRecord(userId, setId);
  if (!record) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');

  const body = asBody(rawBody);
  const entries = record.entries.map((entry) => ({ ...entry }));
  const indexes = parseAnalysisIndexes(body.indexes, entries.length);
  const reset = body.reset === true;
  if (reset) {
    for (const index of indexes) {
      entries[index] = { ...entries[index], analysis: null };
    }
  }

  if (!allowVocabWordAnalysis(userId)) {
    throw new ApiError(429, 'Bạn phân tích từ vựng quá nhanh, thử lại sau ít phút.');
  }

  const targets: VocabAnalysisWord[] = indexes.map((index) => ({
    hanzi: entries[index].hanzi,
    pinyin: entries[index].pinyin,
    meaning: entries[index].meaning,
  }));

  // Ném lỗi 502/503 nếu AI lỗi — lúc này chưa ghi DB nên snapshot cũ còn nguyên.
  const generated = await analyzeVocabWords({
    targets,
    contextWords: record.contextWords,
    model: record.model || undefined,
  });

  generated.results.forEach((analysis, position) => {
    const index = indexes[position];
    const entry = entries[index];
    entries[index] = {
      ...entry,
      analysis: { ...analysis, hanzi: entry.hanzi },
    };
  });

  const saved = await saveVocabAnalysisEntries(userId, record.id, {
    entries,
    generatedModel: generated.model,
    generatedAt: new Date().toISOString(),
  });
  return toPublicDetail(saved);
}
