import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  loginWithPassword,
  registerAccount,
  resendLoginOtp,
  resendRegistrationCode,
  verifyLoginOtp,
  verifyRegistrationCode,
} from '../services/authService.js';

export const authRouter = Router();

authRouter.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    res.json(await loginWithPassword(req.body));
  })
);

authRouter.post(
  '/auth/register',
  asyncHandler(async (req, res) => {
    res.json(await registerAccount(req.body));
  })
);

authRouter.post(
  '/auth/register/verify',
  asyncHandler(async (req, res) => {
    res.json(await verifyRegistrationCode(req.body));
  })
);

authRouter.post(
  '/auth/register/resend',
  asyncHandler(async (req, res) => {
    res.json(await resendRegistrationCode(req.body));
  })
);

authRouter.post(
  '/auth/2fa/verify',
  asyncHandler(async (req, res) => {
    res.json(await verifyLoginOtp(req.body));
  })
);

authRouter.post(
  '/auth/2fa/resend',
  asyncHandler(async (req, res) => {
    res.json(await resendLoginOtp(req.body));
  })
);
