/**
 * Tìm kiếm toàn hệ thống (đợt 1 — server-side, không cần SQL/RPC mới).
 *
 * Backend gom dữ liệu người xem được phép thấy bằng các hàm fetch sẵn có
 * (`fetchOwnLessons`, `fetchSharedLessons`, `fetchPublicLessons`,
 * `fetchMyReadingPassages`, `fetchPublicReadingPassages`, `fetchLessonFolders`),
 * chuẩn hoá chuỗi (bỏ dấu tiếng Việt + thanh điệu pinyin), chấm điểm và cắt
 * giới hạn từng nhóm. Khách chỉ nhận nội dung công khai.
 */

import { ApiError } from '../errors.js';
import { fetchLessonFolders } from '../repositories/folderRepository.js';
import {
  fetchOwnLessons,
  fetchPublicLessons,
  fetchSharedLessons,
} from '../repositories/lessonRepository.js';
import {
  fetchMyReadingPassages,
  fetchPublicReadingPassages,
} from '../repositories/readingRepository.js';
import {
  GlobalSearchResult,
  Lesson,
  LessonFolder,
  ReadingPassage,
  SearchDialogueHit,
  SearchFolderHit,
  SearchLessonHit,
  SearchPassageHit,
  SearchWordHit,
} from '../types.js';

/** Số ký tự tối đa của từ khoá (tính cả chữ Hán). */
export const MAX_SEARCH_QUERY = 100;
/** Số kết quả tối đa mỗi nhóm do client yêu cầu. */
export const MAX_SEARCH_LIMIT = 50;
/** Số hit tối đa cho mỗi bài trong nhóm từ vựng / hội thoại (tránh 1 bài chiếm hết). */
const MAX_HITS_PER_LESSON = 2;
const SNIPPET_MAX = 160;

/** Chuẩn hoá từ khoá thô từ query string, ném 400 khi thiếu / quá dài. */
export function normalizeSearchQuery(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!value) throw new ApiError(400, 'Thiếu từ khoá tìm kiếm.');
  if (value.length > MAX_SEARCH_QUERY) {
    throw new ApiError(400, `Từ khoá tìm kiếm quá dài (tối đa ${MAX_SEARCH_QUERY} ký tự).`);
  }
  return value;
}

/**
 * Bỏ dấu tiếng Việt + thanh điệu pinyin, chữ thường, bỏ ký tự đặc biệt và số
 * (pinyin dạng `ni3 hao3` vẫn khớp `ni hao`). Giữ chữ Hán để tìm theo mặt chữ.
 */
export function normalizeForSearch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[0-9]/g, '')
    .replace(/[^a-z\s\u3400-\u9fff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compact(value: string): string {
  return value.replace(/\s+/g, '');
}

function clip(value: string, max = SNIPPET_MAX): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * Điểm khớp của một trường: khớp chính xác > bắt đầu bằng > chứa > chứa khi bỏ
 * khoảng trắng (pinyin `nihao` khớp `ni hao`). `weight` theo độ quan trọng của trường.
 */
function scoreField(query: string, queryCompact: string, value: string, weight: number): number {
  const text = normalizeForSearch(value);
  if (!text) return 0;

  const allowContains = query.length >= 2 || /[\u3400-\u9fff]/.test(query);
  let base = 0;
  if (text === query) {
    base = 100;
  } else if (text.startsWith(query)) {
    base = 80;
  } else if (allowContains && text.includes(query)) {
    base = 60;
    const position = text.indexOf(query);
    if (position > 0) base -= Math.min(position, 20);
  } else if (queryCompact.length >= 2 && compact(text).includes(queryCompact)) {
    base = 45;
  } else {
    return 0;
  }
  return base * weight;
}

interface Scored<T> {
  score: number;
  hit: T;
}

function takeTop<T>(items: Scored<T>[], limit: number): { hits: T[]; truncated: boolean } {
  const sorted = [...items].sort((a, b) => b.score - a.score);
  return { hits: sorted.slice(0, limit).map((entry) => entry.hit), truncated: sorted.length > limit };
}

function emptyResult(query: string): GlobalSearchResult {
  return {
    query,
    groups: { lessons: [], words: [], dialogue: [], passages: [], folders: [] },
    counts: { lessons: 0, words: 0, dialogue: 0, passages: 0, folders: 0 },
    truncated: false,
  };
}

async function loadVisibleLessons(viewerId?: string): Promise<Lesson[]> {
  if (!viewerId) return fetchPublicLessons();

  const [own, shared, publicLessons] = await Promise.all([
    fetchOwnLessons(viewerId),
    fetchSharedLessons(viewerId),
    fetchPublicLessons(viewerId),
  ]);

  const seen = new Set<string>();
  const merged: Lesson[] = [];
  for (const lesson of [...own, ...shared, ...publicLessons]) {
    const key = `${lesson.ownerId || ''}:${lesson.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(lesson);
  }
  return merged;
}

async function loadVisiblePassages(viewerId?: string): Promise<ReadingPassage[]> {
  if (!viewerId) return fetchPublicReadingPassages();

  const [mine, publicPassages] = await Promise.all([
    fetchMyReadingPassages(viewerId),
    fetchPublicReadingPassages(viewerId),
  ]);

  const seen = new Set<string>();
  const merged: ReadingPassage[] = [];
  for (const passage of [...mine, ...publicPassages]) {
    if (seen.has(passage.id)) continue;
    seen.add(passage.id);
    merged.push(passage);
  }
  return merged;
}

/** Folder là dữ liệu riêng của từng user; thiếu bảng join thì bỏ qua, không làm hỏng search. */
async function loadFolders(viewerId: string): Promise<LessonFolder[]> {
  try {
    return await fetchLessonFolders(viewerId);
  } catch {
    return [];
  }
}

function lessonHits(lessons: Lesson[], query: string, queryCompact: string, viewerId?: string) {
  const hits: Scored<SearchLessonHit>[] = [];
  for (const lesson of lessons) {
    const ownerId = String(lesson.ownerId || '');
    const score = scoreField(query, queryCompact, lesson.name, 1.25);
    if (score <= 0) continue;
    hits.push({
      score,
      hit: {
        ownerId,
        lessonId: lesson.id,
        name: lesson.name,
        kind: lesson.kind === 'dialogue' || lesson.kind === 'note' ? lesson.kind : 'vocab',
        itemCount: lesson.items.length,
        isPublic: Boolean(lesson.isPublic),
        authorName: lesson.authorName || '',
        isOwn: Boolean(viewerId) && ownerId === viewerId,
      },
    });
  }
  return hits;
}

function wordHits(lessons: Lesson[], query: string, queryCompact: string, viewerId?: string) {
  const hits: Scored<SearchWordHit>[] = [];
  for (const lesson of lessons) {
    const ownerId = String(lesson.ownerId || '');
    const local: Scored<SearchWordHit>[] = [];
    for (const item of lesson.items) {
      const score = Math.max(
        scoreField(query, queryCompact, item.hanzi, 1.3),
        scoreField(query, queryCompact, item.pinyin, 1.1),
        scoreField(query, queryCompact, item.meaning, 0.85),
        scoreField(query, queryCompact, item.radicals, 0.5)
      );
      if (score <= 0) continue;
      local.push({
        score,
        hit: {
          ownerId,
          lessonId: lesson.id,
          lessonName: lesson.name,
          hanzi: item.hanzi,
          pinyin: item.pinyin,
          meaning: item.meaning,
          isOwn: Boolean(viewerId) && ownerId === viewerId,
        },
      });
    }
    local.sort((a, b) => b.score - a.score);
    hits.push(...local.slice(0, MAX_HITS_PER_LESSON));
  }
  return hits;
}

function dialogueHits(lessons: Lesson[], query: string, queryCompact: string, viewerId?: string) {
  const hits: Scored<SearchDialogueHit>[] = [];
  for (const lesson of lessons) {
    const turns = lesson.dialogue?.turns || [];
    if (turns.length === 0) continue;
    const ownerId = String(lesson.ownerId || '');
    const local: Scored<SearchDialogueHit>[] = [];
    for (const turn of turns) {
      const score = Math.max(
        scoreField(query, queryCompact, turn.hanzi, 1.15),
        scoreField(query, queryCompact, turn.pinyin, 1),
        scoreField(query, queryCompact, turn.meaning, 0.8),
        scoreField(query, queryCompact, turn.speaker, 0.55)
      );
      if (score <= 0) continue;
      local.push({
        score,
        hit: {
          ownerId,
          lessonId: lesson.id,
          lessonName: lesson.name,
          speaker: turn.speaker,
          hanzi: turn.hanzi,
          pinyin: turn.pinyin,
          meaning: turn.meaning,
          isOwn: Boolean(viewerId) && ownerId === viewerId,
        },
      });
    }
    local.sort((a, b) => b.score - a.score);
    hits.push(...local.slice(0, MAX_HITS_PER_LESSON));
  }
  return hits;
}

function passageHits(passages: ReadingPassage[], query: string, queryCompact: string) {
  const hits: Scored<SearchPassageHit>[] = [];
  for (const passage of passages) {
    let score = Math.max(
      scoreField(query, queryCompact, passage.title, 1.25),
      scoreField(query, queryCompact, passage.titleMeaning, 0.9)
    );
    let snippet = '';

    for (const sentence of passage.sentences || []) {
      const sentenceScore = Math.max(
        scoreField(query, queryCompact, sentence.hanzi, 1.1),
        scoreField(query, queryCompact, sentence.pinyin, 0.9),
        scoreField(query, queryCompact, sentence.meaning, 0.7)
      );
      if (sentenceScore > score) {
        score = sentenceScore;
        snippet = `${sentence.hanzi}${sentence.meaning ? ` — ${sentence.meaning}` : ''}`;
      }
    }

    if (score <= 0) continue;
    if (!snippet) {
      const first = passage.sentences?.[0];
      snippet = first ? `${first.hanzi}${first.meaning ? ` — ${first.meaning}` : ''}` : passage.titleMeaning;
    }

    hits.push({
      score,
      hit: {
        id: passage.id,
        title: passage.title,
        titleMeaning: passage.titleMeaning,
        snippet: clip(snippet),
        isPublic: passage.isPublic,
        authorName: passage.authorName || '',
      },
    });
  }
  return hits;
}

function folderHits(folders: LessonFolder[], query: string, queryCompact: string) {
  const hits: Scored<SearchFolderHit>[] = [];
  for (const folder of folders) {
    const score = scoreField(query, queryCompact, folder.name, 1);
    if (score <= 0) continue;
    hits.push({
      score,
      hit: {
        id: folder.id,
        name: folder.name,
        lessonCount: folder.items.length,
        passageCount: folder.passageIds?.length || 0,
      },
    });
  }
  return hits;
}

/**
 * Tìm toàn bộ dữ liệu người xem được phép thấy.
 *
 * @param viewerId id user từ token (undefined = khách, chỉ thấy nội dung công khai).
 * @param query từ khoá đã qua `normalizeSearchQuery`.
 * @param limit số kết quả tối đa mỗi nhóm (1..50).
 */
export async function searchAll(
  viewerId: string | undefined,
  query: string,
  limit = 10
): Promise<GlobalSearchResult> {
  const normalized = normalizeForSearch(query);
  if (!normalized) return emptyResult(query);

  const queryCompact = compact(normalized);
  const safeLimit = Math.max(1, Math.min(Math.floor(limit) || 10, MAX_SEARCH_LIMIT));

  const [lessons, passages, folders] = await Promise.all([
    loadVisibleLessons(viewerId),
    loadVisiblePassages(viewerId),
    viewerId ? loadFolders(viewerId) : Promise.resolve([] as LessonFolder[]),
  ]);

  const lessonsTop = takeTop(lessonHits(lessons, normalized, queryCompact, viewerId), safeLimit);
  const wordsTop = takeTop(wordHits(lessons, normalized, queryCompact, viewerId), safeLimit);
  const dialogueTop = takeTop(dialogueHits(lessons, normalized, queryCompact, viewerId), safeLimit);
  const passagesTop = takeTop(passageHits(passages, normalized, queryCompact), safeLimit);
  const foldersTop = takeTop(folderHits(folders, normalized, queryCompact), safeLimit);

  return {
    query,
    groups: {
      lessons: lessonsTop.hits,
      words: wordsTop.hits,
      dialogue: dialogueTop.hits,
      passages: passagesTop.hits,
      folders: foldersTop.hits,
    },
    counts: {
      lessons: lessonsTop.hits.length,
      words: wordsTop.hits.length,
      dialogue: dialogueTop.hits.length,
      passages: passagesTop.hits.length,
      folders: foldersTop.hits.length,
    },
    truncated:
      lessonsTop.truncated ||
      wordsTop.truncated ||
      dialogueTop.truncated ||
      passagesTop.truncated ||
      foldersTop.truncated,
  };
}
