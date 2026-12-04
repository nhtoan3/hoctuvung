import { Router, Request, Response, NextFunction } from 'express';
import { ApiError } from './errors.js';
import { AuthedRequest, optionalAuth, requireAdmin, requireAuth, signToken } from './auth.js';
import { SUPABASE_CONFIGURED } from './config.js';
import { Lesson, VocabItem } from './types.js';
import {
  deleteLesson,
  fetchAdminLessonReport,
  fetchAdminLessonStats,
  fetchAdminOverview,
  fetchOwnLessons,
  fetchPublicLessons,
  fetchSharedLessons,
  listShareUsers,
  loginUser,
  registerUser,
  syncAllLessons,
  updateLessonSharing,
  upsertLesson,
} from './supabase.js';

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

function parseLesson(body: unknown, userId: string): Lesson {
  const source = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const id = str(source.id).trim();
  const name = str(source.name).trim();
  if (!id) throw new ApiError(400, 'Bài học thiếu id.');
  if (!name) throw new ApiError(400, 'Tên bài học không được để trống.');
  return {
    id,
    name,
    createdAt: Number(source.createdAt) || Date.now(),
    items: normalizeItemsInput(source.items),
    isPublic: Boolean(source.isPublic),
    ownerId: userId,
  };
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

export const apiRouter = Router();

// ============================================================
// Health
// ============================================================

apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    configured: SUPABASE_CONFIGURED,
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

apiRouter.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    const username = str(req.body?.username).trim();
    const password = str(req.body?.password);
    if (!username || !password) {
      throw new ApiError(400, 'Nhập tên đăng nhập và mật khẩu.');
    }
    const user = await loginUser(username, password);
    res.json({ user, token: signToken(user) });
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
    const user = await registerUser(username, password, email);
    res.json({ user, token: signToken(user) });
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
    const limit = boundedInt(req.query.limit, 50, 1, 200);
    const offset = boundedInt(req.query.offset, 0, 0, 1_000_000);
    res.json(await fetchAdminLessonReport(req.authUser!.id, from, to, limit, offset));
  })
);
