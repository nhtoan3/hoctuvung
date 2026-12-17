import { Router } from 'express';
import { AuthedRequest, optionalAuth, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  listOwnLessons,
  listPublicLessons,
  listSharedLessons,
  removeLesson,
  saveLesson,
  shareLesson,
  syncLessons,
} from '../services/lessonService.js';

export const lessonRouter = Router();

lessonRouter.get(
  '/lessons/mine',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await listOwnLessons(req.authUser!.id);
    res.json({ lessons });
  })
);

lessonRouter.get(
  '/lessons/public',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await listPublicLessons(req.authUser?.id);
    res.json({ lessons });
  })
);

lessonRouter.get(
  '/lessons/shared',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await listSharedLessons(req.authUser!.id);
    res.json({ lessons });
  })
);

lessonRouter.put(
  '/lessons/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lesson = await saveLesson(req.authUser!.id, req.params.id, req.body);
    res.json({ lesson });
  })
);

// Chia sẻ: công khai (mọi người) hoặc danh sách tài khoản cụ thể.
lessonRouter.put(
  '/lessons/:id/share',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await shareLesson(req.authUser!.id, req.params.id, req.body));
  })
);

lessonRouter.delete(
  '/lessons/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await removeLesson(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

lessonRouter.post(
  '/lessons/sync',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const lessons = await syncLessons(req.authUser!.id, req.body);
    res.json({ lessons });
  })
);
