import { Router } from 'express';
import { AuthedRequest, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { listShareUsers } from '../repositories/userRepository.js';

export const userRouter = Router();

userRouter.get(
  '/users',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const users = await listShareUsers(req.authUser!.id);
    res.json({ users });
  })
);
