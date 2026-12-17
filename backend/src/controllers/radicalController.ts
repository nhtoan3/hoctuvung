import { Router } from 'express';
import { AuthedRequest, requireAdmin } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  deleteRadicalByAdmin,
  deleteRadicalsFromBody,
  importRadicalsFromBody,
  listRadicals,
  saveRadicalFromBody,
} from '../services/radicalService.js';

export const radicalRouter = Router();

radicalRouter.get(
  '/radicals',
  asyncHandler(async (_req, res) => {
    res.json({ radicals: await listRadicals() });
  })
);

radicalRouter.post(
  '/radicals',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ radical: await saveRadicalFromBody(req.authUser!.id, req.body) });
  })
);

radicalRouter.post(
  '/radicals/import',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ count: await importRadicalsFromBody(req.authUser!.id, req.body) });
  })
);

radicalRouter.delete(
  '/radicals/:id',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    await deleteRadicalByAdmin(req.authUser!.id, req.params.id);
    res.status(204).end();
  })
);

radicalRouter.post(
  '/radicals/delete',
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ count: await deleteRadicalsFromBody(req.authUser!.id, req.body) });
  })
);
