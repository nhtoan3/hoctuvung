import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ApiError } from './errors.js';
import { SUPABASE_CONFIGURED, SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { emptyGrammarDoc, normalizeStoredGrammarDoc } from './grammarDoc.js';
import {
  AdminOverview,
  AdminReportRow,
  AdminStatsPoint,
  AuthUser,
  DialogueAttempt,
  DialogueContent,
  DialogueQuestion,
  DialogueQuestionType,
  DialogueTurn,
  Lesson,
  LessonFolder,
  LessonKind,
  LessonRef,
  ManagedUser,
  Radical,
  ReadingGradeResult,
  ReadingPassage,
  ReadingPassageAttempt,
  ReadingQuestion,
  ReadingSentence,
  ReadingSourceRef,
  ReadingSourceWord,
  QuizAttemptSummary,
  QuizDirection,
  QuizGradeResult,
  QuizQuestion,
  QuizSession,
  QuizSessionMode,
  ShareUser,
  VocabItem,
  VocabStatus,
} from './types.js';

export const supabase: SupabaseClient | null = SUPABASE_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

function client(): SupabaseClient {
  if (!supabase) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình Supabase (SUPABASE_URL / SUPABASE_ANON_KEY).');
  }
  return supabase;
}

// ============================================================
// Auth — public.login_users qua RPC login_user / register_user
// ============================================================

interface LoginUserRow {
  id: string;
  username: string | null;
  email: string | null;
  role: string | null;
}

function rowToAuthUser(row: LoginUserRow): AuthUser {
  return {
    id: String(row.id),
    username: String(row.username || ''),
    email: String(row.email || ''),
    role: row.role === 'admin' ? 'admin' : 'user',
  };
}

function firstRow(data: unknown): LoginUserRow | null {
  if (Array.isArray(data)) return (data[0] as LoginUserRow | undefined) ?? null;
  if (data && typeof data === 'object') return data as LoginUserRow;
  return null;
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  const { data, error } = await client().rpc('login_user', {
    p_username: username,
    p_password: password,
  });
  if (error) throw new ApiError(400, error.message);
  const row = firstRow(data);
  if (!row) throw new ApiError(401, 'Sai tên đăng nhập hoặc mật khẩu.');
  return rowToAuthUser(row);
}

export async function registerUser(
  username: string,
  password: string,
  email: string
): Promise<AuthUser> {
  const { data, error } = await client().rpc('register_user', {
    p_username: username,
    p_password: password,
    p_email: email || null,
  });
  if (error) throw new ApiError(400, error.message);
  const row = firstRow(data);
  if (!row) throw new ApiError(500, 'Không tạo được tài khoản.');
  return rowToAuthUser(row);
}

export async function issueOtpCode(params: {
  id: string;
  userId: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  const { error } = await client().rpc('auth_otp_issue', {
    p_id: params.id,
    p_user_id: params.userId,
    p_code_hash: params.codeHash,
    p_purpose: 'login',
    p_ttl_seconds: params.ttlSeconds,
  });
  if (error) throw new ApiError(500, error.message);
}

export interface OtpVerifyResult {
  status: string;
  user: AuthUser | null;
}

export async function verifyOtpCode(id: string, codeHash: string): Promise<OtpVerifyResult> {
  const { data, error } = await client().rpc('auth_otp_verify', {
    p_id: id,
    p_code_hash: codeHash,
  });
  if (error) throw new ApiError(500, error.message);

  const row = firstRow(data) as (LoginUserRow & { status?: string }) | null;
  if (!row) return { status: 'missing', user: null };

  const status = String(row.status || 'missing');
  return {
    status,
    user: status === 'ok' ? rowToAuthUser(row) : null,
  };
}

export async function registerStart(params: {
  id: string;
  username: string;
  email: string;
  password: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  const { error } = await client().rpc('register_start', {
    p_id: params.id,
    p_username: params.username,
    p_email: params.email,
    p_password: params.password,
    p_code_hash: params.codeHash,
    p_ttl_seconds: params.ttlSeconds,
  });
  if (error) throw new ApiError(400, error.message);
}

export async function registerReissue(params: {
  id: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  const { error } = await client().rpc('register_reissue', {
    p_id: params.id,
    p_code_hash: params.codeHash,
    p_ttl_seconds: params.ttlSeconds,
  });
  if (error) throw new ApiError(400, error.message);
}

export async function registerVerify(id: string, codeHash: string): Promise<OtpVerifyResult> {
  const { data, error } = await client().rpc('register_verify', {
    p_id: id,
    p_code_hash: codeHash,
  });
  if (error) throw new ApiError(500, error.message);

  const row = firstRow(data) as (LoginUserRow & { status?: string }) | null;
  if (!row) return { status: 'missing', user: null };

  const status = String(row.status || 'missing');
  return {
    status,
    user: status === 'ok' ? rowToAuthUser(row) : null,
  };
}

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

/** null = chưa thử, false = Supabase chưa cài `lesson_authors()`. */
let lessonAuthorsAvailable: boolean | null = null;

/**
 * Map id chủ bài -> username để hiển thị "ai chia sẻ" ở Trang chủ.
 * Client không đọc được login_users nên dùng RPC:
 *   - người đã đăng nhập: `list_share_users` (trừ chính họ);
 *   - khách: `lesson_authors()` (tuỳ chọn — chưa cài thì bỏ qua).
 */
async function fetchAuthorNames(viewerId?: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  try {
    if (viewerId) {
      const users = await listShareUsers(viewerId);
      for (const user of users) {
        if (user.id && user.username) names.set(user.id, user.username);
      }
      return names;
    }

    // RPC cho khách là tuỳ chọn: nhớ trạng thái thiếu hàm để khỏi gọi lại.
    if (lessonAuthorsAvailable === false) return names;
    const { data, error } = await client().rpc('lesson_authors');
    if (error) {
      lessonAuthorsAvailable = false;
      return names;
    }
    lessonAuthorsAvailable = true;
    for (const row of (data || []) as Record<string, unknown>[]) {
      const id = String(row.id ?? '');
      const username = String(row.username ?? '');
      if (id && username) names.set(id, username);
    }
  } catch {
    // Thiếu RPC hoặc lỗi mạng: widget dùng nhãn chung.
  }
  return names;
}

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

interface DialogueAttemptRow {
  id: string;
  user_id: string;
  owner_id: string;
  lesson_id: string;
  kind: 'pronunciation' | 'questions';
  score: number | null;
  payload: unknown;
  detail: unknown;
  created_at: string;
}

const ATTEMPT_COLUMNS = 'id, user_id, owner_id, lesson_id, kind, score, payload, detail, created_at';

function rowToAttempt(row: DialogueAttemptRow): DialogueAttempt {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    lessonId: String(row.lesson_id),
    kind: row.kind === 'pronunciation' ? 'pronunciation' : 'questions',
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    payload: row.payload,
    detail: row.detail,
    createdAt: String(row.created_at),
  };
}

/** Lưu một lượt làm bài của user (không phải chủ bài vẫn lưu được). */
export async function saveDialogueAttempt(input: {
  userId: string;
  ownerId: string;
  lessonId: string;
  kind: 'pronunciation' | 'questions';
  score: number | null;
  payload: unknown;
  detail: unknown;
}): Promise<DialogueAttempt> {
  const { data, error } = await client()
    .from('dialogue_attempts')
    .insert({
      user_id: input.userId,
      owner_id: input.ownerId,
      lesson_id: input.lessonId,
      kind: input.kind,
      score: input.score,
      payload: input.payload ?? {},
      detail: input.detail ?? {},
    })
    .select(ATTEMPT_COLUMNS)
    .single();
  if (error) throw new ApiError(500, error.message);
  return rowToAttempt(data as DialogueAttemptRow);
}

/** Lịch sử làm bài của chính user cho một bài hội thoại. */
export async function fetchDialogueAttempts(
  userId: string,
  ownerId: string,
  lessonId: string,
  kind: 'pronunciation' | 'questions'
): Promise<DialogueAttempt[]> {
  const { data, error } = await client()
    .from('dialogue_attempts')
    .select(ATTEMPT_COLUMNS)
    .eq('user_id', userId)
    .eq('owner_id', ownerId)
    .eq('lesson_id', lessonId)
    .eq('kind', kind)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as DialogueAttemptRow[]).map(rowToAttempt);
}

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

// ============================================================
// Quiz tổng hợp (quiz_attempts)
// ============================================================

interface QuizAttemptRow {
  id: string;
  user_id: string;
  mode: string;
  requested_count: number;
  questions: unknown;
  answers: unknown;
  score: number | null;
  detail: unknown;
  model: string;
  created_at: string;
  submitted_at: string | null;
}

const QUIZ_COLUMNS =
  'id, user_id, mode, requested_count, questions, answers, score, detail, model, created_at, submitted_at';

function normalizeQuizMode(raw: unknown): QuizSessionMode {
  return raw === 'ordering' ? 'ordering' : 'mcq';
}

function normalizeQuizStringList(raw: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, maxItems).map((value) => String(value ?? '').trim().slice(0, maxLength));
}

function normalizeQuizQuestions(raw: unknown): QuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const questions: QuizQuestion[] = [];
  for (const [idx, item] of raw.slice(0, 50).entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const source = item as Record<string, unknown>;
    const type = normalizeQuizMode(source.type);
    const id = Number(source.id);
    const question: QuizQuestion = {
      id: Number.isInteger(id) && id > 0 ? id : idx + 1,
      type,
    };
    if (type === 'mcq') {
      question.direction =
        source.direction === 'meaning-to-hanzi'
          ? ('meaning-to-hanzi' satisfies QuizDirection)
          : source.direction === 'hanzi-to-meaning'
            ? ('hanzi-to-meaning' satisfies QuizDirection)
            : undefined;
      question.prompt = String(source.prompt ?? '').trim().slice(0, 500);
      question.promptPinyin = String(source.promptPinyin ?? '').trim().slice(0, 300);
      question.options = normalizeQuizStringList(source.options, 4, 500);
      const correctIndex = Number(source.correctIndex);
      question.correctIndex =
        Number.isInteger(correctIndex) && correctIndex >= 0 ? correctIndex : undefined;
      question.answerHanzi = String(source.answerHanzi ?? '').trim().slice(0, 200);
      question.answerPinyin = String(source.answerPinyin ?? '').trim().slice(0, 300);
      question.answerMeaning = String(source.answerMeaning ?? '').trim().slice(0, 500);
    } else {
      question.sentence = String(source.sentence ?? '').trim().slice(0, 300);
      question.pinyin = String(source.pinyin ?? '').trim().slice(0, 300);
      question.meaning = String(source.meaning ?? '').trim().slice(0, 500);
      question.tokens = normalizeQuizStringList(source.tokens, 10, 50);
      question.pieces = normalizeQuizStringList(source.pieces, 10, 50);
      const target =
        source.targetWord && typeof source.targetWord === 'object' && !Array.isArray(source.targetWord)
          ? (source.targetWord as Record<string, unknown>)
          : null;
      if (target) {
        const hanzi = String(target.hanzi ?? '').trim().slice(0, 200);
        if (hanzi) {
          question.targetWord = {
            hanzi,
            pinyin: String(target.pinyin ?? '').trim().slice(0, 300),
            meaning: String(target.meaning ?? '').trim().slice(0, 500),
          };
        }
      }
    }
    questions.push(question);
  }
  return questions;
}

function normalizeQuizDetail(raw: unknown): QuizGradeResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const detail = raw as Record<string, unknown>;
  if (!Array.isArray(detail.results)) return null;
  return {
    score: Number(detail.score) || 0,
    total: Number(detail.total) || 0,
    percent: Number(detail.percent) || 0,
    results: (detail.results as Record<string, unknown>[]).slice(0, 50).map((item, idx) => {
      const rawAnswer = item.correctAnswer;
      return {
        index: Number.isFinite(Number(item.index)) ? Number(item.index) : idx,
        correct: item.correct === true,
        correctAnswer: Array.isArray(rawAnswer)
          ? normalizeQuizStringList(rawAnswer, 10, 50)
          : typeof rawAnswer === 'number' && Number.isFinite(rawAnswer)
            ? rawAnswer
            : null,
      };
    }),
    poolSize: Number(detail.poolSize) || 0,
    model: String(detail.model ?? ''),
  };
}

function rowToQuizSession(row: QuizAttemptRow): QuizSession {
  const questions = normalizeQuizQuestions(row.questions);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    mode: normalizeQuizMode(row.mode),
    requestedCount: Number(row.requested_count) || questions.length,
    questionCount: questions.length,
    questions,
    answers: Array.isArray(row.answers) ? (row.answers as unknown[]).slice(0, 50) : null,
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    detail: normalizeQuizDetail(row.detail),
    model: String(row.model || ''),
    createdAt: String(row.created_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
  };
}

function rowToQuizSummary(row: QuizAttemptRow): QuizAttemptSummary {
  return {
    id: String(row.id),
    mode: normalizeQuizMode(row.mode),
    requestedCount: Number(row.requested_count) || 0,
    questionCount: Array.isArray(row.questions) ? row.questions.length : 0,
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    model: String(row.model || ''),
    createdAt: String(row.created_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
  };
}

/** Lưu lượt quiz vừa sinh ở trạng thái pending (chưa nộp, score = null). */
export async function saveQuizSession(input: {
  userId: string;
  mode: QuizSessionMode;
  requestedCount: number;
  questions: QuizQuestion[];
  model: string;
}): Promise<QuizSession> {
  const { data, error } = await client()
    .from('quiz_attempts')
    .insert({
      user_id: input.userId,
      mode: input.mode,
      direction: 'mix',
      requested_count: input.requestedCount,
      questions: input.questions,
      answers: null,
      score: null,
      detail: {},
      model: input.model,
      submitted_at: null,
    })
    .select(QUIZ_COLUMNS)
    .single();
  if (error) throw new ApiError(500, error.message);
  return rowToQuizSession(data as QuizAttemptRow);
}

/** Đọc một lượt quiz của chính user; lượt của người khác trả null (route báo 404). */
export async function fetchQuizSessionForUser(
  sessionId: string,
  userId: string
): Promise<QuizSession | null> {
  const { data, error } = await client()
    .from('quiz_attempts')
    .select(QUIZ_COLUMNS)
    .eq('id', sessionId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  return data ? rowToQuizSession(data as QuizAttemptRow) : null;
}

/** Lịch sử các lượt đã nộp của user (metadata nhẹ, mới nộp trước). */
export async function fetchQuizAttempts(userId: string): Promise<QuizAttemptSummary[]> {
  const { data, error } = await client()
    .from('quiz_attempts')
    .select(QUIZ_COLUMNS)
    .eq('user_id', userId)
    .not('submitted_at', 'is', null)
    .order('submitted_at', { ascending: false })
    .limit(50);
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as QuizAttemptRow[]).map(rowToQuizSummary);
}

/**
 * Ghi kết quả nộp bài vào lượt pending. Lượt đã nộp (score không null) không
 * cập nhật được nữa — trả null để route báo lỗi, tránh chấm đè.
 */
export async function submitQuizSession(input: {
  sessionId: string;
  userId: string;
  answers: unknown[];
  score: number;
  detail: QuizGradeResult;
}): Promise<QuizSession | null> {
  const { data, error } = await client()
    .from('quiz_attempts')
    .update({
      answers: input.answers,
      score: input.score,
      detail: input.detail,
      submitted_at: new Date().toISOString(),
    })
    .eq('id', input.sessionId)
    .eq('user_id', input.userId)
    .is('score', null)
    .select(QUIZ_COLUMNS)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  return data ? rowToQuizSession(data as QuizAttemptRow) : null;
}

/** Danh sách tài khoản đang hoạt động (trừ chính mình) để chọn khi chia sẻ. */
export async function listShareUsers(userId: string): Promise<ShareUser[]> {
  const { data, error } = await client().rpc('list_share_users', { p_user_id: userId });
  if (error) throw new ApiError(403, error.message);
  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
  }));
}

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

// ============================================================
// Folder lưu trữ bài học (bài của mình + bài được chia sẻ)
// ============================================================

interface LessonFolderRow {
  id: string;
  user_id: string;
  name: string;
  created_at: number | string;
}

interface LessonFolderItemRow {
  folder_id: string;
  lesson_owner_id: string;
  lesson_id: string;
}

function rowToLessonRef(row: LessonFolderItemRow): LessonRef {
  return {
    ownerId: String(row.lesson_owner_id),
    lessonId: String(row.lesson_id),
  };
}

export async function fetchLessonFolders(userId: string): Promise<LessonFolder[]> {
  const { data, error } = await client()
    .from('lesson_folders')
    .select('id, user_id, name, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, error.message);

  const rows = (data || []) as LessonFolderRow[];
  if (rows.length === 0) return [];

  const folderIds = rows.map((row) => String(row.id));
  const { data: itemData, error: itemError } = await client()
    .from('lesson_folder_items')
    .select('folder_id, lesson_owner_id, lesson_id')
    .in('folder_id', folderIds)
    .order('added_at', { ascending: true });
  if (itemError) throw new ApiError(500, itemError.message);

  const itemsByFolder = new Map<string, LessonRef[]>();
  for (const row of (itemData || []) as LessonFolderItemRow[]) {
    const key = String(row.folder_id);
    const list = itemsByFolder.get(key) || [];
    list.push(rowToLessonRef(row));
    itemsByFolder.set(key, list);
  }

  // Đoạn văn trong folder nằm ở bảng join riêng. Chưa chạy
  // supabase-reading-passage-folders.sql thì bỏ qua thay vì làm hỏng
  // danh sách folder bài học.
  const passageIdsByFolder = new Map<string, string[]>();
  const { data: passageData, error: passageError } = await client()
    .from('reading_passage_folder_items')
    .select('folder_id, passage_id')
    .in('folder_id', folderIds)
    .order('added_at', { ascending: true });
  if (!passageError) {
    for (const row of (passageData || []) as { folder_id: string; passage_id: string }[]) {
      const key = String(row.folder_id);
      const list = passageIdsByFolder.get(key) || [];
      list.push(String(row.passage_id));
      passageIdsByFolder.set(key, list);
    }
  }

  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at) || Date.now(),
    items: itemsByFolder.get(String(row.id)) || [],
    passageIds: passageIdsByFolder.get(String(row.id)) || [],
  }));
}

/** Tạo folder mới (không id) hoặc đổi tên folder (có id). */
export async function saveLessonFolder(
  userId: string,
  input: { id?: string; name: string }
): Promise<LessonFolder> {
  const name = String(input.name || '').trim();
  if (!name) throw new ApiError(400, 'Tên folder không được để trống.');

  const id = String(input.id || '').trim();
  if (id) {
    const { data, error } = await client()
      .from('lesson_folders')
      .update({ name, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', id)
      .select('id, created_at')
      .maybeSingle();
    if (error) throw new ApiError(500, error.message);
    if (!data) throw new ApiError(404, 'Không tìm thấy folder của bạn.');

    const folders = await fetchLessonFolders(userId);
    const updated = folders.find((folder) => folder.id === id);
    return (
      updated || {
        id,
        name,
        createdAt: Number(data.created_at) || Date.now(),
        items: [],
        passageIds: [],
      }
    );
  }

  const createdAt = Date.now();
  const newId = `folder-${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
  const { error } = await client().from('lesson_folders').insert({
    id: newId,
    user_id: userId,
    name,
    created_at: createdAt,
  });
  if (error) throw new ApiError(500, error.message);
  return { id: newId, name, createdAt, items: [], passageIds: [] };
}

export async function deleteLessonFolder(userId: string, folderId: string): Promise<boolean> {
  const { data, error } = await client()
    .from('lesson_folders')
    .delete()
    .eq('user_id', userId)
    .eq('id', folderId)
    .select('id');
  if (error) throw new ApiError(500, error.message);
  return Array.isArray(data) && data.length > 0;
}

/**
 * Thêm bài vào folder. Mỗi bài chỉ nằm trong một folder của user, nên thao tác
 * này đồng thời "di chuyển" bài khỏi folder cũ nếu có.
 */
export async function addLessonFolderItems(
  userId: string,
  folderId: string,
  items: LessonRef[]
): Promise<void> {
  const { data: folder, error: folderError } = await client()
    .from('lesson_folders')
    .select('id')
    .eq('user_id', userId)
    .eq('id', folderId)
    .maybeSingle();
  if (folderError) throw new ApiError(500, folderError.message);
  if (!folder) throw new ApiError(404, 'Không tìm thấy folder của bạn.');

  const unique = new Map<string, LessonRef>();
  for (const item of items) {
    const ownerId = String(item.ownerId || '').trim();
    const lessonId = String(item.lessonId || '').trim();
    if (!ownerId || !lessonId) continue;
    unique.set(`${ownerId}:${lessonId}`, { ownerId, lessonId });
  }
  if (unique.size === 0) return;

  // Bỏ khỏi mọi folder cũ của user trước khi thêm vào folder đích.
  for (const ref of unique.values()) {
    const { error } = await client()
      .from('lesson_folder_items')
      .delete()
      .eq('user_id', userId)
      .eq('lesson_owner_id', ref.ownerId)
      .eq('lesson_id', ref.lessonId);
    if (error) throw new ApiError(500, error.message);
  }

  const { error: insertError } = await client()
    .from('lesson_folder_items')
    .insert(
      [...unique.values()].map((ref) => ({
        folder_id: folderId,
        user_id: userId,
        lesson_owner_id: ref.ownerId,
        lesson_id: ref.lessonId,
      }))
    );
  if (insertError) throw new ApiError(500, insertError.message);
}

export async function removeLessonFolderItem(
  userId: string,
  folderId: string,
  item: LessonRef
): Promise<void> {
  const { error } = await client()
    .from('lesson_folder_items')
    .delete()
    .eq('folder_id', folderId)
    .eq('user_id', userId)
    .eq('lesson_owner_id', item.ownerId)
    .eq('lesson_id', item.lessonId);
  if (error) throw new ApiError(500, error.message);
}

// ============================================================
// Đoạn văn luyện đọc trong folder (bảng join riêng với bài học)
// ============================================================

/** Kiểm tra folder thuộc về user; dùng để chặn trước khi tốn lượt gọi AI. */
export async function assertOwnLessonFolder(userId: string, folderId: string): Promise<void> {
  const { data, error } = await client()
    .from('lesson_folders')
    .select('id')
    .eq('user_id', userId)
    .eq('id', folderId)
    .maybeSingle();
  if (error) throw new ApiError(500, error.message);
  if (!data) throw new ApiError(404, 'Không tìm thấy folder của bạn.');
}

/**
 * Gắn một đoạn văn vào folder của user. Mỗi đoạn chỉ nằm trong một folder
 * của mỗi user nên thao tác này đồng thời "di chuyển" đoạn khỏi folder cũ.
 * `skipViewCheck` chỉ dùng cho đoạn vừa sinh xong bởi chính user.
 */
export async function attachReadingPassageToFolder(
  userId: string,
  folderId: string,
  passageId: string,
  options?: { skipViewCheck?: boolean }
): Promise<void> {
  await assertOwnLessonFolder(userId, folderId);
  if (!options?.skipViewCheck) {
    // Chỉ cho xếp các đoạn user có quyền xem (của mình / công khai / được chia sẻ).
    await fetchReadingPassageForViewer(passageId, userId);
  }

  const { error: deleteError } = await client()
    .from('reading_passage_folder_items')
    .delete()
    .eq('user_id', userId)
    .eq('passage_id', passageId);
  if (deleteError) throw new ApiError(500, deleteError.message);

  const { error: insertError } = await client()
    .from('reading_passage_folder_items')
    .insert({ user_id: userId, folder_id: folderId, passage_id: passageId });
  if (insertError) throw new ApiError(500, insertError.message);
}

/** Bỏ một đoạn văn khỏi folder (đoạn văn vẫn giữ nguyên ở lịch sử đoạn văn). */
export async function removeReadingPassageFromFolder(
  userId: string,
  folderId: string,
  passageId: string
): Promise<void> {
  const { error } = await client()
    .from('reading_passage_folder_items')
    .delete()
    .eq('folder_id', folderId)
    .eq('user_id', userId)
    .eq('passage_id', passageId);
  if (error) throw new ApiError(500, error.message);
}

// ============================================================
// Thư viện bộ thủ — đọc công khai, ghi qua RPC chỉ admin
// ============================================================

interface RadicalRow {
  id: string;
  radical: string;
  variants: string | null;
  name: string | null;
  meaning: string | null;
}

function rowToRadical(row: RadicalRow): Radical {
  return {
    id: String(row.id),
    radical: String(row.radical ?? ''),
    variants: String(row.variants ?? ''),
    name: String(row.name ?? ''),
    meaning: String(row.meaning ?? ''),
  };
}

export interface RadicalInput {
  id?: string;
  radical: string;
  variants: string;
  name: string;
  meaning: string;
}

export async function fetchRadicals(): Promise<Radical[]> {
  const { data, error } = await client()
    .from('radicals')
    .select('id, radical, variants, name, meaning')
    .order('radical', { ascending: true });
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as RadicalRow[]).map(rowToRadical);
}

function radicalRpcError(error: { message?: string }): never {
  const message = String(error.message || 'Không lưu được bộ thủ.');
  if (/forbidden|42501/i.test(message)) {
    throw new ApiError(403, 'Chỉ admin mới được thay đổi thư viện bộ thủ.');
  }
  throw new ApiError(400, message);
}

export async function saveRadical(userId: string, input: RadicalInput): Promise<Radical> {
  const { data, error } = await client().rpc('radical_upsert', {
    p_user_id: userId,
    p_id: input.id || null,
    p_radical: input.radical,
    p_variants: input.variants,
    p_name: input.name,
    p_meaning: input.meaning,
  });
  if (error) radicalRpcError(error);
  const row = firstRow(data) as RadicalRow | null;
  if (!row) throw new ApiError(500, 'Không lưu được bộ thủ.');
  return rowToRadical(row);
}

export async function deleteRadical(userId: string, id: string): Promise<boolean> {
  const { data, error } = await client().rpc('radical_delete', {
    p_user_id: userId,
    p_id: id,
  });
  if (error) radicalRpcError(error);
  return Boolean(data);
}

export async function deleteRadicals(userId: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await client().rpc('radical_delete_many', {
    p_user_id: userId,
    p_ids: ids,
  });
  if (error) radicalRpcError(error);
  return Number(data) || 0;
}

export async function importRadicals(
  userId: string,
  rows: Omit<RadicalInput, 'id'>[]
): Promise<number> {
  if (rows.length === 0) return 0;
  const { data, error } = await client().rpc('radical_import', {
    p_user_id: userId,
    p_rows: rows,
  });
  if (error) radicalRpcError(error);
  return Number(data) || 0;
}

// ============================================================
// Admin users — RPC tự kiểm tra p_user_id là admin
// ============================================================

interface ManagedUserRow {
  id: string;
  username: string | null;
  email: string | null;
  role: string | null;
  is_active: boolean | null;
  created_at: string | null;
  updated_at: string | null;
}

function rowToManagedUser(row: ManagedUserRow): ManagedUser {
  return {
    id: String(row.id),
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
    role: row.role === 'admin' ? 'admin' : 'user',
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function adminUserRpcError(error: { message?: string }): never {
  const message = String(error.message || 'Không lưu được tài khoản.');
  if (/forbidden|42501/i.test(message)) {
    throw new ApiError(403, 'Chỉ admin mới được quản lý tài khoản.');
  }
  if (/duplicate key|unique constraint/i.test(message)) {
    throw new ApiError(400, 'Tên đăng nhập đã tồn tại.');
  }
  throw new ApiError(400, message);
}

export interface ManagedUserInput {
  id?: string;
  username: string;
  password: string;
  email: string;
  role: 'user' | 'admin';
  isActive: boolean;
}

export async function fetchManagedUsers(userId: string): Promise<ManagedUser[]> {
  const { data, error } = await client().rpc('admin_list_users', { p_user_id: userId });
  if (error) adminUserRpcError(error);
  return ((data || []) as ManagedUserRow[]).map(rowToManagedUser);
}

export async function saveManagedUser(
  userId: string,
  input: ManagedUserInput
): Promise<ManagedUser> {
  const { data, error } = await client().rpc('admin_save_user', {
    p_user_id: userId,
    p_id: input.id || null,
    p_username: input.username,
    p_password: input.password,
    p_email: input.email,
    p_role: input.role,
    p_is_active: input.isActive,
  });
  if (error) adminUserRpcError(error);
  const row = firstRow(data) as ManagedUserRow | null;
  if (!row) throw new ApiError(500, 'Không lưu được tài khoản.');
  return rowToManagedUser(row);
}

export async function deleteManagedUser(userId: string, id: string): Promise<boolean> {
  const { data, error } = await client().rpc('admin_delete_user', {
    p_user_id: userId,
    p_id: id,
  });
  if (error) adminUserRpcError(error);
  return Boolean(data);
}

// ============================================================
// Admin reports — RPC tự kiểm tra p_user_id là admin
// ============================================================

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export async function fetchAdminOverview(userId: string): Promise<AdminOverview> {
  const { data, error } = await client().rpc('admin_overview', { p_user_id: userId });
  if (error) throw new ApiError(403, error.message);
  const row = asRecord(firstRow(data));
  return {
    totalUsers: Number(row.total_users ?? 0),
    totalLessons: Number(row.total_lessons ?? 0),
    publicLessons: Number(row.public_lessons ?? 0),
    lessonsThisMonth: Number(row.lessons_this_month ?? 0),
  };
}

export async function fetchAdminLessonStats(
  userId: string,
  from: string,
  to: string,
  period: 'day' | 'week' | 'month'
): Promise<AdminStatsPoint[]> {
  const { data, error } = await client().rpc('admin_lesson_stats', {
    p_user_id: userId,
    p_from: from || null,
    p_to: to || null,
    p_period: period,
  });
  if (error) throw new ApiError(403, error.message);
  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    periodStart: String(row.period_start ?? ''),
    lessons: Number(row.lessons ?? 0),
    publicLessons: Number(row.public_lessons ?? 0),
    users: Number(row.users ?? 0),
  }));
}

export async function fetchAdminLessonReport(
  userId: string,
  from: string,
  to: string,
  limit: number,
  offset: number
): Promise<AdminReportRow[]> {
  const { data, error } = await client().rpc('admin_lesson_report', {
    p_user_id: userId,
    p_from: from || null,
    p_to: to || null,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw new ApiError(403, error.message);
  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
    lessonId: String(row.lesson_id ?? ''),
    lessonName: String(row.lesson_name ?? ''),
    createdOn: String(row.created_on ?? ''),
    isPublic: Boolean(row.is_public),
    itemCount: Number(row.item_count ?? 0),
    totalCount: Number(row.total_count ?? 0),
  }));
}
