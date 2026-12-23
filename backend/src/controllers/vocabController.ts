import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { analyzeVocabulary } from '../services/vocabAnalyzeService.js';
import { analyzeLessonVocabulary } from '../services/vocabWordAnalysisService.js';

export const vocabRouter = Router();

vocabRouter.post(
  '/vocab/analyze',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await analyzeVocabulary(req.authUser!.id, req.body));
  })
);

vocabRouter.post(
  '/lessons/:id/vocab-analysis',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(
      await analyzeLessonVocabulary(req.authUser!.id, req.params.id, req.body)
    );
  })
);
