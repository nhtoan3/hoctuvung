import { ApiError } from '../errors.js';
import {
  ReadingGradeResult,
  ReadingPassage,
  ReadingPassageAttempt,
  ReadingQuestion,
  ReadingSentence,
  ReadingSourceRef,
  ReadingSourceWord,
} from '../types.js';
import { jsonb, one, query, toApiError, withTransaction } from './client.js';
import { fetchAuthorNames } from './userRepository.js';

// ============================================================
// Đoạn văn luyện đọc (reading_passages)
// ============================================================

interface ReadingPassageRow {
  id: string;
  user_id: string;
  owner_id: string;
  lesson_id: string;
  source_refs: unknown;
  title: string;
  title_meaning: string;
  source_words: unknown;
  sentences: unknown;
  questions: unknown;
  is_public: boolean;
  created_at: string;
  updated_at: string;
}

const READING_COLUMNS =
  'id, user_id, owner_id, lesson_id, source_refs, title, title_meaning, source_words, sentences, questions, is_public, created_at, updated_at';

function normalizeReadingSourceRefs(raw: unknown): ReadingSourceRef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 200)
    .map((item) => ({
      ownerId: String(item.ownerId ?? '').trim(),
      lessonId: String(item.lessonId ?? '').trim(),
      lessonName: String(item.lessonName ?? '').trim().slice(0, 200),
    }))
    .filter((ref) => ref.ownerId !== '' && ref.lessonId !== '');
}

function normalizeReadingSourceWords(raw: unknown): ReadingSourceWord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 300)
    .map((item) => ({
      hanzi: String(item.hanzi ?? '').trim().slice(0, 200),
      pinyin: String(item.pinyin ?? '').trim().slice(0, 300),
      meaning: String(item.meaning ?? '').trim().slice(0, 500),
    }))
    .filter((word) => word.hanzi !== '');
}

function normalizeReadingSentences(raw: unknown): ReadingSentence[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 40)
    .map((item) => ({
      hanzi: String(item.hanzi ?? '').trim().slice(0, 200),
      pinyin: String(item.pinyin ?? '').trim().slice(0, 300),
      meaning: String(item.meaning ?? '').trim().slice(0, 500),
    }))
    .filter((sentence) => sentence.hanzi !== '');
}

function normalizeReadingQuestions(raw: unknown): ReadingQuestion[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 5)
    .map((item) => ({
      question: String(item.question ?? '').trim().slice(0, 300),
      answer: String(item.answer ?? '').trim().slice(0, 300),
    }))
    .filter((question) => question.question !== '' && question.answer !== '');
}

function rowToReadingPassage(row: ReadingPassageRow): ReadingPassage {
  const refs = normalizeReadingSourceRefs(row.source_refs);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    // Dòng cũ (trước bản mở rộng) chưa có source_refs: dùng bài nguồn đầu tiên.
    sourceRefs:
      refs.length > 0
        ? refs
        : [{ ownerId: String(row.owner_id), lessonId: String(row.lesson_id), lessonName: '' }],
    title: String(row.title || ''),
    titleMeaning: String(row.title_meaning || ''),
    sourceWords: normalizeReadingSourceWords(row.source_words),
    sentences: normalizeReadingSentences(row.sentences),
    questions: normalizeReadingQuestions(row.questions),
    isPublic: row.is_public === true,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at || row.created_at),
  };
}

/** Map passage_id -> danh sách user được chia sẻ (để gắn sharedWith cho chủ). */
async function fetchPassageSharesByCreator(userId: string): Promise<Map<string, string[]>> {
  let ownIds: string[];
  try {
    const ownRows = await query<{ id: string }>(
      'select id from public.reading_passages where user_id = $1::uuid',
      [userId]
    );
    ownIds = ownRows.map((row) => String(row.id));
  } catch (error) {
    throw toApiError(error, 500);
  }
  if (ownIds.length === 0) return new Map();

  try {
    const rows = await query<{ passage_id: string; shared_with_user_id: string }>(
      `select passage_id, shared_with_user_id from public.reading_passage_shares
       where passage_id = any($1::uuid[])`,
      [ownIds]
    );
    const shares = new Map<string, string[]>();
    for (const row of rows) {
      const key = String(row.passage_id);
      const list = shares.get(key) || [];
      list.push(String(row.shared_with_user_id));
      shares.set(key, list);
    }
    return shares;
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Lưu một đoạn văn luyện đọc do user tạo từ một hoặc nhiều bài nguồn. */
export async function saveReadingPassage(input: {
  userId: string;
  sourceRefs: ReadingSourceRef[];
  title: string;
  titleMeaning: string;
  sourceWords: ReadingSourceWord[];
  sentences: ReadingSentence[];
  questions?: ReadingQuestion[];
}): Promise<ReadingPassage> {
  const refs = input.sourceRefs
    .map((ref) => ({
      ownerId: String(ref.ownerId || '').trim(),
      lessonId: String(ref.lessonId || '').trim(),
      lessonName: String(ref.lessonName || '').trim().slice(0, 200),
    }))
    .filter((ref) => ref.ownerId !== '' && ref.lessonId !== '');
  if (refs.length === 0) throw new ApiError(400, 'Đoạn văn thiếu bài nguồn.');

  // AI không đặt được tiêu đề thì lấy nghĩa tiêu đề, cuối cùng là tên mặc định —
  // đoạn văn luôn có tên hiển thị giống một bài học (tạo qua popup tạo bài).
  const title = input.title.trim() || input.titleMeaning.trim() || 'Đoạn văn luyện đọc';

  // owner_id/lesson_id giữ bài nguồn đầu tiên (tương thích route theo bài cũ).
  try {
    const rows = await query<ReadingPassageRow>(
      `insert into public.reading_passages
         (user_id, owner_id, lesson_id, source_refs, title, title_meaning, source_words, sentences, questions, is_public)
       values ($1::uuid, $2::uuid, $3::text, $4::jsonb, $5::text, $6::text, $7::jsonb, $8::jsonb, $9::jsonb, false)
       returning ${READING_COLUMNS}`,
      [
        input.userId,
        refs[0].ownerId,
        refs[0].lessonId,
        jsonb(refs),
        title,
        input.titleMeaning,
        jsonb(input.sourceWords),
        jsonb(input.sentences),
        jsonb(input.questions || []),
      ]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được đoạn văn.');
    return { ...rowToReadingPassage(row), sharedWith: [] };
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Lịch sử đoạn văn của chính user từ một bài học (route cũ theo bài). */
export async function fetchReadingPassages(
  userId: string,
  ownerId: string,
  lessonId: string
): Promise<ReadingPassage[]> {
  let rows: ReadingPassageRow[];
  try {
    rows = await query<ReadingPassageRow>(
      `select ${READING_COLUMNS} from public.reading_passages
       where user_id = $1::uuid and owner_id = $2::uuid and lesson_id = $3::text
       order by created_at desc limit 20`,
      [userId, ownerId, lessonId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
  const shares = await fetchPassageSharesByCreator(userId);
  return rows.map((row) => ({
    ...rowToReadingPassage(row),
    sharedWith: shares.get(String(row.id)) || [],
  }));
}

/** Mọi đoạn văn của user + đoạn người khác chia sẻ riêng cho user. */
export async function fetchMyReadingPassages(viewerId: string): Promise<ReadingPassage[]> {
  let ownRows: ReadingPassageRow[];
  try {
    ownRows = await query<ReadingPassageRow>(
      `select ${READING_COLUMNS} from public.reading_passages
       where user_id = $1::uuid order by created_at desc limit 50`,
      [viewerId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
  const own = ownRows.map(rowToReadingPassage);
  const ownIds = new Set(own.map((passage) => passage.id));

  let shareRows: { passage_id: string }[];
  try {
    shareRows = await query<{ passage_id: string }>(
      'select passage_id from public.reading_passage_shares where shared_with_user_id = $1::uuid',
      [viewerId]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
  const sharedIds = [...new Set(shareRows.map((r) => String(r.passage_id)))].filter(
    (id) => !ownIds.has(id)
  );

  let shared: ReadingPassage[] = [];
  if (sharedIds.length > 0) {
    let sharedRows: ReadingPassageRow[];
    try {
      sharedRows = await query<ReadingPassageRow>(
        `select ${READING_COLUMNS} from public.reading_passages
         where id = any($1::uuid[]) order by created_at desc`,
        [sharedIds]
      );
    } catch (error) {
      throw toApiError(error, 500);
    }
    const authors = await fetchAuthorNames(viewerId);
    shared = sharedRows.map((row) => {
      const passage = rowToReadingPassage(row);
      return { ...passage, authorName: authors.get(passage.userId) || '' };
    });
  }

  const shares = await fetchPassageSharesByCreator(viewerId);
  const merged = [
    ...own.map((passage) => ({ ...passage, sharedWith: shares.get(passage.id) || [] })),
    ...shared,
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return merged.slice(0, 50);
}

/** Đoạn văn công khai mới nhất cho Trang chủ (không lộ sharedWith). */
export async function fetchPublicReadingPassages(viewerId?: string): Promise<ReadingPassage[]> {
  let rows: ReadingPassageRow[];
  try {
    rows = viewerId
      ? await query<ReadingPassageRow>(
          `select ${READING_COLUMNS} from public.reading_passages
           where is_public = true and user_id <> $1::uuid
           order by created_at desc limit 20`,
          [viewerId]
        )
      : await query<ReadingPassageRow>(
          `select ${READING_COLUMNS} from public.reading_passages
           where is_public = true order by created_at desc limit 20`
        );
  } catch (error) {
    throw toApiError(error, 500);
  }
  const authors = rows.length > 0 ? await fetchAuthorNames(viewerId) : new Map<string, string>();
  return rows.map((row) => {
    const passage = rowToReadingPassage(row);
    return {
      ...passage,
      authorName: viewerId && passage.userId === viewerId ? '' : authors.get(passage.userId) || '',
    };
  });
}

/** Lấy một đoạn văn để xem nếu người xem có quyền (chủ / công khai / được chia sẻ). */
export async function fetchReadingPassageForViewer(
  passageId: string,
  viewerId?: string
): Promise<ReadingPassage> {
  let row: ReadingPassageRow | null;
  try {
    const rows = await query<ReadingPassageRow>(
      `select ${READING_COLUMNS} from public.reading_passages where id = $1::uuid limit 1`,
      [passageId]
    );
    row = one(rows);
  } catch (error) {
    throw toApiError(error, 500);
  }
  if (!row) throw new ApiError(404, 'Không tìm thấy đoạn văn.');

  const passage = rowToReadingPassage(row);
  const isOwner = Boolean(viewerId) && passage.userId === viewerId;
  if (isOwner) {
    const shares = await fetchPassageSharesByCreator(viewerId!);
    return { ...passage, sharedWith: shares.get(passage.id) || [] };
  }
  if (!passage.isPublic) {
    if (!viewerId) throw new ApiError(403, 'Bạn không có quyền xem đoạn văn này.');
    let share: { shared_with_user_id: string } | null;
    try {
      const shareRows = await query<{ shared_with_user_id: string }>(
        `select shared_with_user_id from public.reading_passage_shares
         where passage_id = $1::uuid and shared_with_user_id = $2::uuid limit 1`,
        [passageId, viewerId]
      );
      share = one(shareRows);
    } catch (error) {
      throw toApiError(error, 500);
    }
    if (!share) throw new ApiError(403, 'Bạn không có quyền xem đoạn văn này.');
  }

  const authors = await fetchAuthorNames(viewerId);
  return { ...passage, authorName: authors.get(passage.userId) || '' };
}

/**
 * Đặt chế độ chia sẻ cho một đoạn văn: công khai (mọi người) hoặc danh sách
 * tài khoản cụ thể. Chỉ chủ sở hữu mới gọi được (đã kiểm tra ở route).
 */
export async function updateReadingPassageSharing(
  passageId: string,
  userId: string,
  isPublic: boolean,
  sharedWith: string[]
): Promise<void> {
  try {
    await withTransaction(async (run) => {
      const found = await run(
        'select id from public.reading_passages where user_id = $1::uuid and id = $2::uuid limit 1',
        [userId, passageId]
      );
      if (!found[0]) throw new ApiError(404, 'Không tìm thấy đoạn văn của bạn.');

      await run(
        `update public.reading_passages set is_public = $3::boolean, updated_at = $4::timestamptz
         where user_id = $1::uuid and id = $2::uuid`,
        [userId, passageId, isPublic, new Date().toISOString()]
      );
      await run('delete from public.reading_passage_shares where passage_id = $1::uuid', [
        passageId,
      ]);
      if (isPublic) return;

      const recipients = [...new Set(sharedWith)]
        .map((id) => String(id || '').trim())
        .filter((id) => id !== '' && id !== userId);
      if (recipients.length === 0) return;

      await run(
        `insert into public.reading_passage_shares (passage_id, shared_with_user_id)
         select $1::uuid, recipient from unnest($2::uuid[]) as recipient`,
        [passageId, recipients]
      );
    });
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Xoá một đoạn văn của chính user. */
export async function deleteReadingPassage(userId: string, id: string): Promise<boolean> {
  try {
    const rows = await query<{ id: string }>(
      'delete from public.reading_passages where user_id = $1::uuid and id = $2::uuid returning id',
      [userId, id]
    );
    return rows.length > 0;
  } catch (error) {
    throw toApiError(error, 500);
  }
}

// ============================================================
// Lượt làm câu hỏi đoạn văn (reading_passage_attempts)
// ============================================================

interface ReadingPassageAttemptRow {
  id: string;
  passage_id: string;
  user_id: string;
  score: number | null;
  answers: unknown;
  detail: unknown;
  created_at: string;
}

const READING_ATTEMPT_COLUMNS =
  'id, passage_id, user_id, score, answers, detail, created_at';

function normalizeReadingDetail(raw: unknown): ReadingGradeResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const detail = raw as Record<string, unknown>;
  if (!Array.isArray(detail.results)) return null;
  return {
    score: Number(detail.score) || 0,
    total: Number(detail.total) || 0,
    percent: Number(detail.percent) || 0,
    results: (detail.results as Record<string, unknown>[]).map((item) => ({
      index: Number(item.index) || 0,
      correct: item.correct === true,
      feedback: String(item.feedback ?? '').slice(0, 300),
      correctAnswer: String(item.correctAnswer ?? '').slice(0, 300),
    })),
    model: String(detail.model ?? ''),
  };
}

function rowToReadingPassageAttempt(row: ReadingPassageAttemptRow): ReadingPassageAttempt {
  return {
    id: String(row.id),
    passageId: String(row.passage_id),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    answers: Array.isArray(row.answers)
      ? (row.answers as unknown[]).slice(0, 5).map((value) => String(value ?? '').slice(0, 500))
      : [],
    detail: normalizeReadingDetail(row.detail),
    createdAt: String(row.created_at),
  };
}

/** Lưu một lượt trả lời câu hỏi đoạn văn của user kèm kết quả AI chấm. */
export async function saveReadingPassageAttempt(input: {
  passageId: string;
  userId: string;
  score: number;
  answers: string[];
  detail: ReadingGradeResult;
}): Promise<ReadingPassageAttempt> {
  try {
    const rows = await query<ReadingPassageAttemptRow>(
      `insert into public.reading_passage_attempts
         (passage_id, user_id, score, answers, detail)
       values ($1::uuid, $2::uuid, $3, $4::jsonb, $5::jsonb)
       returning ${READING_ATTEMPT_COLUMNS}`,
      [
        input.passageId,
        input.userId,
        input.score,
        jsonb(input.answers),
        jsonb(input.detail),
      ]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được lượt làm bài.');
    return rowToReadingPassageAttempt(row);
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Lịch sử làm câu hỏi của chính user cho một đoạn văn (mới nhất trước). */
export async function fetchReadingPassageAttempts(
  userId: string,
  passageId: string
): Promise<ReadingPassageAttempt[]> {
  try {
    const rows = await query<ReadingPassageAttemptRow>(
      `select ${READING_ATTEMPT_COLUMNS} from public.reading_passage_attempts
       where user_id = $1::uuid and passage_id = $2::uuid
       order by created_at desc limit 20`,
      [userId, passageId]
    );
    return rows.map(rowToReadingPassageAttempt);
  } catch (error) {
    throw toApiError(error, 500);
  }
}
