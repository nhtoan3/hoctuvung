import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  listDialogueAttempts,
  submitDialogueAttempt,
  translateDialogue,
} from '../services/dialogueService.js';

export const dialogueRouter = Router();

dialogueRouter.post(
  '/lessons/:id/attempts',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await submitDialogueAttempt(req.authUser!.id, req.params.id, req.body));
  })
);

dialogueRouter.get(
  '/lessons/:id/attempts',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const attempts = await listDialogueAttempts(
      req.authUser!.id,
      req.params.id,
      req.query.ownerId,
      req.query.kind
    );
    res.json({ attempts });
  })
);

dialogueRouter.post(
  '/dialogue/translate',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const meanings = await translateDialogue(req.body?.texts);
    res.json({ meanings });
  })
);
