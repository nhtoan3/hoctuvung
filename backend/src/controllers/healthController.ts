import { Router } from 'express';
import { GEMINI_API_KEY, SUPABASE_CONFIGURED, TWO_FACTOR_ENABLED } from '../config.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    configured: SUPABASE_CONFIGURED,
    twoFactor: TWO_FACTOR_ENABLED,
    ai: Boolean(GEMINI_API_KEY),
    tts: false,
    time: new Date().toISOString(),
  });
});
