import { ApiError } from '../errors.js';
import {
  LessonVocabAnalysisEntry,
  VocabAnalysisWord,
  VocabWordAnalysis,
  VocabWordAnalysisPart,
  VocabWordAnalysisSimilar,
} from '../types.js';
import {
  isUndefinedTableError,
  jsonb,
  one,
  query,
  toApiError,
} from './client.js';

// ============================================================
// Phân tích từ vựng theo bài học — snapshot kết quả AI theo user + bài
// ============================================================

interface LessonVocabAnalysisRow {
  entries?: unknown;
  context_words?: unknown;
  generated_model?: string | null;
  generated_at?: string | null;
  updated_at?: string | null;
}

/** Bản ghi đầy đủ của snapshot (gồm contextWords nội bộ để gọi AI). */
export interface LessonVocabAnalysisRecord {
  entries: LessonVocabAnalysisEntry[];
  contextWords: VocabAnalysisWord[];
  generatedModel: string;
  generatedAt?: string;
  updatedAt?: string;
}

const MISSING_TABLE_MESSAGE =
  'Bảng Phân tích từ vựng theo bài chưa được tạo. Hãy chạy file supabase-lesson-vocab-analysis.sql trong Supabase SQL Editor.';

function wrapVocabAnalysisError(error: unknown): ApiError {
  if (isUndefinedTableError(error)) return new ApiError(500, MISSING_TABLE_MESSAGE);
  return toApiError(error, 500);
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : String(value ?? '');
}

function normalizeWords(raw: unknown): VocabAnalysisWord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: VocabAnalysisWord[] = [];
  for (const entry of raw) {
    const item = toRecord(entry);
    const hanzi = asString(item.hanzi).trim();
    if (!hanzi || seen.has(hanzi)) continue;
    seen.add(hanzi);
    result.push({
      hanzi,
      pinyin: asString(item.pinyin),
      meaning: asString(item.meaning),
    });
  }
  return result;
}

function normalizeAnalysisPart(raw: unknown): VocabWordAnalysisPart | null {
  const item = toRecord(raw);
  const text = asString(item.text).trim();
  if (!text) return null;
  return {
    text,
    pinyin: asString(item.pinyin),
    meaning: asString(item.meaning),
  };
}

function normalizeAnalysisSimilar(raw: unknown): VocabWordAnalysisSimilar | null {
  const item = toRecord(raw);
  const hanzi = asString(item.hanzi).trim();
  if (!hanzi) return null;
  return {
    hanzi,
    pinyin: asString(item.pinyin),
    meaning: asString(item.meaning),
    inLesson: Boolean(item.inLesson),
    reason: asString(item.reason),
  };
}

function normalizeWordAnalysis(raw: unknown): VocabWordAnalysis | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = toRecord(raw);
  const hanzi = asString(item.hanzi).trim();
  if (!hanzi) return null;
  return {
    hanzi,
    radicals: asString(item.radicals),
    parts: (Array.isArray(item.parts) ? item.parts : [])
      .map(normalizeAnalysisPart)
      .filter((part): part is VocabWordAnalysisPart => Boolean(part)),
    explanation: asString(item.explanation),
    similar: (Array.isArray(item.similar) ? item.similar : [])
      .map(normalizeAnalysisSimilar)
      .filter((similar): similar is VocabWordAnalysisSimilar => Boolean(similar)),
  };
}

function normalizeEntries(raw: unknown): LessonVocabAnalysisEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const result: LessonVocabAnalysisEntry[] = [];
  for (const entry of raw) {
    const item = toRecord(entry);
    const itemId = Number(item.itemId);
    const hanzi = asString(item.hanzi).trim();
    if (!Number.isInteger(itemId) || itemId <= 0 || !hanzi || seen.has(itemId)) continue;
    seen.add(itemId);
    result.push({
      itemId,
      hanzi,
      pinyin: asString(item.pinyin),
      meaning: asString(item.meaning),
      analysis: normalizeWordAnalysis(item.analysis),
    });
  }
  return result;
}

function rowToRecord(row: LessonVocabAnalysisRow): LessonVocabAnalysisRecord {
  return {
    entries: normalizeEntries(row.entries),
    contextWords: normalizeWords(row.context_words),
    generatedModel: asString(row.generated_model || ''),
    ...(row.generated_at ? { generatedAt: String(row.generated_at) } : {}),
    ...(row.updated_at ? { updatedAt: String(row.updated_at) } : {}),
  };
}

export async function fetchLessonVocabAnalysisRecord(
  userId: string,
  ownerId: string,
  lessonId: string
): Promise<LessonVocabAnalysisRecord | null> {
  let rows: LessonVocabAnalysisRow[];
  try {
    rows = await query<LessonVocabAnalysisRow>(
      `select entries, context_words, generated_model, generated_at, updated_at
       from public.lesson_vocab_analysis
       where user_id = $1::uuid and lesson_owner_id = $2::uuid and lesson_id = $3::text
       limit 1`,
      [userId, ownerId, lessonId]
    );
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  const row = one(rows);
  if (!row) return null;
  return rowToRecord(row);
}

export async function saveLessonVocabAnalysisSnapshot(
  userId: string,
  ownerId: string,
  lessonId: string,
  input: {
    entries: LessonVocabAnalysisEntry[];
    contextWords: VocabAnalysisWord[];
    generatedModel: string;
    generatedAt: string;
  }
): Promise<LessonVocabAnalysisRecord> {
  let rows: LessonVocabAnalysisRow[];
  try {
    rows = await query<LessonVocabAnalysisRow>(
      `insert into public.lesson_vocab_analysis
         (user_id, lesson_owner_id, lesson_id, entries, context_words,
          generated_model, generated_at, created_at, updated_at)
       values ($1::uuid, $2::uuid, $3::text, $4::jsonb, $5::jsonb, $6::text, $7::timestamptz, now(), now())
       on conflict (user_id, lesson_owner_id, lesson_id) do update set
         entries = excluded.entries,
         context_words = excluded.context_words,
         generated_model = excluded.generated_model,
         generated_at = excluded.generated_at,
         updated_at = now()
       returning entries, context_words, generated_model, generated_at, updated_at`,
      [
        userId,
        ownerId,
        lessonId,
        jsonb(input.entries),
        jsonb(input.contextWords),
        input.generatedModel,
        input.generatedAt,
      ]
    );
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  const row = one(rows);
  if (!row) throw new ApiError(500, 'Không lưu được kết quả phân tích từ vựng.');
  return rowToRecord(row);
}
