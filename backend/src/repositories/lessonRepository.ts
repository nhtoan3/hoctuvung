import { ApiError } from '../errors.js';
import { emptyGrammarDoc, normalizeStoredGrammarDoc } from '../domain/grammarDoc.js';
import {
  DialogueContent,
  DialogueQuestion,
  DialogueQuestionType,
  DialogueTurn,
  Lesson,
  LessonKind,
  LessonRef,
  VocabItem,
  VocabStatus,
} from '../types.js';
import { client } from './client.js';
import { fetchAuthorNames } from './userRepository.js';

// ============================================================
// Lessons
// ============================================================

interface LessonRow {
  user_id: string;
  id: string;
  name: string;
  created_at: number;
  items: unknown;
  is_public: boolean;
  kind?: string | null;
  dialogue?: unknown;
  note_text?: string | null;
  note_doc?: unknown;
}

const DIALOGUE_QUESTION_TYPES: DialogueQuestionType[] = [
  'single_choice',
  'multi_choice',
  'true_false',
  'fill_blank',
  'ordering',
  'short_answer',
];

/** Chuẩn hóa jsonb dialogue đọc từ DB; dữ liệu lỗi được bỏ qua an toàn. */
function normalizeDialogue(raw: unknown): DialogueContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const rawTurns = Array.isArray(source.turns) ? source.turns : [];
  const turns: DialogueTurn[] = rawTurns
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      speaker: String(item.speaker ?? ''),
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      audioUrl: typeof item.audioUrl === 'string' ? item.audioUrl : null,
    }));

  const rawQuestions = Array.isArray(source.questions) ? source.questions : [];
  const questions: DialogueQuestion[] = rawQuestions
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => {
      const type = DIALOGUE_QUESTION_TYPES.includes(item.type as DialogueQuestionType)
        ? (item.type as DialogueQuestionType)
        : 'single_choice';
      const question: DialogueQuestion = {
        id: Number(item.id) || idx + 1,
        type,
        prompt: String(item.prompt ?? ''),
        options: Array.isArray(item.options)
          ? item.options.map((value) => String(value))
          : undefined,
        explanation: typeof item.explanation === 'string' ? item.explanation : undefined,
        rubric: typeof item.rubric === 'string' ? item.rubric : undefined,
        points: Number.isFinite(Number(item.points)) ? Number(item.points) : undefined,
      };
      if (Array.isArray(item.answer)) {
        question.answer = item.answer.map((value) =>
          typeof value === 'number' ? value : String(value)
        ) as number[] | string[];
      } else if (typeof item.answer === 'string') {
        question.answer = item.answer;
      }
      return question;
    });

  return {
    title: typeof source.title === 'string' ? source.title : undefined,
    scenario: typeof source.scenario === 'string' ? source.scenario : undefined,
    level: typeof source.level === 'string' ? source.level : undefined,
    audioUrl: typeof source.audioUrl === 'string' ? source.audioUrl : null,
    turns,
    questions,
  };
}

function normalizeKind(value: unknown): LessonKind {
  if (value === 'dialogue' || value === 'note') return value;
  return 'vocab';
}


function normalizeItems(raw: unknown, resetStatus = false): VocabItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      radicals: String(item.radicals ?? ''),
      status: (resetStatus
        ? 0
        : item.status === 1 || item.status === 2
          ? item.status
          : 0) as VocabStatus,
    }));
}

function rowToLesson(
  row: LessonRow,
  resetStatus = false,
  sharedWith: string[] = [],
  authorName = ''
): Lesson {
  const kind = normalizeKind(row.kind);
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at) || Date.now(),
    items: normalizeItems(row.items, resetStatus),
    kind,
    dialogue: normalizeDialogue(row.dialogue),
    noteText: typeof row.note_text === 'string' ? row.note_text : '',
    noteDoc: kind === 'note' ? normalizeStoredGrammarDoc(row.note_doc) : undefined,
    ownerId: String(row.user_id),
    isPublic: Boolean(row.is_public),
    sharedWith,
    authorName,
  };
}

const LESSON_COLUMNS =
  'user_id, id, name, created_at, items, is_public, kind, dialogue, note_text, note_doc';

/** Map lesson_id -> danh sách user được chia sẻ, cho toàn bộ bài của một chủ. */
async function fetchSharesByOwner(userId: string): Promise<Map<string, string[]>> {
  const { data, error } = await client()
    .from('lesson_shares')
    .select('lesson_id, shared_with')
    .eq('owner_id', userId);
  if (error) throw new ApiError(500, error.message);

  const shares = new Map<string, string[]>();
  for (const row of (data || []) as { lesson_id: string; shared_with: string }[]) {
    const key = String(row.lesson_id);
    const list = shares.get(key) || [];
    list.push(String(row.shared_with));
    shares.set(key, list);
  }
  return shares;
}

export async function fetchOwnLessons(userId: string): Promise<Lesson[]> {
  const { data, error } = await client()
    .from('lessons')
    .select(LESSON_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);

  const shares = await fetchSharesByOwner(userId);
  return ((data || []) as LessonRow[]).map((row) =>
    rowToLesson(row, false, shares.get(String(row.id)) || [])
  );
}

export async function fetchPublicLessons(excludeUserId?: string): Promise<Lesson[]> {
  let query = client().from('lessons').select(LESSON_COLUMNS).eq('is_public', true);
  if (excludeUserId) query = query.neq('user_id', excludeUserId);
  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);
  const rows = (data || []) as LessonRow[];
  const authors = rows.length > 0 ? await fetchAuthorNames(excludeUserId) : new Map<string, string>();
  // Bài public không được lộ trạng thái học của chủ bài.
  return rows.map((row) =>
    rowToLesson(row, true, [], authors.get(String(row.user_id)) || '')
  );
}

/** Bài của người khác được chia sẻ riêng cho user này. */
export async function fetchSharedLessons(userId: string): Promise<Lesson[]> {
  const { data: shareRows, error: shareError } = await client()
    .from('lesson_shares')
    .select('owner_id, lesson_id')
    .eq('shared_with', userId);
  if (shareError) throw new ApiError(500, shareError.message);

  const shares = (shareRows || []) as { owner_id: string; lesson_id: string }[];
  if (shares.length === 0) return [];

  const pairs = new Set(shares.map((row) => `${row.owner_id}:${row.lesson_id}`));
  const ownerIds = [...new Set(shares.map((row) => String(row.owner_id)))];

  const { data, error } = await client()
    .from('lessons')
    .select(LESSON_COLUMNS)
    .in('user_id', ownerIds)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);

  const rows = ((data || []) as LessonRow[]).filter((row) =>
    pairs.has(`${row.user_id}:${row.id}`)
  );
  const authors = await fetchAuthorNames(userId);

  // Không lộ trạng thái học của chủ bài.
  return rows.map((row) =>
    rowToLesson(row, true, [], authors.get(String(row.user_id)) || '')
  );
}

/** Lấy một bài học để xem/làm bài nếu người xem có quyền (chủ, public, được chia sẻ). */
export async function fetchLessonForViewer(
  ownerId: string,
  lessonId: string,
  viewerId: string
): Promise<Lesson> {
  const { data, error } = await client()
    .from('lessons')
    .select(LESSON_COLUMNS)
    .eq('user_id', ownerId)
    .eq('id', lessonId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy bài học.');

  const row = data as LessonRow;
  const isOwner = String(row.user_id) === viewerId;
  if (!isOwner && !row.is_public) {
    const { data: share, error: shareError } = await client()
      .from('lesson_shares')
      .select('shared_with')
      .eq('owner_id', ownerId)
      .eq('lesson_id', lessonId)
      .eq('shared_with', viewerId)
      .maybeSingle();
    if (shareError) throw new ApiError(500, shareError.message);
    if (!share) throw new ApiError(403, 'Bạn không có quyền làm bài học này.');
  }

  return rowToLesson(row, !isOwner);
}

// ============================================================
// Chia sẻ & ghi bài học
// ============================================================

/**
 * Đặt chế độ chia sẻ cho một bài: công khai (mọi người) hoặc danh sách
 * tài khoản cụ thể. Chỉ chủ bài mới gọi được (đã kiểm tra ở route).
 */
export async function updateLessonSharing(
  lessonId: string,
  userId: string,
  isPublic: boolean,
  sharedWith: string[]
): Promise<void> {
  const { data, error } = await client()
    .from('lessons')
    .select('id')
    .eq('user_id', userId)
    .eq('id', lessonId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy bài học của bạn.');

  const { error: updateError } = await client()
    .from('lessons')
    .update({ is_public: isPublic, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', lessonId);
  if (updateError) throw new ApiError(500, updateError.message);

  const { error: clearError } = await client()
    .from('lesson_shares')
    .delete()
    .eq('owner_id', userId)
    .eq('lesson_id', lessonId);
  if (clearError) throw new ApiError(500, clearError.message);

  if (isPublic) return;

  const recipients = [...new Set(sharedWith)]
    .map((id) => String(id || '').trim())
    .filter((id) => id !== '' && id !== userId);
  if (recipients.length === 0) return;

  const { error: insertError } = await client()
    .from('lesson_shares')
    .insert(
      recipients.map((recipient) => ({
        owner_id: userId,
        lesson_id: lessonId,
        shared_with: recipient,
      }))
    );
  if (insertError) throw new ApiError(500, insertError.message);
}

function lessonToRow(lesson: Lesson, userId: string) {
  const kind = normalizeKind(lesson.kind);
  return {
    user_id: userId,
    id: lesson.id,
    name: lesson.name,
    created_at: lesson.createdAt,
    items: lesson.items,
    kind,
    dialogue: kind === 'dialogue' ? lesson.dialogue ?? null : null,
    note_text: kind === 'note' ? lesson.noteText ?? '' : '',
    note_doc: kind === 'note' ? lesson.noteDoc ?? emptyGrammarDoc() : emptyGrammarDoc(),
    is_public: Boolean(lesson.isPublic),
    updated_at: new Date().toISOString(),
  };
}

export async function upsertLesson(lesson: Lesson, userId: string): Promise<void> {
  const { error } = await client()
    .from('lessons')
    .upsert(lessonToRow(lesson, userId), { onConflict: 'user_id,id' });
  if (error) throw new ApiError(500, error.message);
}

export async function deleteLesson(id: string, userId: string): Promise<void> {
  const { error: shareError } = await client()
    .from('lesson_shares')
    .delete()
    .eq('owner_id', userId)
    .eq('lesson_id', id);
  if (shareError) throw new ApiError(500, shareError.message);

  const { error } = await client().from('lessons').delete().eq('user_id', userId).eq('id', id);
  if (error) throw new ApiError(500, error.message);

  // Dọn tham chiếu trong folder (bỏ qua nếu chưa cài bảng folder).
  await client()
    .from('lesson_folder_items')
    .delete()
    .eq('user_id', userId)
    .eq('lesson_owner_id', userId)
    .eq('lesson_id', id);
}

export async function syncAllLessons(lessons: Lesson[], userId: string): Promise<void> {
  if (lessons.length === 0) return;
  const rows = lessons.map((lesson) => lessonToRow(lesson, userId));
  const { error } = await client().from('lessons').upsert(rows, { onConflict: 'user_id,id' });
  if (error) throw new ApiError(500, error.message);
}
