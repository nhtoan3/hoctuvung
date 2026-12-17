import { Router, Request, Response, NextFunction } from 'express';
import { ApiError } from './errors.js';
import { emptyGrammarDoc, grammarDocToText, normalizeGrammarDoc } from './grammarDoc.js';
import { AuthedRequest, optionalAuth, requireAdmin, requireAuth, signToken } from './auth.js';
import {
  GEMINI_API_KEY,
  SUPABASE_CONFIGURED,
  TWO_FACTOR_ENABLED,
} from './config.js';
import { sendOtpEmail } from './mailer.js';
import {
  beginRegistration,
  issueOtp,
  canReceiveOtp,
  maskEmail,
  resendOtp,
  resendRegistration,
  verifyOtp,
  verifyRegistration,
} from './otp.js';
import {
  AuthUser,
  DialogueContent,
  DialogueQuestion,
  DialogueQuestionType,
  DialogueTurn,
  Lesson,
  LessonKind,
  LessonRef,
  QuizSession,
  ReadingSourceRef,
  VocabItem,
} from './types.js';
import {
  addLessonFolderItems,
  assertOwnLessonFolder,
  attachReadingPassageToFolder,
  deleteLesson,
  deleteLessonFolder,
  deleteManagedUser,
  deleteRadical,
  deleteRadicals,
  deleteReadingPassage,
  fetchAdminLessonReport,
  fetchAdminLessonStats,
  fetchAdminOverview,
  fetchDialogueAttempts,
  fetchLessonFolders,
  fetchLessonForViewer,
  fetchManagedUsers,
  fetchMyReadingPassages,
  fetchOwnLessons,
  fetchPublicLessons,
  fetchPublicReadingPassages,
  fetchQuizAttempts,
  fetchQuizSessionForUser,
  fetchRadicals,
  fetchReadingPassageAttempts,
  fetchReadingPassageForViewer,
  fetchReadingPassages,
  fetchSharedLessons,
  importRadicals,
  listShareUsers,
  loginUser,
  registerUser,
  removeLessonFolderItem,
  removeReadingPassageFromFolder,
  saveDialogueAttempt,
  saveLessonFolder,
  saveManagedUser,
  saveRadical,
  saveReadingPassage,
  saveQuizSession,
  saveReadingPassageAttempt,
  submitQuizSession,
  syncAllLessons,
  updateLessonSharing,
  updateReadingPassageSharing,
  upsertLesson,
} from './supabase.js';
import { gradeQuestions } from './grading.js';
import { normalizeSearchQuery, searchAll } from './search.js';
import { translateLines } from './translate.js';
import {
  allowVocabAnalysis,
  analyzeVocabWords,
  normalizeVocabAnalyzeWords,
} from './vocabAnalyze.js';
import { allowChatMessage, chatReply, normalizeChatMessages } from './chat.js';
import {
  allowReadingGeneration,
  allowReadingGrading,
  generateReadingPassage,
  gradeReadingAnswers,
  isAllowedReadingModel,
  listReadingModels,
  MAX_READING_CONTEXT_LENGTH,
  MAX_READING_ITEMS,
  MIN_READING_ITEMS,
} from './reading.js';
import {
  allowQuizAiGeneration,
  buildMcqQuestions,
  buildQuizPool,
  generateOrderingQuestions,
  gradeQuizQuestions,
  MAX_QUIZ_READING_WORDS,
  parseQuizCount,
  parseQuizMode,
  selectReadingWords,
  toPublicQuizQuestions,
} from './quiz.js';

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

function asyncHandler(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizeItemsInput(raw: unknown): VocabItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      radicals: String(item.radicals ?? ''),
      status: (item.status === 1 || item.status === 2 ? item.status : 0) as VocabItem['status'],
    }));
}

const DIALOGUE_QUESTION_TYPES: DialogueQuestionType[] = [
  'single_choice',
  'multi_choice',
  'true_false',
  'fill_blank',
  'ordering',
  'short_answer',
];

function normalizeDialogueInput(raw: unknown): DialogueContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;

  const turns: DialogueTurn[] = (Array.isArray(source.turns) ? source.turns : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 200)
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      speaker: str(item.speaker).slice(0, 40),
      hanzi: str(item.hanzi).slice(0, 500),
      pinyin: str(item.pinyin).slice(0, 500),
      meaning: str(item.meaning).slice(0, 1000),
      audioUrl: typeof item.audioUrl === 'string' ? item.audioUrl.slice(0, 1000) : null,
    }));

  const questions: DialogueQuestion[] = (Array.isArray(source.questions) ? source.questions : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 100)
    .map((item, idx) => {
      const type = DIALOGUE_QUESTION_TYPES.includes(item.type as DialogueQuestionType)
        ? (item.type as DialogueQuestionType)
        : 'single_choice';
      const question: DialogueQuestion = {
        id: Number(item.id) || idx + 1,
        type,
        prompt: str(item.prompt).slice(0, 2000),
        options: Array.isArray(item.options)
          ? item.options.map((value) => str(value).slice(0, 500))
          : undefined,
        explanation: typeof item.explanation === 'string'
          ? item.explanation.slice(0, 2000)
          : undefined,
        rubric: typeof item.rubric === 'string' ? item.rubric.slice(0, 2000) : undefined,
        points: Number.isFinite(Number(item.points))
          ? Math.max(0, Math.trunc(Number(item.points)))
          : undefined,
      };
      if (Array.isArray(item.answer)) {
        question.answer = item.answer.map((value) =>
          typeof value === 'number' ? value : str(value)
        ) as number[] | string[];
      } else if (typeof item.answer === 'string') {
        question.answer = item.answer.slice(0, 2000);
      }
      return question;
    });

  return {
    title: str(source.title).slice(0, 200) || undefined,
    scenario: str(source.scenario).slice(0, 1000) || undefined,
    level: str(source.level).slice(0, 50) || undefined,
    audioUrl: typeof source.audioUrl === 'string' ? source.audioUrl.slice(0, 1000) : null,
    turns,
    questions,
  };
}

/** Độ dài tối đa nội dung bài ngữ pháp (ký tự). */
const MAX_NOTE_TEXT_LENGTH = 200_000;

function normalizeKindInput(raw: unknown): LessonKind {
  if (raw === 'dialogue' || raw === 'note') return raw;
  return 'vocab';
}

function parseLesson(body: unknown, userId: string): Lesson {
  const source = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const id = str(source.id).trim();
  const name = str(source.name).trim();
  if (!id) throw new ApiError(400, 'Bài học thiếu id.');
  if (!name) throw new ApiError(400, 'Tên bài học không được để trống.');
  const kind = normalizeKindInput(source.kind);
  const noteDoc = kind === 'note' ? normalizeGrammarDoc(source.noteDoc) : emptyGrammarDoc();
  return {
    id,
    name,
    createdAt: Number(source.createdAt) || Date.now(),
    items: kind === 'note' ? [] : normalizeItemsInput(source.items),
    kind,
    dialogue: kind === 'dialogue' ? normalizeDialogueInput(source.dialogue) : null,
    noteDoc,
    // Văn bản thuần luôn do server sinh từ document, client không gửi.
    noteText: kind === 'note' ? grammarDocToText(noteDoc).slice(0, MAX_NOTE_TEXT_LENGTH) : '',
    isPublic: Boolean(source.isPublic),
    ownerId: userId,
  };
}

/** Chuẩn hóa tham chiếu bài học trong body (bài của mình hoặc được chia sẻ). */
function parseLessonRef(raw: unknown): LessonRef {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ownerId = str(source.ownerId).trim();
  const lessonId = str(source.lessonId).trim();
  if (!ownerId || !lessonId) {
    throw new ApiError(400, 'Bài học thiếu ownerId hoặc id.');
  }
  return { ownerId, lessonId };
}

function parsePeriod(value: unknown): 'day' | 'week' | 'month' {
  return value === 'week' || value === 'month' ? value : 'day';
}

/** Danh sách id tài khoản được chia sẻ, bỏ rỗng/trùng và giới hạn số lượng. */
function parseSharedWith(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(ids)].slice(0, 500);
}

function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/** Chuẩn hóa một dòng bộ thủ từ body / file import. */
function normalizeRadicalRow(
  raw: unknown,
  requireName: boolean
): { radical: string; variants: string; name: string; meaning: string } {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const radical = str(source.radical).trim().slice(0, 8);
  const name = str(source.name).trim().slice(0, 100);
  if (!radical) {
    throw new ApiError(400, 'Bộ thủ không được để trống.');
  }
  if (requireName && !name) {
    throw new ApiError(400, 'Tên Hán Việt không được để trống.');
  }
  return {
    radical,
    variants: str(source.variants).trim().slice(0, 60),
    name: name || radical,
    meaning: str(source.meaning).trim().slice(0, 500),
  };
}

/** Chuẩn hóa dữ liệu tài khoản từ body Admin manager. */
function normalizeManagedUser(raw: unknown, requirePassword: boolean) {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const username = str(source.username).trim().toLowerCase().slice(0, 50);
  const email = str(source.email).trim().slice(0, 200);
  const password = str(source.password);
  const role = str(source.role).trim();
  const isActive = source.isActive === undefined ? true : Boolean(source.isActive);

  if (username.length < 3) {
    throw new ApiError(400, 'Tên đăng nhập phải có ít nhất 3 ký tự.');
  }
  if (role !== 'user' && role !== 'admin') {
    throw new ApiError(400, 'Vai trò không hợp lệ.');
  }
  if (requirePassword && password.length < 6) {
    throw new ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.');
  }
  if (password && password.length < 6) {
    throw new ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.');
  }

  return { username, email, password, role: role as 'user' | 'admin', isActive };
}

export const apiRouter = Router();

// ============================================================
// Health
// ============================================================

apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    configured: SUPABASE_CONFIGURED,
    twoFactor: TWO_FACTOR_ENABLED,
    ai: Boolean(GEMINI_API_KEY),
    tts: false,
    time: new Date().toISOString(),
  });
});

// ============================================================
// Users — danh sách tài khoản để chọn khi chia sẻ bài
// ============================================================

apiRouter.get(
  '/users',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const users = await listShareUsers(req.authUser!.id);
    res.json({ users });
  })
);

// ============================================================
// Auth
// ============================================================

/**
 * Trả phiên đăng nhập, hoặc bước 2FA nếu đã cấu hình Gmail và tài khoản có email.
 * Mã 6 số gửi qua Gmail SMTP; frontend chỉ nhận challengeId + email đã ẩn.
 */
async function respondWithSession(user: AuthUser, res: Response): Promise<void> {
  if (TWO_FACTOR_ENABLED && canReceiveOtp(user.email)) {
    const challenge = await issueOtp(user);
    await sendOtpEmail(challenge.email, challenge.code);
    res.json({
      requires2fa: true,
      purpose: 'login',
      challengeId: challenge.challengeId,
      email: maskEmail(challenge.email),
    });
    return;
  }

  res.json({ user, token: signToken(user) });
}

apiRouter.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    const username = str(req.body?.username).trim();
    const password = str(req.body?.password);
    if (!username || !password) {
      throw new ApiError(400, 'Nhập tên đăng nhập và mật khẩu.');
    }
    const user = await loginUser(username, password);
    await respondWithSession(user, res);
  })
);

apiRouter.post(
  '/auth/register',
  asyncHandler(async (req, res) => {
    const username = str(req.body?.username).trim();
    const password = str(req.body?.password);
    const email = str(req.body?.email).trim();
    if (username.length < 3) throw new ApiError(400, 'Tên đăng nhập phải có ít nhất 3 ký tự.');
    if (password.length < 6) throw new ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.');

    // Chưa cấu hình gửi mail: giữ luồng cũ (tạo tài khoản ngay) để app không chết.
    if (!TWO_FACTOR_ENABLED) {
      const user = await registerUser(username, password, email);
      res.json({ user, token: signToken(user) });
      return;
    }

    // Đã cấu hình mail: bắt buộc xác thực email mới tạo tài khoản.
    if (!canReceiveOtp(email)) {
      throw new ApiError(400, 'Nhập email hợp lệ để nhận mã xác nhận.');
    }
    const challenge = await beginRegistration({ username, email, password });
    await sendOtpEmail(challenge.email, challenge.code);
    res.json({
      requires2fa: true,
      purpose: 'register',
      challengeId: challenge.challengeId,
      email: maskEmail(challenge.email),
    });
  })
);

// Xác nhận email đăng ký: đúng mã thì tạo tài khoản và trả token luôn.
apiRouter.post(
  '/auth/register/verify',
  asyncHandler(async (req, res) => {
    const challengeId = str(req.body?.challengeId).trim();
    const code = str(req.body?.code).replace(/\D/g, '');
    if (!challengeId) throw new ApiError(400, 'Thiếu phiên đăng ký. Hãy đăng ký lại.');
    if (code.length !== 6) throw new ApiError(400, 'Mã xác nhận gồm 6 chữ số.');
    const user = await verifyRegistration(challengeId, code);
    res.json({ user, token: signToken(user) });
  })
);

// Gửi lại mã xác nhận khi đăng ký.
apiRouter.post(
  '/auth/register/resend',
  asyncHandler(async (req, res) => {
    const challengeId = str(req.body?.challengeId).trim();
    if (!challengeId) throw new ApiError(400, 'Thiếu phiên đăng ký. Hãy đăng ký lại.');
    const challenge = await resendRegistration(challengeId);
    await sendOtpEmail(challenge.email, challenge.code);
    res.json({
      requires2fa: true,
      purpose: 'register',
      challengeId: challenge.challengeId,
      email: maskEmail(challenge.email),
    });
  })
);

// Bước 2: kiểm tra mã 6 số gửi qua email.
apiRouter.post(
  '/auth/2fa/verify',
  asyncHandler(async (req, res) => {
    const challengeId = str(req.body?.challengeId).trim();
    const code = str(req.body?.code).replace(/\D/g, '');
    if (!challengeId) throw new ApiError(400, 'Thiếu phiên xác thực. Hãy đăng nhập lại.');
    if (code.length !== 6) throw new ApiError(400, 'Mã xác thực gồm 6 chữ số.');
    const user = await verifyOtp(challengeId, code);
    res.json({ user, token: signToken(user) });
  })
);

// Gửi lại mã cho phiên còn hiệu lực.
apiRouter.post(
  '/auth/2fa/resend',
  asyncHandler(async (req, res) => {
    const challengeId = str(req.body?.challengeId).trim();
    if (!challengeId) throw new ApiError(400, 'Thiếu phiên xác thực. Hãy đăng nhập lại.');
    const challenge = await resendOtp(challengeId);
    await sendOtpEmail(challenge.email, challenge.code);
    res.json({
      requires2fa: true,
      challengeId: challenge.challengeId,
      email: maskEmail(challenge.email),
    });
  })
);

// ============================================================
// Lessons
// ============================================================

apiRouter.get(
  '/lessons/mine',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await fetchOwnLessons(req.authUser!.id);
    res.json({ lessons });
  })
);

apiRouter.get(
  '/lessons/public',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await fetchPublicLessons(req.authUser?.id);
    res.json({ lessons });
  })
);

apiRouter.get(
  '/lessons/shared',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await fetchSharedLessons(req.authUser!.id);
    res.json({ lessons });
  })
);

apiRouter.put(
  '/lessons/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lesson = parseLesson({ ...req.body, id: req.params.id }, req.authUser!.id);
    await upsertLesson(lesson, req.authUser!.id);
    res.json({ lesson });
  })
);

// Chia sẻ: công khai (mọi người) hoặc danh sách tài khoản cụ thể.
apiRouter.put(
  '/lessons/:id/share',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Bài học thiếu id.');
    const isPublic = Boolean(req.body?.isPublic);
    const sharedWith = isPublic ? [] : parseSharedWith(req.body?.sharedWith);
    await updateLessonSharing(id, req.authUser!.id, isPublic, sharedWith);
    res.json({ isPublic, sharedWith });
  })
);

apiRouter.delete(
  '/lessons/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) throw new ApiError(400, 'Bài học thiếu id.');
    await deleteLesson(id, req.authUser!.id);
    res.status(204).end();
  })
);

apiRouter.post(
  '/lessons/sync',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const raw = Array.isArray(req.body?.lessons) ? req.body.lessons : null;
    if (!raw) throw new ApiError(400, 'Danh sách bài học không hợp lệ.');
    const lessons = raw.map((item: unknown) => parseLesson(item, req.authUser!.id));
    await syncAllLessons(lessons, req.authUser!.id);
    res.json({ lessons });
  })
);

// ============================================================
// Bài hội thoại — chấm & lưu lượt làm bài
// ============================================================

apiRouter.post(
  '/lessons/:id/attempts',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessonId = str(req.params.id).trim();
    const ownerId = str(req.body?.ownerId).trim();
    if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
    if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const lesson = await fetchLessonForViewer(ownerId, lessonId, req.authUser!.id);
    if (lesson.kind !== 'dialogue' || !lesson.dialogue) {
      throw new ApiError(400, 'Bài học này không phải bài hội thoại.');
    }

    const result = gradeQuestions(lesson.dialogue.questions || [], answers);
    const attempt = await saveDialogueAttempt({
      userId: req.authUser!.id,
      ownerId,
      lessonId,
      kind: 'questions',
      score: result.percent,
      payload: { answers },
      detail: result,
    });

    res.json({ result, attempt });
  })
);

apiRouter.get(
  '/lessons/:id/attempts',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessonId = str(req.params.id).trim();
    const ownerId = str(req.query.ownerId).trim();
    const kind = req.query.kind === 'pronunciation' ? 'pronunciation' : 'questions';
    if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
    if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

    const attempts = await fetchDialogueAttempts(
      req.authUser!.id,
      ownerId,
      lessonId,
      kind
    );
    res.json({ attempts });
  })
);

// ============================================================
// Luyện đọc — sinh đoạn văn từ từ vựng của bài
// ============================================================

const MAX_READING_SOURCES = 6;

interface ReadingSourceInput {
  ownerId: string;
  lessonId: string;
  itemIds: number[];
}

function parseReadingItemIds(raw: unknown): number[] {
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  return [
    ...new Set(
      list
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    ),
  ];
}

/** Model AI người dùng chọn (bỏ trống = mặc định máy chủ); chỉ chấp nhận model free trong danh sách. */
function parseReadingModel(raw: unknown): string {
  const model = str(raw).trim();
  if (model && !isAllowedReadingModel(model)) {
    throw new ApiError(400, 'Model AI không hợp lệ. Hãy chọn một model trong danh sách.');
  }
  return model;
}

/** Ngữ cảnh sinh đoạn văn người dùng chọn/nhập (tùy chọn); gộp khoảng trắng + cắt theo giới hạn server. */
function parseReadingContext(raw: unknown): string {
  return str(raw)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_READING_CONTEXT_LENGTH);
}

/** Sinh + lưu đoạn văn từ nhiều bài nguồn (từ thật lấy từ lesson.items, dedupe theo hanzi). */
async function generatePassageFromSources(
  userId: string,
  sources: ReadingSourceInput[],
  model?: string,
  context?: string
) {
  if (sources.length === 0) throw new ApiError(400, 'Thiếu danh sách bài nguồn.');
  if (sources.length > MAX_READING_SOURCES) {
    throw new ApiError(400, `Mỗi đoạn văn chỉ gộp từ tối đa ${MAX_READING_SOURCES} bài học.`);
  }

  const words: { hanzi: string; pinyin: string; meaning: string }[] = [];
  const seenHanzi = new Set<string>();
  const sourceRefs: ReadingSourceRef[] = [];

  for (const source of sources) {
    const lesson = await fetchLessonForViewer(source.ownerId, source.lessonId, userId);
    if (lesson.kind !== 'vocab') {
      throw new ApiError(400, 'Chỉ tạo đoạn văn được từ bài học từ vựng.');
    }
    sourceRefs.push({
      ownerId: source.ownerId,
      lessonId: source.lessonId,
      lessonName: lesson.name || '',
    });
    const idSet = new Set(source.itemIds);
    for (const item of lesson.items) {
      if (!idSet.has(item.id)) continue;
      const hanzi = item.hanzi.trim();
      if (!hanzi || seenHanzi.has(hanzi)) continue;
      seenHanzi.add(hanzi);
      words.push({ hanzi, pinyin: item.pinyin, meaning: item.meaning });
    }
  }

  if (words.length < MIN_READING_ITEMS) {
    throw new ApiError(400, `Chọn ít nhất ${MIN_READING_ITEMS} từ vựng để tạo đoạn văn.`);
  }
  if (words.length > MAX_READING_ITEMS) {
    throw new ApiError(400, `Mỗi lần chỉ tạo được đoạn văn từ tối đa ${MAX_READING_ITEMS} từ.`);
  }

  if (!allowReadingGeneration(userId)) {
    throw new ApiError(429, 'Bạn tạo đoạn văn quá nhanh, thử lại sau ít phút.');
  }

  const lessonName = sourceRefs.map((ref) => ref.lessonName).filter(Boolean).join(', ') || 'Bài học';
  const generated = await generateReadingPassage({ words, lessonName, model, context });
  const passage = await saveReadingPassage({
    userId,
    sourceRefs,
    title: generated.title,
    titleMeaning: generated.titleMeaning,
    sourceWords: words,
    sentences: generated.sentences,
    questions: generated.questions,
  });
  return { passage, model: generated.model };
}

apiRouter.post(
  '/lessons/:id/reading-passages',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessonId = str(req.params.id).trim();
    const ownerId = str(req.body?.ownerId).trim();
    if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
    if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

    const itemIds = parseReadingItemIds(req.body?.itemIds);
    const model = parseReadingModel(req.body?.model);
    const { passage, model: usedModel } = await generatePassageFromSources(
      req.authUser!.id,
      [{ ownerId, lessonId, itemIds }],
      model,
      parseReadingContext(req.body?.context) || undefined
    );
    res.json({ passage, model: usedModel });
  })
);

apiRouter.post(
  '/reading-passages/generate',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const rawSources: unknown[] = Array.isArray(req.body?.sources) ? req.body.sources : [];
    const sources: ReadingSourceInput[] = rawSources.map((raw) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        ownerId: str(item.ownerId).trim(),
        lessonId: str(item.lessonId).trim(),
        itemIds: parseReadingItemIds(item.itemIds),
      };
    });
    if (sources.some((source) => !source.ownerId || !source.lessonId)) {
      throw new ApiError(400, 'Thiếu ownerId/lessonId của một bài nguồn.');
    }
    const { passage, model: usedModel } = await generatePassageFromSources(
      req.authUser!.id,
      sources,
      parseReadingModel(req.body?.model),
      parseReadingContext(req.body?.context) || undefined
    );
    res.json({ passage, model: usedModel });
  })
);

apiRouter.get(
  '/reading-passages/models',
  requireAuth,
  asyncHandler(async (_req: AuthedRequest, res) => {
    res.json(listReadingModels());
  })
);

apiRouter.get(
  '/reading-passages/mine',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const passages = await fetchMyReadingPassages(req.authUser!.id);
    res.json({ passages });
  })
);

apiRouter.get(
  '/reading-passages/public',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const passages = await fetchPublicReadingPassages(req.authUser?.id);
    res.json({ passages });
  })
);

// ============================================================
// Tìm kiếm toàn hệ thống (bài học, từ vựng, hội thoại, đoạn văn, folder)
// ============================================================

apiRouter.get(
  '/search',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const query = normalizeSearchQuery(req.query.q);
    const limit = boundedInt(req.query.limit, 10, 1, 50);
    res.json(await searchAll(req.authUser?.id, query, limit));
  })
);

apiRouter.get(
  '/reading-passages/:id',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
    const passage = await fetchReadingPassageForViewer(id, req.authUser?.id);
    res.json({ passage });
  })
);

apiRouter.put(
  '/reading-passages/:id/share',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
    const isPublic = req.body?.isPublic === true;
    const rawShared: unknown[] = Array.isArray(req.body?.sharedWith) ? req.body.sharedWith : [];
    if (rawShared.length > 100) throw new ApiError(400, 'Danh sách chia sẻ quá dài.');
    const sharedWith = rawShared.map((value) => str(value).trim()).filter(Boolean);
    await updateReadingPassageSharing(id, req.authUser!.id, isPublic, sharedWith);
    res.json({ ok: true });
  })
);

apiRouter.get(
  '/lessons/:id/reading-passages',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessonId = str(req.params.id).trim();
    const ownerId = str(req.query.ownerId).trim();
    if (!lessonId) throw new ApiError(400, 'Bài học thiếu id.');
    if (!ownerId) throw new ApiError(400, 'Thiếu ownerId của bài học.');

    const passages = await fetchReadingPassages(req.authUser!.id, ownerId, lessonId);
    res.json({ passages });
  })
);

apiRouter.delete(
  '/reading-passages/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
    const deleted = await deleteReadingPassage(req.authUser!.id, id);
    if (!deleted) throw new ApiError(404, 'Không tìm thấy đoạn văn.');
    res.status(204).end();
  })
);

// Câu hỏi hiểu đoạn văn: AI chấm câu trả lời tự luận và lưu lượt làm của user.
apiRouter.post(
  '/reading-passages/:id/grade',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
    const userId = req.authUser!.id;
    const passage = await fetchReadingPassageForViewer(id, userId);
    const questions = passage.questions || [];
    if (questions.length === 0) {
      throw new ApiError(400, 'Đoạn văn này chưa có câu hỏi. Hãy tạo đoạn văn mới.');
    }
    const rawAnswers: unknown[] = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const answers = questions.map((_, index) =>
      str(rawAnswers[index]).trim().slice(0, 500)
    );
    if (!allowReadingGrading(userId)) {
      throw new ApiError(429, 'Bạn chấm bài quá nhanh, thử lại sau ít phút.');
    }
    const result = await gradeReadingAnswers({
      title: passage.title,
      sentences: passage.sentences,
      questions,
      answers,
      model: parseReadingModel(req.body?.model) || undefined,
    });
    const attempt = await saveReadingPassageAttempt({
      passageId: passage.id,
      userId,
      score: result.percent,
      answers,
      detail: result,
    });
    res.json({ result, attempt });
  })
);

apiRouter.get(
  '/reading-passages/:id/attempts',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Đoạn văn thiếu id.');
    // Chỉ xem được lượt làm khi xem được chính đoạn văn đó.
    await fetchReadingPassageForViewer(id, req.authUser!.id);
    const attempts = await fetchReadingPassageAttempts(req.authUser!.id, id);
    res.json({ attempts });
  })
);

// ============================================================
// Quiz tổng hợp từ tất cả bài của user (quiz_attempts)
// ============================================================

/** Lượt chưa nộp: chỉ gửi bản câu hỏi đã ẩn đáp án chuẩn cho client. */
function toClientQuizSession(session: QuizSession): QuizSession {
  return { ...session, questions: toPublicQuizQuestions(session.questions) };
}

apiRouter.post(
  '/quiz/sessions',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const count = parseQuizCount(req.body?.count);
    const mode = parseQuizMode(req.body?.mode);
    const model = parseReadingModel(req.body?.model) || undefined;

    const pool = buildQuizPool(await fetchOwnLessons(userId));
    if (pool.length < 4) {
      throw new ApiError(
        400,
        'Bạn cần ít nhất 4 từ vựng khác nhau trong các bài của mình để tạo quiz. Hãy thêm từ vào bài học trước.'
      );
    }

    let questions;
    let usedModel = '';
    if (mode === 'mcq') {
      questions = buildMcqQuestions(pool, count);
    } else {
      if (!allowQuizAiGeneration(userId)) {
        throw new ApiError(429, 'Bạn tạo quiz sắp xếp quá nhanh, thử lại sau ít phút.');
      }
      const generated = await generateOrderingQuestions({
        pool,
        requestedCount: count,
        model,
      });
      questions = generated.questions;
      usedModel = generated.model;
    }
    if (questions.length === 0) {
      throw new ApiError(400, 'Không tạo được câu hỏi từ các từ hiện có trong bài của bạn.');
    }

    const session = await saveQuizSession({
      userId,
      mode,
      requestedCount: count,
      questions,
      model: usedModel,
    });
    res.json({
      session: toClientQuizSession(session),
      model: usedModel,
      poolSize: pool.length,
      questionCount: questions.length,
      requestedCount: count,
    });
  })
);

apiRouter.post(
  '/quiz/sessions/:id/submit',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Lượt quiz thiếu id.');
    const userId = req.authUser!.id;

    const session = await fetchQuizSessionForUser(id, userId);
    if (!session) throw new ApiError(404, 'Không tìm thấy lượt quiz.');
    if (session.submittedAt || session.score !== null) {
      throw new ApiError(400, 'Lượt quiz này đã nộp rồi.');
    }

    // Kích thước kho từ chỉ để ghi vào detail; lỗi đọc lại không chặn việc nộp.
    let poolSize = 0;
    try {
      poolSize = buildQuizPool(await fetchOwnLessons(userId)).length;
    } catch {
      poolSize = 0;
    }

    const graded = gradeQuizQuestions(session.questions, req.body?.answers, poolSize, session.model);
    const updated = await submitQuizSession({
      sessionId: id,
      userId,
      answers: graded.answers,
      score: graded.result.percent,
      detail: graded.result,
    });
    if (!updated) throw new ApiError(400, 'Lượt quiz này đã nộp rồi.');
    res.json({ session: updated, result: graded.result });
  })
);

apiRouter.get(
  '/quiz/sessions',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ attempts: await fetchQuizAttempts(req.authUser!.id) });
  })
);

apiRouter.get(
  '/quiz/sessions/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Lượt quiz thiếu id.');
    const session = await fetchQuizSessionForUser(id, req.authUser!.id);
    if (!session) throw new ApiError(404, 'Không tìm thấy lượt quiz.');
    res.json({ session: session.submittedAt ? session : toClientQuizSession(session) });
  })
);

// Đoạn văn dài từ toàn bộ kho từ của user (200–300 chữ Hán, lưu vào reading_passages như luyện đọc cũ).
// Tạo qua popup "Tạo bài" kèm folderId: validate folder trước khi gọi AI rồi gắn đoạn vào folder.
// `lessonRefs` tùy chọn: chỉ sinh từ các bài đã chọn (bài của chính user); thiếu/rỗng = tất cả bài như cũ.
apiRouter.post(
  '/quiz/reading-passage',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const folderId = str(req.body?.folderId).trim();
    if (folderId) await assertOwnLessonFolder(userId, folderId);
    const lessons = await fetchOwnLessons(userId);
    const rawRefs = Array.isArray(req.body?.lessonRefs) ? req.body.lessonRefs : [];
    const wanted = new Set<string>();
    for (const raw of rawRefs.slice(0, 200)) {
      if (!raw || typeof raw !== 'object') continue;
      const ref = raw as Record<string, unknown>;
      const ownerId = str(ref.ownerId).trim();
      const lessonId = str(ref.lessonId).trim();
      if (ownerId && lessonId) wanted.add(`${ownerId}:${lessonId}`);
    }
    const selectedLessons = wanted.size
      ? lessons.filter((lesson) => wanted.has(`${userId}:${lesson.id}`))
      : lessons;
    const pool = buildQuizPool(selectedLessons);
    if (pool.length < MIN_READING_ITEMS) {
      throw new ApiError(
        400,
        `Bạn cần ít nhất ${MIN_READING_ITEMS} từ vựng khác nhau trong các bài của mình để tạo đoạn văn. Hãy thêm từ vào bài học trước.`
      );
    }
    if (!allowReadingGeneration(userId)) {
      throw new ApiError(429, 'Bạn tạo đoạn văn quá nhanh, thử lại sau ít phút.');
    }

    const promptWords = selectReadingWords(pool, MAX_QUIZ_READING_WORDS);
    const sourceRefs = selectedLessons
      .filter((lesson) => lesson.kind === 'vocab')
      .map((lesson) => ({
        ownerId: userId,
        lessonId: lesson.id,
        lessonName: lesson.name || '',
      }));
    const generated = await generateReadingPassage({
      words: promptWords,
      // Hậu kiểm phạm vi theo kho của các bài đã chọn, kể cả từ không nằm trong mẫu prompt.
      scopeWords: pool,
      lessonName: !wanted.size
        ? 'Tất cả bài học của tôi'
        : selectedLessons.length === 1
          ? selectedLessons[0].name || 'Bài học đã chọn'
          : 'Các bài học đã chọn',
      model: parseReadingModel(req.body?.model) || undefined,
      longForm: true,
    });
    const passage = await saveReadingPassage({
      userId,
      sourceRefs,
      title: generated.title,
      titleMeaning: generated.titleMeaning,
      sourceWords: promptWords,
      sentences: generated.sentences,
      questions: generated.questions,
    });
    if (folderId) {
      try {
        await attachReadingPassageToFolder(userId, folderId, passage.id, { skipViewCheck: true });
      } catch {
        // Chưa chạy SQL join folder cho đoạn văn: đoạn vẫn được lưu trong DB (xem qua
        // tìm kiếm/tab Luyện đọc/link trực tiếp) — không để lỗi gắn folder làm hỏng
        // lượt sinh đoạn đã thành công.
      }
    }
    res.json({
      passage,
      model: generated.model,
      poolSize: pool.length,
      usedWordCount: promptWords.length,
    });
  })
);

// ============================================================
// Bài hội thoại — dịch nhanh từng câu (nhập hàng loạt)
// ============================================================

apiRouter.post(
  '/dialogue/translate',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const meanings = await translateLines(req.body?.texts);
    res.json({ meanings });
  })
);

// ============================================================
// Phân tích từ vựng bằng AI khi thêm từ vào bài (pinyin + bộ thủ hệ thống)
// ============================================================

apiRouter.post(
  '/vocab/analyze',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const words = normalizeVocabAnalyzeWords(req.body?.words);
    if (!allowVocabAnalysis(req.authUser!.id)) {
      throw new ApiError(429, 'Bạn phân tích từ vựng quá nhanh, thử lại sau ít phút.');
    }
    // Thư viện bộ thủ hệ thống là ràng buộc cứng cho đầu ra AI; không đọc được
    // (chưa chạy SQL radicals) thì degrade xuống chỉ phân tích pinyin thay vì chặn.
    let library: Awaited<ReturnType<typeof fetchRadicals>> = [];
    try {
      library = await fetchRadicals();
    } catch {
      library = [];
    }
    const { results, model } = await analyzeVocabWords({
      words,
      library,
      model: parseReadingModel(req.body?.model) || undefined,
    });
    res.json({ results, model });
  })
);

// ============================================================
// Chat AI toàn cục (đợt 1: hội thoại chỉ trong phiên, không lưu DB)
// ============================================================

apiRouter.post(
  '/chat',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const messages = normalizeChatMessages(req.body?.messages);
    if (!allowChatMessage(req.authUser!.id)) {
      throw new ApiError(429, 'Bạn gửi tin quá nhanh, thử lại sau ít phút.');
    }
    const { reply, model } = await chatReply({ messages });
    res.json({ reply, model });
  })
);

// ============================================================
// Folder lưu trữ bài học
// ============================================================

apiRouter.get(
  '/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ folders: await fetchLessonFolders(req.authUser!.id) });
  })
);

apiRouter.post(
  '/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.body?.id).trim();
    const name = str(req.body?.name).trim();
    if (!name) throw new ApiError(400, 'Tên folder không được để trống.');
    const folder = await saveLessonFolder(req.authUser!.id, {
      id: id || undefined,
      name,
    });
    res.json({ folder });
  })
);

apiRouter.delete(
  '/folders/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Folder thiếu id.');
    const deleted = await deleteLessonFolder(req.authUser!.id, id);
    if (!deleted) throw new ApiError(404, 'Không tìm thấy folder.');
    res.status(204).end();
  })
);

apiRouter.post(
  '/folders/:id/items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const folderId = str(req.params.id).trim();
    if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
    const raw: unknown[] | null = Array.isArray(req.body?.items)
      ? (req.body.items as unknown[])
      : null;
    if (!raw) throw new ApiError(400, 'Danh sách bài học không hợp lệ.');
    if (raw.length > 500) throw new ApiError(400, 'Mỗi lần chỉ thêm tối đa 500 bài.');
    const items = raw.map((item) => parseLessonRef(item));
    await addLessonFolderItems(req.authUser!.id, folderId, items);
    res.json({ folders: await fetchLessonFolders(req.authUser!.id) });
  })
);

apiRouter.delete(
  '/folders/:id/items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const folderId = str(req.params.id).trim();
    if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
    const item = parseLessonRef(req.body);
    await removeLessonFolderItem(req.authUser!.id, folderId, item);
    res.json({ folders: await fetchLessonFolders(req.authUser!.id) });
  })
);

// Đoạn văn luyện đọc trong folder (gắn/bỏ đoạn đã có; tạo mới qua /quiz/reading-passage + folderId).
apiRouter.post(
  '/folders/:id/passage-items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const folderId = str(req.params.id).trim();
    if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
    const passageId = str(req.body?.passageId).trim();
    if (!passageId) throw new ApiError(400, 'Thiếu id đoạn văn.');
    await attachReadingPassageToFolder(req.authUser!.id, folderId, passageId);
    res.json({ folders: await fetchLessonFolders(req.authUser!.id) });
  })
);

apiRouter.delete(
  '/folders/:id/passage-items',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const folderId = str(req.params.id).trim();
    if (!folderId) throw new ApiError(400, 'Folder thiếu id.');
    const passageId = str(req.body?.passageId).trim();
    if (!passageId) throw new ApiError(400, 'Thiếu id đoạn văn.');
    await removeReadingPassageFromFolder(req.authUser!.id, folderId, passageId);
    res.json({ folders: await fetchLessonFolders(req.authUser!.id) });
  })
);

// ============================================================
// Thư viện bộ thủ
// ============================================================

apiRouter.get(
  '/radicals',
  asyncHandler(async (_req, res) => {
    res.json({ radicals: await fetchRadicals() });
  })
);

apiRouter.post(
  '/radicals',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const row = normalizeRadicalRow(req.body, true);
    const id = str(req.body?.id).trim();
    const saved = await saveRadical(req.authUser!.id, {
      id: id || undefined,
      ...row,
    });
    res.json({ radical: saved });
  })
);

apiRouter.post(
  '/radicals/import',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const raw: unknown[] | null = Array.isArray(req.body?.rows)
      ? (req.body.rows as unknown[])
      : null;
    if (!raw) throw new ApiError(400, 'Danh sách bộ thủ không hợp lệ.');
    if (raw.length > 1000) throw new ApiError(400, 'Mỗi lần chỉ nhập tối đa 1000 bộ thủ.');

    const rows = raw
      .map((item: unknown) => normalizeRadicalRow(item, false))
      .filter((row) => row.radical !== '');
    if (rows.length === 0) throw new ApiError(400, 'Không có bộ thủ hợp lệ để nhập.');

    const count = await importRadicals(req.authUser!.id, rows);
    res.json({ count });
  })
);

apiRouter.delete(
  '/radicals/:id',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Bộ thủ thiếu id.');
    const deleted = await deleteRadical(req.authUser!.id, id);
    if (!deleted) throw new ApiError(404, 'Không tìm thấy bộ thủ.');
    res.status(204).end();
  })
);

apiRouter.post(
  '/radicals/delete',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const raw: unknown[] | null = Array.isArray(req.body?.ids)
      ? (req.body.ids as unknown[])
      : null;
    if (!raw) throw new ApiError(400, 'Danh sách bộ thủ cần xóa không hợp lệ.');
    if (raw.length > 1000) throw new ApiError(400, 'Mỗi lần chỉ xóa tối đa 1000 bộ thủ.');

    const ids = raw.map((item) => str(item).trim()).filter(Boolean);
    if (ids.length === 0) throw new ApiError(400, 'Chưa chọn bộ thủ nào để xóa.');

    const count = await deleteRadicals(req.authUser!.id, ids);
    res.json({ count });
  })
);

// ============================================================
// Admin users (login_users CRUD)
// ============================================================

apiRouter.get(
  '/admin/users',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ users: await fetchManagedUsers(req.authUser!.id) });
  })
);

apiRouter.post(
  '/admin/users',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.body?.id).trim();
    const input = normalizeManagedUser(req.body, !id);
    const user = await saveManagedUser(req.authUser!.id, {
      id: id || undefined,
      ...input,
    });
    res.json({ user });
  })
);

apiRouter.delete(
  '/admin/users/:id',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = str(req.params.id).trim();
    if (!id) throw new ApiError(400, 'Tài khoản thiếu id.');
    const deleted = await deleteManagedUser(req.authUser!.id, id);
    if (!deleted) throw new ApiError(404, 'Không tìm thấy tài khoản.');
    res.status(204).end();
  })
);

// ============================================================
// Admin reports (metadata only)
// ============================================================

apiRouter.get(
  '/admin/overview',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await fetchAdminOverview(req.authUser!.id));
  })
);

apiRouter.get(
  '/admin/stats',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const from = str(req.query.from);
    const to = str(req.query.to);
    const period = parsePeriod(req.query.period);
    res.json(await fetchAdminLessonStats(req.authUser!.id, from, to, period));
  })
);

apiRouter.get(
  '/admin/report',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const from = str(req.query.from);
    const to = str(req.query.to);
    const limit = boundedInt(req.query.limit, 50, 1, 5000);
    const offset = boundedInt(req.query.offset, 0, 0, 1_000_000);
    res.json(await fetchAdminLessonReport(req.authUser!.id, from, to, limit, offset));
  })
);
