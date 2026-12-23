import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  analyzeLessonVocabAnalysis,
  getLessonVocabAnalysis,
} from '../services/lessonVocabAnalysisService.js';

export const vocabAnalysisRouter = Router();

/** Snapshot phân tích từ vựng đã lưu theo bài (không gọi AI). */
vocabAnalysisRouter.get(
  '/lessons/:id/vocab-analysis',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({
      analysis: await getLessonVocabAnalysis(
        req.authUser!.id,
        req.params.id,
        req.query.ownerId
      ),
    });
  })
);

/** Phân tích một lô tối đa 20 từ của bài từ vựng bằng AI và lưu snapshot. */
vocabAnalysisRouter.post(
  '/lessons/:id/vocab-analysis/analyze',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({
      analysis: await analyzeLessonVocabAnalysis(
        req.authUser!.id,
        req.params.id,
        req.body
      ),
    });
  })
);
