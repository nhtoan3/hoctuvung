import { Prisma } from '@prisma/client';
import { ApiError } from '../errors.js';
import {
  LessonVocabAnalysisEntry,
  VocabAnalysisWord,
  VocabWordAnalysis,
  VocabWordAnalysisPart,
  VocabWordAnalysisSimilar,
} from '../types.js';
import { getPrisma, isUndefinedTableError, toApiError } from './client.js';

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

interface LessonVocabAnalysisModelRow {
  entries: unknown;
  context_words: unknown;
  generated_model: string;
  generated_at: Date | null;
  updated_at: Date;
}

function modelRowToRow(row: LessonVocabAnalysisModelRow): LessonVocabAnalysisRow {
  return {
    entries: row.entries,
    context_words: row.context_words,
    generated_model: row.generated_model,
    generated_at: row.generated_at ? row.generated_at.toISOString() : null,
    updated_at: row.updated_at.toISOString(),
  };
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
  let row: LessonVocabAnalysisModelRow | null;
  try {
    row = await getPrisma().lessonVocabAnalysis.findUnique({
      where: {
        user_id_lesson_owner_id_lesson_id: {
          user_id: userId,
          lesson_owner_id: ownerId,
          lesson_id: lessonId,
        },
      },
      select: {
        entries: true,
        context_words: true,
        generated_model: true,
        generated_at: true,
        updated_at: true,
      },
    });
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  if (!row) return null;
  return rowToRecord(modelRowToRow(row));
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
  const key = {
    user_id: userId,
    lesson_owner_id: ownerId,
    lesson_id: lessonId,
  };
  const data = {
    entries: input.entries as unknown as Prisma.InputJsonValue,
    context_words: input.contextWords as unknown as Prisma.InputJsonValue,
    generated_model: input.generatedModel,
    generated_at: new Date(input.generatedAt),
  };
  let row: LessonVocabAnalysisModelRow;
  try {
    row = await getPrisma().lessonVocabAnalysis.upsert({
      where: { user_id_lesson_owner_id_lesson_id: key },
      create: { ...key, ...data },
      update: { ...data, updated_at: new Date() },
      select: {
        entries: true,
        context_words: true,
        generated_model: true,
        generated_at: true,
        updated_at: true,
      },
    });
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  return rowToRecord(modelRowToRow(row));
}
