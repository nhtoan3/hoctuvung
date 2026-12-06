import { Router, Request, Response, NextFunction } from 'express';
import { ApiError } from './errors.js';
import { AuthedRequest, optionalAuth, requireAdmin, requireAuth, signToken } from './auth.js';
import { SUPABASE_CONFIGURED } from './config.js';
import { Lesson, LessonRef, VocabItem } from './types.js';
import {
  addLessonFolderItems,
  deleteLesson,
  deleteLessonFolder,
  deleteManagedUser,
  deleteRadical,
  deleteRadicals,
  fetchAdminLessonReport,
  fetchAdminLessonStats,
  fetchAdminOverview,
  fetchLessonFolders,
  fetchManagedUsers,
  fetchOwnLessons,
  fetchPublicLessons,
  fetchRadicals,
  fetchSharedLessons,
  importRadicals,
  listShareUsers,
  loginUser,
  registerUser,
  removeLessonFolderItem,
  saveLessonFolder,
  saveManagedUser,
  saveRadical,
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
