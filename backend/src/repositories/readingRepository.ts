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
import { client } from './client.js';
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
  const { data: ownRows, error: ownError } = await client()
    .from('reading_passages')
    .select('id')
    .eq('user_id', userId);
  if (ownError) throw new ApiError(500, ownError.message);
  const ownIds = ((ownRows || []) as { id: string }[]).map((row) => String(row.id));
  if (ownIds.length === 0) return new Map();

  const { data, error } = await client()
    .from('reading_passage_shares')
    .select('passage_id, shared_with_user_id')
    .in('passage_id', ownIds);
  if (error) throw new ApiError(500, error.message);

  const shares = new Map<string, string[]>();
  for (const row of (data || []) as { passage_id: string; shared_with_user_id: string }[]) {
    const key = String(row.passage_id);
    const list = shares.get(key) || [];
    list.push(String(row.shared_with_user_id));
    shares.set(key, list);
  }
  return shares;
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
  const { data, error } = await client()
    .from('reading_passages')
    .insert({
      user_id: input.userId,
      owner_id: refs[0].ownerId,
      lesson_id: refs[0].lessonId,
      source_refs: refs,
      title,
      title_meaning: input.titleMeaning,
      source_words: input.sourceWords,
      sentences: input.sentences,
      questions: input.questions || [],
      is_public: false,
    })
    .select(READING_COLUMNS)
    .single();
  if (error) throw new ApiError(500, error.message);
  return { ...rowToReadingPassage(data as ReadingPassageRow), sharedWith: [] };
}

/** Lịch sử đoạn văn của chính user từ một bài học (route cũ theo bài). */
export async function fetchReadingPassages(
  userId: string,
  ownerId: string,
  lessonId: string
): Promise<ReadingPassage[]> {
  const { data, error } = await client()
    .from('reading_passages')
    .select(READING_COLUMNS)
    .eq('user_id', userId)
    .eq('owner_id', ownerId)
    .eq('lesson_id', lessonId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new ApiError(500, error.message);
  const shares = await fetchPassageSharesByCreator(userId);
  return ((data || []) as ReadingPassageRow[]).map((row) => ({
    ...rowToReadingPassage(row),
    sharedWith: shares.get(String(row.id)) || [],
  }));
}

/** Mọi đoạn văn của user + đoạn người khác chia sẻ riêng cho user. */
export async function fetchMyReadingPassages(viewerId: string): Promise<ReadingPassage[]> {
  const { data, error } = await client()
    .from('reading_passages')
    .select(READING_COLUMNS)
    .eq('user_id', viewerId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new ApiError(500, error.message);
  const own = ((data || []) as ReadingPassageRow[]).map(rowToReadingPassage);
  const ownIds = new Set(own.map((passage) => passage.id));

  const { data: shareRows, error: shareError } = await client()
    .from('reading_passage_shares')
    .select('passage_id')
    .eq('shared_with_user_id', viewerId);
  if (shareError) throw new ApiError(500, shareError.message);
  const sharedIds = [...new Set(((shareRows || []) as { passage_id: string }[]).map((r) => String(r.passage_id)))].filter(
    (id) => !ownIds.has(id)
  );

  let shared: ReadingPassage[] = [];
  if (sharedIds.length > 0) {
    const { data: sharedData, error: sharedDataError } = await client()
      .from('reading_passages')
      .select(READING_COLUMNS)
      .in('id', sharedIds)
      .order('created_at', { ascending: false });
    if (sharedDataError) throw new ApiError(500, sharedDataError.message);
    const authors = await fetchAuthorNames(viewerId);
    shared = ((sharedData || []) as ReadingPassageRow[]).map((row) => {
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
  let query = client()
    .from('reading_passages')
    .select(READING_COLUMNS)
    .eq('is_public', true);
  if (viewerId) query = query.neq('user_id', viewerId);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(20);
  if (error) throw new ApiError(500, error.message);
  const rows = (data || []) as ReadingPassageRow[];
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
  const { data, error } = await client()
    .from('reading_passages')
    .select(READING_COLUMNS)
    .eq('id', passageId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy đoạn văn.');

  const passage = rowToReadingPassage(data as ReadingPassageRow);
  const isOwner = Boolean(viewerId) && passage.userId === viewerId;
  if (isOwner) {
    const shares = await fetchPassageSharesByCreator(viewerId!);
    return { ...passage, sharedWith: shares.get(passage.id) || [] };
  }
  if (!passage.isPublic) {
    if (!viewerId) throw new ApiError(403, 'Bạn không có quyền xem đoạn văn này.');
    const { data: share, error: shareError } = await client()
      .from('reading_passage_shares')
      .select('shared_with_user_id')
      .eq('passage_id', passageId)
      .eq('shared_with_user_id', viewerId)
      .maybeSingle();
    if (shareError) throw new ApiError(500, shareError.message);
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
  const { data, error } = await client()
    .from('reading_passages')
    .select('id')
    .eq('user_id', userId)
    .eq('id', passageId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy đoạn văn của bạn.');

  const { error: updateError } = await client()
    .from('reading_passages')
    .update({ is_public: isPublic, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', passageId);
  if (updateError) throw new ApiError(500, updateError.message);

  const { error: clearError } = await client()
    .from('reading_passage_shares')
    .delete()
    .eq('passage_id', passageId);
  if (clearError) throw new ApiError(500, clearError.message);

  if (isPublic) return;

  const recipients = [...new Set(sharedWith)]
    .map((id) => String(id || '').trim())
    .filter((id) => id !== '' && id !== userId);
  if (recipients.length === 0) return;

  const { error: insertError } = await client().from('reading_passage_shares').insert(
    recipients.map((recipient) => ({
      passage_id: passageId,
      shared_with_user_id: recipient,
    }))
  );
  if (insertError) throw new ApiError(500, insertError.message);
}

/** Xoá một đoạn văn của chính user. */
export async function deleteReadingPassage(userId: string, id: string): Promise<boolean> {
  const { data, error } = await client()
    .from('reading_passages')
    .delete()
    .eq('user_id', userId)
    .eq('id', id)
    .select('id');
  if (error) throw new ApiError(500, error.message);
  return Array.isArray(data) && data.length > 0;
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
  const { data, error } = await client()
    .from('reading_passage_attempts')
    .insert({
      passage_id: input.passageId,
      user_id: input.userId,
      score: input.score,
      answers: input.answers,
      detail: input.detail,
    })
    .select(READING_ATTEMPT_COLUMNS)
    .single();
  if (error) throw new ApiError(500, error.message);
  return rowToReadingPassageAttempt(data as ReadingPassageAttemptRow);
}

/** Lịch sử làm câu hỏi của chính user cho một đoạn văn (mới nhất trước). */
export async function fetchReadingPassageAttempts(
  userId: string,
  passageId: string
): Promise<ReadingPassageAttempt[]> {
  const { data, error } = await client()
    .from('reading_passage_attempts')
    .select(READING_ATTEMPT_COLUMNS)
    .eq('user_id', userId)
    .eq('passage_id', passageId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as ReadingPassageAttemptRow[]).map(rowToReadingPassageAttempt);
}
