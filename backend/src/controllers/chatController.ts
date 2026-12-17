import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendChat } from '../services/chatService.js';

export const chatRouter = Router();

chatRouter.post(
  '/chat',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await sendChat(req.authUser!.id, req.body));
  })
);
