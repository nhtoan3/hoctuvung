import { Router } from 'express';
import { AuthedRequest, optionalAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { normalizeSearchQuery, searchAll } from '../services/search.js';
import { boundedInt } from '../utils/validation.js';

export const searchRouter = Router();

searchRouter.get(
  '/search',
  optionalAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const query = normalizeSearchQuery(req.query.q);
    const limit = boundedInt(req.query.limit, 10, 1, 50);
    res.json(await searchAll(req.authUser?.id, query, limit));
  })
);
