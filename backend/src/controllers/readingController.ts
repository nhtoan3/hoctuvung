import { Router } from 'express';
import { AuthedRequest, optionalAuth, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  deletePassage,
  generateFromLesson,
  generateFromSources,
  getPassageForViewer,
  gradePassage,
  listLessonPassages,
  listModels,
  listMyPassages,
  listPassageAttempts,
  listPublicPassages,
  sharePassage,
} from '../services/readingPassageService.js';

export const readingRouter = Router();

readingRouter.post(
  '/lessons/:id/reading-passages',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await generateFromLesson(req.authUser!.id, req.params.id, req.body));
  })
);

readingRouter.post(
  '/reading-passages/generate',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await generateFromSources(req.authUser!.id, req.body));
  })
);

readingRouter.get(
  '/reading-passages/models',
  requireAuth,
  asyncHandler(async (_req: AuthedRequest, res) => {
    res.json(listModels());
  })
);

readingRouter.get(
  '/reading-passages/mine',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ passages: await listMyPassages(req.authUser!.id) });
  })
);

readingRouter.get(
  '/reading-passages/public',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ passages: await listPublicPassages(req.authUser?.id) });
  })
);

readingRouter.get(
  '/reading-passages/:id',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ passage: await getPassageForViewer(req.params.id, req.authUser?.id) });
  })
);

readingRouter.put(
  '/reading-passages/:id/share',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await sharePassage(req.authUser!.id, req.params.id, req.body));
  })
);

readingRouter.get(
  '/lessons/:id/reading-passages',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const passages = await listLessonPassages(
      req.authUser!.id,
      req.params.id,
      req.query.ownerId
    );
    res.json({ passages });
  })
);

readingRouter.delete(
  '/reading-passages/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await deletePassage(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

// Câu hỏi hiểu đoạn văn: AI chấm câu trả lời tự luận và lưu lượt làm của user.
readingRouter.post(
  '/reading-passages/:id/grade',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await gradePassage(req.authUser!.id, req.params.id, req.body));
  })
);

readingRouter.get(
  '/reading-passages/:id/attempts',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ attempts: await listPassageAttempts(req.authUser!.id, req.params.id) });
  })
);
