import { ApiError } from '../errors.js';
import {
  VocabAnalysisEntry,
  VocabAnalysisFolder,
  VocabAnalysisSet,
  VocabAnalysisSetDetail,
  VocabAnalysisSource,
  VocabAnalysisSourceRef,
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
  withTransaction,
} from './client.js';

// ============================================================
// Thư viện Phân tích từ vựng: folder + bài phân tích lưu snapshot
// ============================================================

interface VocabAnalysisFolderRow {
  id: string;
  user_id: string;
  name: string;
  created_at: number | string;
}

interface VocabAnalysisSetRow {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  model: string;
  sources?: unknown;
  source_refs?: unknown;
  entries?: unknown;
  context_words?: unknown;
  generated_model?: string;
  generated_at?: string | null;
  created_at: number | string;
  updated_at?: string;
  word_count?: number | string;
  analyzed_count?: number | string;
}

/** Bản ghi đầy đủ của một bài phân tích (gồm ngữ cảnh nội bộ để gọi AI). */
export interface VocabAnalysisSetRecord extends VocabAnalysisSetDetail {
  contextWords: VocabAnalysisWord[];
}

export interface VocabAnalysisSetSnapshot {
  entries: VocabAnalysisEntry[];
  contextWords: VocabAnalysisWord[];
}

const MISSING_TABLE_MESSAGE =
  'Bảng thư viện Phân tích từ vựng chưa được tạo. Hãy chạy file supabase-vocab-analysis-library.sql trong Supabase SQL Editor.';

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

function normalizeSources(raw: unknown): VocabAnalysisSource[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: VocabAnalysisSource[] = [];
  for (const entry of raw) {
    const item = toRecord(entry);
    const ownerId = asString(item.ownerId).trim();
    const lessonId = asString(item.lessonId).trim();
    if (!ownerId || !lessonId) continue;
    const itemIds = [
      ...new Set(
        (Array.isArray(item.itemIds) ? item.itemIds : [])
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value > 0)
      ),
    ].sort((a, b) => a - b);
    if (itemIds.length === 0) continue;
    const key = `${ownerId}:${lessonId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ ownerId, lessonId, itemIds });
  }
  return result;
}

function normalizeSourceRefs(raw: unknown): VocabAnalysisSourceRef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: VocabAnalysisSourceRef[] = [];
  for (const entry of raw) {
    const item = toRecord(entry);
    const ownerId = asString(item.ownerId).trim();
    const lessonId = asString(item.lessonId).trim();
    if (!ownerId || !lessonId) continue;
    const key = `${ownerId}:${lessonId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      ownerId,
      lessonId,
      lessonName: asString(item.lessonName),
    });
  }
  return result;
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
    parts: (Array.isArray(item.parts) ? item.parts : [])
      .map(normalizeAnalysisPart)
      .filter((part): part is VocabWordAnalysisPart => Boolean(part)),
    explanation: asString(item.explanation),
    similar: (Array.isArray(item.similar) ? item.similar : [])
      .map(normalizeAnalysisSimilar)
      .filter((similar): similar is VocabWordAnalysisSimilar => Boolean(similar)),
  };
}

function normalizeEntries(raw: unknown): VocabAnalysisEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: VocabAnalysisEntry[] = [];
  for (const entry of raw) {
    const item = toRecord(entry);
    const hanzi = asString(item.hanzi).trim();
    if (!hanzi || seen.has(hanzi)) continue;
    seen.add(hanzi);
    result.push({
      hanzi,
      pinyin: asString(item.pinyin),
      meaning: asString(item.meaning),
      analysis: normalizeWordAnalysis(item.analysis),
    });
  }
  return result;
}

function rowToFolder(row: VocabAnalysisFolderRow): VocabAnalysisFolder {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    createdAt: Number(row.created_at) || Date.now(),
  };
}

function rowToSet(
  row: VocabAnalysisSetRow,
  entries?: VocabAnalysisEntry[]
): VocabAnalysisSet {
  const sources = normalizeSources(row.sources);
  const sourceRefs = normalizeSourceRefs(row.source_refs);
  const normalizedEntries = entries ?? (row.entries !== undefined ? normalizeEntries(row.entries) : null);
  const wordCount =
    normalizedEntries !== null
      ? normalizedEntries.length
      : Math.max(0, Number(row.word_count) || 0);
  const analyzedCount =
    normalizedEntries !== null
      ? normalizedEntries.filter((entry) => entry.analysis !== null).length
      : Math.max(0, Number(row.analyzed_count) || 0);
  return {
    id: String(row.id),
    folderId: row.folder_id ? String(row.folder_id) : null,
    name: String(row.name || ''),
    model: String(row.model || ''),
    sources,
    sourceRefs,
    wordCount,
    analyzedCount,
    generatedModel: String(row.generated_model || ''),
    ...(row.generated_at ? { generatedAt: String(row.generated_at) } : {}),
    createdAt: Number(row.created_at) || Date.now(),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function rowToSetRecord(row: VocabAnalysisSetRow): VocabAnalysisSetRecord {
  const entries = normalizeEntries(row.entries);
  return {
    ...rowToSet(row, entries),
    entries,
    contextWords: normalizeWords(row.context_words),
  };
}

const SET_METADATA_COLUMNS = `
  id, user_id, folder_id, name, model, sources, source_refs,
  generated_model, generated_at, created_at, updated_at,
  jsonb_array_length(entries) as word_count,
  (
    select count(*)::int
    from jsonb_array_elements(entries) as item
    where item->'analysis' is not null and item->'analysis' <> 'null'::jsonb
  ) as analyzed_count
`;

const SET_DETAIL_COLUMNS = `${SET_METADATA_COLUMNS}, entries, context_words`;

async function assertOwnVocabAnalysisFolder(userId: string, folderId: string): Promise<void> {
  let data: { id: string } | null;
  try {
    const rows = await query<{ id: string }>(
      `select id from public.vocab_analysis_folders
       where user_id = $1::uuid and id = $2::text limit 1`,
      [userId, folderId]
    );
    data = one(rows);
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  if (!data) throw new ApiError(404, 'Không tìm thấy folder phân tích của bạn.');
}

export async function fetchVocabAnalysisLibrary(
  userId: string
): Promise<{ folders: VocabAnalysisFolder[]; sets: VocabAnalysisSet[] }> {
  let folderRows: VocabAnalysisFolderRow[];
  let setRows: VocabAnalysisSetRow[];
  try {
    folderRows = await query<VocabAnalysisFolderRow>(
      `select id, user_id, name, created_at from public.vocab_analysis_folders
       where user_id = $1::uuid order by created_at asc`,
      [userId]
    );
    setRows = await query<VocabAnalysisSetRow>(
      `select ${SET_METADATA_COLUMNS} from public.vocab_analysis_sets
       where user_id = $1::uuid order by created_at asc`,
      [userId]
    );
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  return {
    folders: folderRows.map(rowToFolder),
    sets: setRows.map((row) => rowToSet(row)),
  };
}

export async function saveVocabAnalysisFolder(
  userId: string,
  input: { id?: string; name: string }
): Promise<VocabAnalysisFolder> {
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw new ApiError(400, 'Tên folder phân tích không được để trống.');

  const id = String(input.id || '').trim();
  if (id) {
    let data: VocabAnalysisFolderRow | null;
    try {
      const rows = await query<VocabAnalysisFolderRow>(
        `update public.vocab_analysis_folders
         set name = $3::text, updated_at = $4::timestamptz
         where user_id = $1::uuid and id = $2::text
         returning id, user_id, name, created_at`,
        [userId, id, name, new Date().toISOString()]
      );
      data = one(rows);
    } catch (error) {
      throw wrapVocabAnalysisError(error);
    }
    if (!data) throw new ApiError(404, 'Không tìm thấy folder phân tích của bạn.');
    return rowToFolder(data);
  }

  const createdAt = Date.now();
  const newId = `va-folder-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const rows = await query<VocabAnalysisFolderRow>(
      `insert into public.vocab_analysis_folders (id, user_id, name, created_at)
       values ($1::text, $2::uuid, $3::text, $4::bigint)
       returning id, user_id, name, created_at`,
      [newId, userId, name, createdAt]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được folder phân tích.');
    return rowToFolder(row);
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
}

export async function deleteVocabAnalysisFolder(
  userId: string,
  folderId: string
): Promise<boolean> {
  try {
    return await withTransaction(async (run) => {
      // Chủ động đưa các bài phân tích trong folder về "chưa xếp folder".
      await run(
        `update public.vocab_analysis_sets
         set folder_id = null, updated_at = $3::timestamptz
         where user_id = $1::uuid and folder_id = $2::text`,
        [userId, folderId, new Date().toISOString()]
      );
      const rows = await run<{ id: string }>(
        `delete from public.vocab_analysis_folders
         where user_id = $1::uuid and id = $2::text returning id`,
        [userId, folderId]
      );
      return rows.length > 0;
    });
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
}

export async function saveVocabAnalysisSet(
  userId: string,
  input: {
    id?: string;
    folderId?: string | null;
    name: string;
    model: string;
    sources: VocabAnalysisSource[];
    sourceRefs: VocabAnalysisSourceRef[];
    /** Chỉ truyền khi tạo mới hoặc đổi lựa chọn từ (cần thay snapshot). */
    snapshot?: VocabAnalysisSetSnapshot;
  }
): Promise<VocabAnalysisSetRecord> {
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new ApiError(400, 'Tên bài phân tích không được để trống.');

  const folderId = input.folderId ? String(input.folderId).trim() : '';
  if (folderId) await assertOwnVocabAnalysisFolder(userId, folderId);
  const folderValue = folderId || null;

  const id = String(input.id || '').trim();
  if (id) {
    const sets = [
      'folder_id = $3::text',
      'name = $4::text',
      'model = $5::text',
    ];
    const params: unknown[] = [userId, id, folderValue, name, input.model];
    if (input.snapshot) {
      sets.push(
        'sources = $6::jsonb',
        'source_refs = $7::jsonb',
        'entries = $8::jsonb',
        'context_words = $9::jsonb',
        "generated_model = ''::text",
        'generated_at = null'
      );
      params.push(
        jsonb(input.sources),
        jsonb(input.sourceRefs),
        jsonb(input.snapshot.entries),
        jsonb(input.snapshot.contextWords)
      );
    }
    sets.push(`updated_at = $${params.length + 1}::timestamptz`);
    params.push(new Date().toISOString());

    try {
      const rows = await query<{ id: string }>(
        `update public.vocab_analysis_sets
         set ${sets.join(', ')}
         where user_id = $1::uuid and id = $2::text
         returning id`,
        params
      );
      if (!one(rows)) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');
    } catch (error) {
      throw wrapVocabAnalysisError(error);
    }
    const record = await fetchVocabAnalysisSetRecord(userId, id);
    if (!record) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');
    return record;
  }

  const createdAt = Date.now();
  const newId = `va-set-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  const snapshot = input.snapshot ?? { entries: [], contextWords: [] };
  try {
    const rows = await query<{ id: string }>(
      `insert into public.vocab_analysis_sets
         (id, user_id, folder_id, name, model, sources, source_refs,
          entries, context_words, generated_model, generated_at, created_at)
       values ($1::text, $2::uuid, $3::text, $4::text, $5::text,
               $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb,
               ''::text, null, $10::bigint)
       returning id`,
      [
        newId,
        userId,
        folderValue,
        name,
        input.model,
        jsonb(input.sources),
        jsonb(input.sourceRefs),
        jsonb(snapshot.entries),
        jsonb(snapshot.contextWords),
        createdAt,
      ]
    );
    if (!one(rows)) throw new ApiError(500, 'Không lưu được bài phân tích.');
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  const record = await fetchVocabAnalysisSetRecord(userId, newId);
  if (!record) throw new ApiError(500, 'Không lưu được bài phân tích.');
  return record;
}

export async function deleteVocabAnalysisSet(
  userId: string,
  setId: string
): Promise<boolean> {
  try {
    const rows = await query<{ id: string }>(
      `delete from public.vocab_analysis_sets
       where user_id = $1::uuid and id = $2::text returning id`,
      [userId, setId]
    );
    return rows.length > 0;
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
}

/** Đọc một bài phân tích đầy đủ (entries + contextWords) của chính user. */
export async function fetchVocabAnalysisSetRecord(
  userId: string,
  setId: string
): Promise<VocabAnalysisSetRecord | null> {
  try {
    const rows = await query<VocabAnalysisSetRow>(
      `select ${SET_DETAIL_COLUMNS} from public.vocab_analysis_sets
       where user_id = $1::uuid and id = $2::text limit 1`,
      [userId, setId]
    );
    const row = one(rows);
    return row ? rowToSetRecord(row) : null;
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
}

/** Ghi snapshot kết quả AI mới cho một bài phân tích của chính user. */
export async function saveVocabAnalysisEntries(
  userId: string,
  setId: string,
  input: {
    entries: VocabAnalysisEntry[];
    generatedModel: string;
    generatedAt: string;
  }
): Promise<VocabAnalysisSetRecord> {
  try {
    const rows = await query<{ id: string }>(
      `update public.vocab_analysis_sets
       set entries = $3::jsonb,
           generated_model = $4::text,
           generated_at = $5::timestamptz,
           updated_at = $6::timestamptz
       where user_id = $1::uuid and id = $2::text
       returning id`,
      [
        userId,
        setId,
        jsonb(input.entries),
        input.generatedModel,
        input.generatedAt,
        new Date().toISOString(),
      ]
    );
    if (!one(rows)) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');
  } catch (error) {
    throw wrapVocabAnalysisError(error);
  }
  const record = await fetchVocabAnalysisSetRecord(userId, setId);
  if (!record) throw new ApiError(404, 'Không tìm thấy bài phân tích của bạn.');
  return record;
}
