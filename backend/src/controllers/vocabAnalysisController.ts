import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  analyzeVocabAnalysisSet,
  createOrRenameVocabAnalysisFolder,
  createOrUpdateVocabAnalysisSet,
  fetchVocabAnalysisSetDetail,
  getVocabAnalysisLibrary,
  removeVocabAnalysisFolder,
  removeVocabAnalysisSet,
} from '../services/vocabAnalysisLibraryService.js';

export const vocabAnalysisRouter = Router();

vocabAnalysisRouter.get(
  '/vocab-analysis/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await getVocabAnalysisLibrary(req.authUser!.id));
  })
);

vocabAnalysisRouter.post(
  '/vocab-analysis/folders',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ folder: await createOrRenameVocabAnalysisFolder(req.authUser!.id, req.body) });
  })
);

vocabAnalysisRouter.delete(
  '/vocab-analysis/folders/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await removeVocabAnalysisFolder(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

vocabAnalysisRouter.post(
  '/vocab-analysis/sets',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ set: await createOrUpdateVocabAnalysisSet(req.authUser!.id, req.body) });
  })
);

vocabAnalysisRouter.get(
  '/vocab-analysis/sets/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ set: await fetchVocabAnalysisSetDetail(req.authUser!.id, req.params.id) });
  })
);

vocabAnalysisRouter.delete(
  '/vocab-analysis/sets/:id',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await removeVocabAnalysisSet(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

vocabAnalysisRouter.post(
  '/vocab-analysis/sets/:id/analyze',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({
      set: await analyzeVocabAnalysisSet(req.authUser!.id, req.params.id, req.body),
    });
  })
);
