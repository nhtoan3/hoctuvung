import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  createOrRenameQuizFolder,
  createOrUpdateQuizSet,
  getQuizLibrary,
  removeQuizFolder,
  removeQuizSet,
} from '../services/quizLibraryService.js';
import {
  createQuizSession,
  generateQuizReadingPassage,
  getQuizSession,
  listQuizSessions,
  submitQuiz,
} from '../services/quizService.js';

export const quizRouter = Router();

quizRouter.get(
  '/quiz/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await getQuizLibrary(req.authUser!.id));
  })
);

quizRouter.post(
  '/quiz/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ folder: await createOrRenameQuizFolder(req.authUser!.id, req.body) });
  })
);

quizRouter.delete(
  '/quiz/folders/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await removeQuizFolder(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

quizRouter.post(
  '/quiz/sets',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ set: await createOrUpdateQuizSet(req.authUser!.id, req.body) });
  })
);

quizRouter.delete(
  '/quiz/sets/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await removeQuizSet(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

quizRouter.post(
  '/quiz/sessions',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await createQuizSession(req.authUser!.id, req.body));
  })
);

quizRouter.post(
  '/quiz/sessions/:id/submit',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await submitQuiz(req.authUser!.id, req.params.id, req.body));
  })
);

quizRouter.get(
  '/quiz/sessions',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ attempts: await listQuizSessions(req.authUser!.id) });
  })
);

quizRouter.get(
  '/quiz/sessions/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await getQuizSession(req.authUser!.id, req.params.id));
  })
);

// Đoạn văn dài từ toàn bộ kho từ của user (200–300 chữ Hán, lưu vào reading_passages như luyện đọc cũ).
quizRouter.post(
  '/quiz/reading-passage',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await generateQuizReadingPassage(req.authUser!.id, req.body));
  })
);
