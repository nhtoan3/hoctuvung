import {
  AdminOverview,
  AdminReportRow,
  AdminStatsPoint,
  AttemptResult,
  AuthUser,
  ChatMessage,
  DialogueAttempt,
  GlobalSearchResult,
  Lesson,
  LessonFolder,
  LessonRef,
  ManagedUser,
  ParsedRadicalRow,
  QuizAttemptSummary,
  QuizFolder,
  QuizGradeResult,
  QuizQuestionType,
  QuizSet,
  QuizSession,
  Radical,
  ReadingGradeResult,
  ReadingModelOption,
  ReadingPassage,
  ReadingPassageAttempt,
  ShareUser,
  VocabAnalysisFolder,
  VocabAnalysisResult,
  VocabAnalysisSet,
  VocabAnalysisSetDetail,
  VocabAnalysisSource,
  VocabWordAnalysis,
} from '../types';

/** Phiên đăng nhập do API cấp: user + token tự ký. */
export const AUTH_SESSION_KEY = 'tuvung_auth_session_v2';

export interface ApiSession {
  user: AuthUser;
  token: string;
}

/** Mục đích của mã: xác thực 2 lớp khi đăng nhập, hoặc xác nhận email khi đăng ký. */
export type OtpPurpose = 'login' | 'register';

/** Bước nhập mã 6 số đã gửi tới email. */
export interface TwoFactorChallenge {
  requires2fa: true;
  /** Không có (API cũ) thì hiểu là 'login'. */
  purpose?: OtpPurpose;
  challengeId: string;
  /** Email đã được ẩn bớt, ví dụ n****n@gmail.com. */
  email: string;
}

export type AuthResult = ApiSession | TwoFactorChallenge;

export function isTwoFactorChallenge(result: AuthResult): result is TwoFactorChallenge {
  return Boolean(result && (result as TwoFactorChallenge).requires2fa);
}

export interface HealthStatus {
  ok: boolean;
  configured: boolean;
  /** Backend đã cấu hình email để gửi mã xác thực chưa. */
  twoFactor?: boolean;
  /** Backend đã cấu hình GEMINI_API_KEY cho tính năng AI chưa. */
  ai?: boolean;
}

function normalizeApiBase(raw?: string): string {
  const value = (raw || '').trim().replace(/\/+$/, '');
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

/**
 * Để trống => gọi cùng origin (Vite proxy khi dev, hoặc reverse proxy khi
 * tự host). Trên Render static site, đặt VITE_API_URL = host của backend.
 */
export const API_BASE = normalizeApiBase(import.meta.env.VITE_API_URL as string | undefined);

function isValidUser(value: unknown): value is AuthUser {
  if (!value || typeof value !== 'object') return false;
  const user = value as Record<string, unknown>;
  return typeof user.id === 'string' && typeof user.username === 'string';
}

export function readStoredSession(): ApiSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!isValidUser(parsed.user) || typeof parsed.token !== 'string' || !parsed.token) {
      return null;
    }
    return {
      user: {
        id: parsed.user.id,
        username: parsed.user.username,
        email: parsed.user.email || '',
        role: parsed.user.role === 'admin' ? 'admin' : 'user',
      },
      token: parsed.token,
    };
  } catch {
    return null;
  }
}

export function saveStoredSession(session: ApiSession) {
  try {
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Bỏ qua lỗi quota / chế độ riêng tư.
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(AUTH_SESSION_KEY);
  } catch {
    // ignore
  }
}

interface ApiErrorBody {
  error?: unknown;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = readStoredSession()?.token;
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new Error('Không kết nối được máy chủ API. Kiểm tra mạng và VITE_API_URL.');
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    // Token hết hạn / không hợp lệ: xóa phiên và báo cho AuthProvider.
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      clearStoredSession();
      window.dispatchEvent(new Event('tuvung:session-expired'));
    }
    const body = (data || {}) as ApiErrorBody;
    const message =
      typeof body.error === 'string' && body.error
        ? body.error
        : `Máy chủ API trả lỗi ${response.status}.`;
    throw new Error(message);
  }

  return data as T;
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}

// ============================================================
// Health
// ============================================================

export async function checkHealth(): Promise<HealthStatus> {
  return request<HealthStatus>('/api/health');
}

// ============================================================
// Auth
// ============================================================

export async function loginUser(username: string, password: string): Promise<AuthResult> {
  return request<AuthResult>('/api/auth/login', {
    method: 'POST',
    body: jsonBody({ username, password }),
  });
}

export async function registerUser(
  username: string,
  password: string,
  email: string
): Promise<AuthResult> {
  return request<AuthResult>('/api/auth/register', {
    method: 'POST',
    body: jsonBody({ username, password, email }),
  });
}

export async function verifyTwoFactor(challengeId: string, code: string): Promise<ApiSession> {
  return request<ApiSession>('/api/auth/2fa/verify', {
    method: 'POST',
    body: jsonBody({ challengeId, code }),
  });
}

export async function resendTwoFactor(challengeId: string): Promise<TwoFactorChallenge> {
  return request<TwoFactorChallenge>('/api/auth/2fa/resend', {
    method: 'POST',
    body: jsonBody({ challengeId }),
  });
}

/** Xác nhận email đăng ký: đúng mã thì API tạo tài khoản và trả token. */
export async function verifyRegistration(
  challengeId: string,
  code: string
): Promise<ApiSession> {
  return request<ApiSession>('/api/auth/register/verify', {
    method: 'POST',
    body: jsonBody({ challengeId, code }),
  });
}

export async function resendRegistration(challengeId: string): Promise<TwoFactorChallenge> {
  return request<TwoFactorChallenge>('/api/auth/register/resend', {
    method: 'POST',
    body: jsonBody({ challengeId }),
  });
}

// ============================================================
// Lessons
// ============================================================

export async function fetchOwnLessons(): Promise<Lesson[]> {
  const data = await request<{ lessons: Lesson[] }>('/api/lessons/mine');
  return data.lessons || [];
}

export async function fetchPublicLessons(): Promise<Lesson[]> {
  const data = await request<{ lessons: Lesson[] }>('/api/lessons/public');
  return data.lessons || [];
}

/** Bài của người khác được chia sẻ riêng cho tài khoản đang đăng nhập. */
export async function fetchSharedLessons(): Promise<Lesson[]> {
  const data = await request<{ lessons: Lesson[] }>('/api/lessons/shared');
  return data.lessons || [];
}

/**
 * Tìm kiếm toàn hệ thống (bài học, từ vựng, hội thoại, đoạn văn, folder).
 * Khách chỉ nhận nội dung công khai — quyền do backend quyết định theo token.
 */
export async function searchAll(
  query: string,
  options: { limit?: number; signal?: AbortSignal } = {}
): Promise<GlobalSearchResult> {
  const params = new URLSearchParams({ q: query });
  if (options.limit) params.set('limit', String(options.limit));
  return request<GlobalSearchResult>(`/api/search?${params.toString()}`, {
    signal: options.signal,
  });
}

/** Danh sách tài khoản (trừ chính mình) để chọn khi chia sẻ bài. */
export async function fetchShareUsers(): Promise<ShareUser[]> {
  const data = await request<{ users: ShareUser[] }>('/api/users');
  return data.users || [];
}

/** Chia sẻ công khai (isPublic) hoặc cho danh sách tài khoản cụ thể. */
export async function updateLessonSharing(
  id: string,
  isPublic: boolean,
  sharedWith: string[]
): Promise<void> {
  await request<{ isPublic: boolean; sharedWith: string[] }>(
    `/api/lessons/${encodeURIComponent(id)}/share`,
    {
      method: 'PUT',
      body: jsonBody({ isPublic, sharedWith }),
    }
  );
}

/**
 * Bỏ văn bản thuần dẫn xuất khỏi payload bài ngữ pháp — server luôn tự sinh
 * `noteText` từ `noteDoc` nên client không gửi.
 */
function lessonForWire(lesson: Lesson): Lesson {
  if (lesson.kind !== 'note') return lesson;
  const rest: Lesson = { ...lesson };
  delete rest.noteText;
  return rest;
}

export async function upsertLesson(lesson: Lesson): Promise<void> {
  await request<{ lesson: Lesson }>(`/api/lessons/${encodeURIComponent(lesson.id)}`, {
    method: 'PUT',
    body: jsonBody(lessonForWire(lesson)),
  });
}

export async function deleteLesson(id: string): Promise<void> {
  await request<void>(`/api/lessons/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function syncAllLessons(lessons: Lesson[]): Promise<void> {
  if (lessons.length === 0) return;
  await request<{ lessons: Lesson[] }>('/api/lessons/sync', {
    method: 'POST',
    body: jsonBody({ lessons: lessons.map(lessonForWire) }),
  });
}

// ============================================================
// Bài hội thoại — làm bài & chấm điểm
// ============================================================

export interface DialogueAnswerInput {
  questionId: number;
  value: number[] | string[] | string | null;
}

export async function submitDialogueAttempt(
  ownerId: string,
  lessonId: string,
  answers: DialogueAnswerInput[]
): Promise<{ result: AttemptResult; attempt: DialogueAttempt }> {
  return request<{ result: AttemptResult; attempt: DialogueAttempt }>(
    `/api/lessons/${encodeURIComponent(lessonId)}/attempts`,
    {
      method: 'POST',
      body: jsonBody({ ownerId, answers }),
    }
  );
}

export async function fetchDialogueAttempts(
  ownerId: string,
  lessonId: string,
  kind: 'pronunciation' | 'questions' = 'questions'
): Promise<DialogueAttempt[]> {
  const query = new URLSearchParams({ ownerId, kind });
  const data = await request<{ attempts: DialogueAttempt[] }>(
    `/api/lessons/${encodeURIComponent(lessonId)}/attempts?${query.toString()}`
  );
  return data.attempts || [];
}

// ============================================================
// Quiz tổng hợp từ tất cả bài của user
// ============================================================

export interface CreateQuizSessionInput {
  count: number;
  types: QuizQuestionType[];
  /** Chỉ dùng khi có dạng cần AI (sắp xếp / đọc hiểu); trống = model mặc định máy chủ. */
  model?: string;
  /** Có id bài quiz thì server lấy cấu hình đã lưu của bài quiz thay cho count/types/model. */
  quizSetId?: string;
}

export interface CreateQuizSessionResult {
  session: QuizSession;
  model: string;
  poolSize: number;
  questionCount: number;
  requestedCount: number;
}

/** Tạo một lượt quiz mới từ toàn bộ bài của user; server trả bản đã ẩn đáp án. */
export async function createQuizSession(
  input: CreateQuizSessionInput
): Promise<CreateQuizSessionResult> {
  return request<CreateQuizSessionResult>('/api/quiz/sessions', {
    method: 'POST',
    body: jsonBody({
      ...(input.quizSetId
        ? { quizSetId: input.quizSetId }
        : { count: input.count, types: input.types }),
      ...(input.model ? { model: input.model } : {}),
    }),
  });
}

// ============================================================
// Thư viện quiz tổng hợp — folder + bài quiz lưu sẵn cấu hình
// ============================================================

export async function fetchQuizLibrary(): Promise<{ folders: QuizFolder[]; sets: QuizSet[] }> {
  const data = await request<{ folders: QuizFolder[]; sets: QuizSet[] }>('/api/quiz/folders');
  return { folders: data.folders || [], sets: data.sets || [] };
}

/** Tạo folder quiz mới (không id) hoặc đổi tên folder quiz (có id). */
export async function saveQuizFolder(input: {
  id?: string;
  name: string;
}): Promise<QuizFolder> {
  const data = await request<{ folder: QuizFolder }>('/api/quiz/folders', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.folder;
}

export async function deleteQuizFolder(id: string): Promise<void> {
  await request<void>(`/api/quiz/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Tạo mới (không id) hoặc cập nhật bài quiz lưu sẵn. */
export async function saveQuizSet(input: {
  id?: string;
  folderId: string | null;
  name: string;
  types: QuizQuestionType[];
  questionCount: number;
  model: string;
}): Promise<QuizSet> {
  const data = await request<{ set: QuizSet }>('/api/quiz/sets', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.set;
}

export async function deleteQuizSet(id: string): Promise<void> {
  await request<void>(`/api/quiz/sets/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Nộp bài để server chấm từ snapshot đã lưu và lưu điểm vào lịch sử. */
export async function submitQuizSession(
  sessionId: string,
  answers: unknown[]
): Promise<{ session: QuizSession; result: QuizGradeResult }> {
  return request<{ session: QuizSession; result: QuizGradeResult }>(
    `/api/quiz/sessions/${encodeURIComponent(sessionId)}/submit`,
    { method: 'POST', body: jsonBody({ answers }) }
  );
}

/** Lịch sử các lượt quiz đã nộp của user (mới nhất trước). */
export async function fetchQuizAttempts(): Promise<QuizAttemptSummary[]> {
  const data = await request<{ attempts: QuizAttemptSummary[] }>('/api/quiz/sessions');
  return data.attempts || [];
}

/**
 * Sinh đoạn văn dài (200–300 chữ Hán) từ toàn bộ từ vựng trong các bài của user
 * và lưu vào lịch sử đoạn văn. `model` trống = mặc định máy chủ. Kèm `folderId`
 * (tạo qua popup "Tạo bài" trong folder) thì đoạn được gắn vào folder đó luôn.
 * `lessonRefs` (tùy chọn): chỉ sinh từ các bài đã chọn; bỏ trống = mọi bài của tôi.
 */
export async function generateQuizReadingPassage(
  model?: string,
  folderId?: string,
  lessonRefs?: LessonRef[]
): Promise<{ passage: ReadingPassage; poolSize: number; usedWordCount: number }> {
  const data = await request<{
    passage: ReadingPassage;
    model?: string;
    poolSize: number;
    usedWordCount: number;
  }>('/api/quiz/reading-passage', {
    method: 'POST',
    body: jsonBody({
      ...(model ? { model } : {}),
      ...(folderId ? { folderId } : {}),
      ...(lessonRefs?.length ? { lessonRefs } : {}),
    }),
  });
  return {
    poolSize: data.poolSize || 0,
    usedWordCount: data.usedWordCount || 0,
    passage: data.model ? { ...data.passage, generatedByModel: data.model } : data.passage,
  };
}

/** Chi tiết một lượt quiz của chính user để xem lại. */
export async function fetchQuizSession(sessionId: string): Promise<QuizSession> {
  const data = await request<{ session: QuizSession }>(
    `/api/quiz/sessions/${encodeURIComponent(sessionId)}`
  );
  return data.session;
}

// ============================================================
// Bài hội thoại — dịch nhanh khi nhập hàng loạt
// ============================================================

/** Dịch danh sách câu tiếng Trung sang tiếng Việt (server gọi Gemini/Google). */
export async function translateDialogueLines(texts: string[]): Promise<string[]> {
  if (texts.length === 0) return [];
  const data = await request<{ meanings: string[] }>('/api/dialogue/translate', {
    method: 'POST',
    body: jsonBody({ texts }),
  });
  return data.meanings || [];
}

/** Số từ tối đa mỗi lần gọi phân tích AI phía máy chủ (frontend chia batch theo số này). */
export const VOCAB_ANALYZE_BATCH_SIZE = 100;

/**
 * Phân tích pinyin + bộ thủ bằng AI cho danh sách từ đang thêm vào bài.
 * Server ràng buộc bộ thủ trong thư viện hệ thống; trả kết quả cùng thứ tự
 * với `words` gửi lên kèm model thực tế đã dùng.
 */
export async function analyzeVocabWords(
  words: { hanzi: string; meaning: string }[]
): Promise<{ results: VocabAnalysisResult[]; model: string }> {
  if (words.length === 0) return { results: [], model: '' };
  const data = await request<{ results: VocabAnalysisResult[]; model: string }>(
    '/api/vocab/analyze',
    {
      method: 'POST',
      body: jsonBody({ words }),
    }
  );
  return { results: data.results || [], model: data.model || '' };
}

// ============================================================
// Thư viện Phân tích từ vựng độc lập — folder + bài phân tích + snapshot
// ============================================================

export async function fetchVocabAnalysisLibrary(): Promise<{
  folders: VocabAnalysisFolder[];
  sets: VocabAnalysisSet[];
}> {
  const data = await request<{ folders: VocabAnalysisFolder[]; sets: VocabAnalysisSet[] }>(
    '/api/vocab-analysis/folders'
  );
  return { folders: data.folders || [], sets: data.sets || [] };
}

/** Tạo folder phân tích mới (không id) hoặc đổi tên folder phân tích (có id). */
export async function saveVocabAnalysisFolder(input: {
  id?: string;
  name: string;
}): Promise<VocabAnalysisFolder> {
  const data = await request<{ folder: VocabAnalysisFolder }>('/api/vocab-analysis/folders', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.folder;
}

export async function deleteVocabAnalysisFolder(id: string): Promise<void> {
  await request<void>(`/api/vocab-analysis/folders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * Tạo mới (không id) hoặc cập nhật bài phân tích. Khi tạo mới hoặc đổi lựa chọn
 * từ, server resolve lại nguồn và reset snapshot kết quả (analysis null);
 * đổi tên / folder / model giữ nguyên snapshot đã lưu.
 */
export async function saveVocabAnalysisSet(input: {
  id?: string;
  folderId: string | null;
  name: string;
  model: string;
  sources: VocabAnalysisSource[];
}): Promise<VocabAnalysisSetDetail> {
  const data = await request<{ set: VocabAnalysisSetDetail }>('/api/vocab-analysis/sets', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.set;
}

/** Chi tiết bài phân tích đã lưu (gồm snapshot kết quả, không gọi AI). */
export async function fetchVocabAnalysisSet(id: string): Promise<VocabAnalysisSetDetail> {
  const data = await request<{ set: VocabAnalysisSetDetail }>(
    `/api/vocab-analysis/sets/${encodeURIComponent(id)}`
  );
  return data.set;
}

export async function deleteVocabAnalysisSet(id: string): Promise<void> {
  await request<void>(`/api/vocab-analysis/sets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * Phân tích tối đa 20 từ của bài phân tích bằng AI và ghi vào snapshot.
 * `reset` xoá kết quả cũ của các từ được chọn trước khi áp kết quả mới.
 */
export async function analyzeVocabAnalysisSet(
  setId: string,
  indexes: number[],
  reset = false
): Promise<VocabAnalysisSetDetail> {
  const data = await request<{ set: VocabAnalysisSetDetail }>(
    `/api/vocab-analysis/sets/${encodeURIComponent(setId)}/analyze`,
    {
      method: 'POST',
      body: jsonBody({ indexes, ...(reset ? { reset: true } : {}) }),
    }
  );
  return data.set;
}

// ============================================================
// Chat AI toàn cục (đợt 1: hỏi đáp chung, chỉ giữ hội thoại trong phiên)
// ============================================================

/** Gửi hội thoại tới Chat AI; server tự ghép system prompt và giới hạn ngữ cảnh. */
export async function sendChatMessage(
  messages: ChatMessage[]
): Promise<{ reply: string; model: string }> {
  return request<{ reply: string; model: string }>('/api/chat', {
    method: 'POST',
    body: jsonBody({ messages }),
  });
}

// ============================================================
// Luyện đọc — sinh đoạn văn từ từ vựng của bài
// ============================================================

/**
 * Sinh đoạn văn mới và lưu vào lịch sử của user. `model` trống = mặc định máy chủ.
 * `context` trống = AI tự chọn ngữ cảnh mạch lạc.
 */
export async function generateReadingPassage(
  ownerId: string,
  lessonId: string,
  itemIds: number[],
  model?: string,
  context?: string
): Promise<ReadingPassage> {
  const trimmedContext = context?.trim();
  const data = await request<{ passage: ReadingPassage; model?: string }>(
    `/api/lessons/${encodeURIComponent(lessonId)}/reading-passages`,
    {
      method: 'POST',
      body: jsonBody({
        ownerId,
        itemIds,
        ...(model ? { model } : {}),
        ...(trimmedContext ? { context: trimmedContext } : {}),
      }),
    }
  );
  return data.model ? { ...data.passage, generatedByModel: data.model } : data.passage;
}

/** Danh sách model Gemini free chọn được để sinh đoạn văn + model mặc định máy chủ. */
export async function fetchReadingModels(): Promise<{
  models: ReadingModelOption[];
  defaultModel: string;
}> {
  const data = await request<{ models: ReadingModelOption[]; defaultModel: string }>(
    '/api/reading-passages/models'
  );
  return { models: data.models || [], defaultModel: data.defaultModel || '' };
}

/** Danh sách đoạn văn đã tạo cho một bài học (mới nhất trước). */
export async function fetchReadingPassages(
  ownerId: string,
  lessonId: string
): Promise<ReadingPassage[]> {
  const query = new URLSearchParams({ ownerId });
  const data = await request<{ passages: ReadingPassage[] }>(
    `/api/lessons/${encodeURIComponent(lessonId)}/reading-passages?${query.toString()}`
  );
  return data.passages || [];
}

export async function deleteReadingPassage(passageId: string): Promise<void> {
  await request<void>(`/api/reading-passages/${encodeURIComponent(passageId)}`, {
    method: 'DELETE',
  });
}

/**
 * Sinh đoạn văn từ nhiều bài nguồn (tối đa 6 bài, 120 từ sau dedupe).
 * `model` trống = mặc định; `context` trống = AI tự chọn ngữ cảnh mạch lạc.
 */
export async function generateReadingPassageMulti(
  sources: { ownerId: string; lessonId: string; itemIds: number[] }[],
  model?: string,
  context?: string
): Promise<ReadingPassage> {
  const trimmedContext = context?.trim();
  const data = await request<{ passage: ReadingPassage; model?: string }>(
    '/api/reading-passages/generate',
    {
      method: 'POST',
      body: jsonBody({
        sources,
        ...(model ? { model } : {}),
        ...(trimmedContext ? { context: trimmedContext } : {}),
      }),
    }
  );
  return data.model ? { ...data.passage, generatedByModel: data.model } : data.passage;
}

/** Mọi đoạn văn của tôi + đoạn người khác chia sẻ riêng cho tôi. */
export async function fetchMyReadingPassages(): Promise<ReadingPassage[]> {
  const data = await request<{ passages: ReadingPassage[] }>('/api/reading-passages/mine');
  return data.passages || [];
}

/** Đoạn văn công khai cho Trang chủ (khách cũng xem được). */
export async function fetchPublicReadingPassages(): Promise<ReadingPassage[]> {
  const data = await request<{ passages: ReadingPassage[] }>('/api/reading-passages/public');
  return data.passages || [];
}

/** Chi tiết một đoạn văn (chủ / công khai / được chia sẻ). */
export async function fetchReadingPassage(passageId: string): Promise<ReadingPassage> {
  const data = await request<{ passage: ReadingPassage }>(
    `/api/reading-passages/${encodeURIComponent(passageId)}`
  );
  return data.passage;
}

/** Đặt chế độ chia sẻ đoạn văn: công khai hoặc danh sách tài khoản. */
export async function updateReadingPassageSharing(
  passageId: string,
  isPublic: boolean,
  sharedWith: string[]
): Promise<void> {
  await request<void>(`/api/reading-passages/${encodeURIComponent(passageId)}/share`, {
    method: 'PUT',
    body: jsonBody({ isPublic, sharedWith }),
  });
}

/**
 * Gửi câu trả lời cho các câu hỏi hiểu đoạn văn để AI chấm và lưu lượt làm.
 * `answers` xếp theo thứ tự câu hỏi trong passage.questions.
 */
export async function gradeReadingPassage(
  passageId: string,
  answers: string[],
  model?: string
): Promise<{ result: ReadingGradeResult; attempt: ReadingPassageAttempt }> {
  return request<{ result: ReadingGradeResult; attempt: ReadingPassageAttempt }>(
    `/api/reading-passages/${encodeURIComponent(passageId)}/grade`,
    {
      method: 'POST',
      body: jsonBody({ answers, ...(model ? { model } : {}) }),
    }
  );
}

/** Các lượt làm câu hỏi của tôi cho một đoạn văn (mới nhất trước). */
export async function fetchReadingPassageAttempts(
  passageId: string
): Promise<ReadingPassageAttempt[]> {
  const data = await request<{ attempts: ReadingPassageAttempt[] }>(
    `/api/reading-passages/${encodeURIComponent(passageId)}/attempts`
  );
  return data.attempts || [];
}

// ============================================================
// Folder lưu trữ bài học
// ============================================================

export async function fetchLessonFolders(): Promise<LessonFolder[]> {
  const data = await request<{ folders: LessonFolder[] }>('/api/folders');
  return data.folders || [];
}

/** Tạo folder mới (không id) hoặc đổi tên folder (có id). */
export async function saveLessonFolder(input: {
  id?: string;
  name: string;
}): Promise<LessonFolder> {
  const data = await request<{ folder: LessonFolder }>('/api/folders', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.folder;
}

export async function deleteLessonFolder(id: string): Promise<void> {
  await request<void>(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Thêm/di chuyển bài vào folder; trả về danh sách folder mới nhất. */
export async function addLessonFolderItems(
  folderId: string,
  items: LessonRef[]
): Promise<LessonFolder[]> {
  const data = await request<{ folders: LessonFolder[] }>(
    `/api/folders/${encodeURIComponent(folderId)}/items`,
    { method: 'POST', body: jsonBody({ items }) }
  );
  return data.folders || [];
}

/** Bỏ một bài khỏi folder; trả về danh sách folder mới nhất. */
export async function removeLessonFolderItem(
  folderId: string,
  item: LessonRef
): Promise<LessonFolder[]> {
  const data = await request<{ folders: LessonFolder[] }>(
    `/api/folders/${encodeURIComponent(folderId)}/items`,
    { method: 'DELETE', body: jsonBody(item) }
  );
  return data.folders || [];
}

/** Gắn một đoạn văn đã có vào folder (di chuyển khỏi folder cũ); trả về folder mới nhất. */
export async function addReadingPassageFolderItem(
  folderId: string,
  passageId: string
): Promise<LessonFolder[]> {
  const data = await request<{ folders: LessonFolder[] }>(
    `/api/folders/${encodeURIComponent(folderId)}/passage-items`,
    { method: 'POST', body: jsonBody({ passageId }) }
  );
  return data.folders || [];
}

/** Bỏ một đoạn văn khỏi folder; trả về danh sách folder mới nhất. */
export async function removeReadingPassageFolderItem(
  folderId: string,
  passageId: string
): Promise<LessonFolder[]> {
  const data = await request<{ folders: LessonFolder[] }>(
    `/api/folders/${encodeURIComponent(folderId)}/passage-items`,
    { method: 'DELETE', body: jsonBody({ passageId }) }
  );
  return data.folders || [];
}

// ============================================================
// Thư viện bộ thủ
// ============================================================

export async function fetchRadicals(): Promise<Radical[]> {
  const data = await request<{ radicals: Radical[] }>('/api/radicals');
  return data.radicals || [];
}

/** Thêm mới (không id) hoặc cập nhật (có id) một bộ thủ. Chỉ admin. */
export async function saveRadical(
  input: Omit<Radical, 'id'> & { id?: string }
): Promise<Radical> {
  const data = await request<{ radical: Radical }>('/api/radicals', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.radical;
}

export async function deleteRadical(id: string): Promise<void> {
  await request<void>(`/api/radicals/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function deleteRadicals(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const data = await request<{ count: number }>('/api/radicals/delete', {
    method: 'POST',
    body: jsonBody({ ids }),
  });
  return Number(data.count) || 0;
}

export async function importRadicals(rows: ParsedRadicalRow[]): Promise<number> {
  const data = await request<{ count: number }>('/api/radicals/import', {
    method: 'POST',
    body: jsonBody({ rows }),
  });
  return Number(data.count) || 0;
}

// ============================================================
// Admin users
// ============================================================

export async function fetchManagedUsers(): Promise<ManagedUser[]> {
  const data = await request<{ users: ManagedUser[] }>('/api/admin/users');
  return data.users || [];
}

/** Tạo mới (không id) hoặc cập nhật tài khoản login_users. Chỉ admin. */
export async function saveManagedUser(input: {
  id?: string;
  username: string;
  password: string;
  email: string;
  role: 'user' | 'admin';
  isActive: boolean;
}): Promise<ManagedUser> {
  const data = await request<{ user: ManagedUser }>('/api/admin/users', {
    method: 'POST',
    body: jsonBody(input),
  });
  return data.user;
}

export async function deleteManagedUser(id: string): Promise<void> {
  await request<void>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ============================================================
// Admin reports
// ============================================================

export async function fetchAdminOverview(): Promise<AdminOverview> {
  return request<AdminOverview>('/api/admin/overview');
}

export async function fetchAdminLessonStats(
  from: string,
  to: string,
  period: 'day' | 'week' | 'month'
): Promise<AdminStatsPoint[]> {
  const query = new URLSearchParams({ period });
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  return request<AdminStatsPoint[]>(`/api/admin/stats?${query.toString()}`);
}

export async function fetchAdminLessonReport(
  from: string,
  to: string,
  limit: number,
  offset: number
): Promise<AdminReportRow[]> {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  return request<AdminReportRow[]>(`/api/admin/report?${query.toString()}`);
}
