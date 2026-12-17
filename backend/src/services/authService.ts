import { TWO_FACTOR_ENABLED } from '../config.js';
import { ApiError } from '../errors.js';
import { sendOtpEmail } from '../integrations/mailer.js';
import { signToken } from '../middleware/auth.js';
import {
  beginRegistration,
  canReceiveOtp,
  issueOtp,
  maskEmail,
  resendOtp,
  resendRegistration,
  verifyOtp,
  verifyRegistration,
} from './otp.js';
import { loginUser, registerUser } from '../repositories/authRepository.js';
import { AuthUser } from '../types.js';
import { asBody, str } from '../utils/validation.js';

export type AuthResponse =
  | { user: AuthUser; token: string }
  | {
      requires2fa: true;
      purpose?: 'login' | 'register';
      challengeId: string;
      email: string;
    };

/**
 * Trả phiên đăng nhập, hoặc bước 2FA nếu đã cấu hình gửi mail và tài khoản có email.
 * Mã 6 số gửi qua Brevo/Gmail; client chỉ nhận challengeId + email đã ẩn.
 */
async function respondWithSession(user: AuthUser): Promise<AuthResponse> {
  if (TWO_FACTOR_ENABLED && canReceiveOtp(user.email)) {
    const challenge = await issueOtp(user);
    await sendOtpEmail(challenge.email, challenge.code);
    return {
      requires2fa: true,
      purpose: 'login',
      challengeId: challenge.challengeId,
      email: maskEmail(challenge.email),
    };
  }

  return { user, token: signToken(user) };
}

export async function loginWithPassword(rawBody: unknown): Promise<AuthResponse> {
  const body = asBody(rawBody);
  const username = str(body.username).trim();
  const password = str(body.password);
  if (!username || !password) {
    throw new ApiError(400, 'Nhập tên đăng nhập và mật khẩu.');
  }
  const user = await loginUser(username, password);
  return respondWithSession(user);
}

export async function registerAccount(rawBody: unknown): Promise<AuthResponse> {
  const body = asBody(rawBody);
  const username = str(body.username).trim();
  const password = str(body.password);
  const email = str(body.email).trim();
  if (username.length < 3) throw new ApiError(400, 'Tên đăng nhập phải có ít nhất 3 ký tự.');
  if (password.length < 6) throw new ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.');

  // Chưa cấu hình gửi mail: giữ luồng cũ (tạo tài khoản ngay) để app không chết.
  if (!TWO_FACTOR_ENABLED) {
    const user = await registerUser(username, password, email);
    return { user, token: signToken(user) };
  }

  // Đã cấu hình mail: bắt buộc xác thực email mới tạo tài khoản.
  if (!canReceiveOtp(email)) {
    throw new ApiError(400, 'Nhập email hợp lệ để nhận mã xác nhận.');
  }
  const challenge = await beginRegistration({ username, email, password });
  await sendOtpEmail(challenge.email, challenge.code);
  return {
    requires2fa: true,
    purpose: 'register',
    challengeId: challenge.challengeId,
    email: maskEmail(challenge.email),
  };
}

/** Xác nhận email đăng ký: đúng mã thì tạo tài khoản và trả token luôn. */
export async function verifyRegistrationCode(rawBody: unknown): Promise<AuthResponse> {
  const body = asBody(rawBody);
  const challengeId = str(body.challengeId).trim();
  const code = str(body.code).replace(/\D/g, '');
  if (!challengeId) throw new ApiError(400, 'Thiếu phiên đăng ký. Hãy đăng ký lại.');
  if (code.length !== 6) throw new ApiError(400, 'Mã xác nhận gồm 6 chữ số.');
  const user = await verifyRegistration(challengeId, code);
  return { user, token: signToken(user) };
}

/** Gửi lại mã xác nhận khi đăng ký. */
export async function resendRegistrationCode(rawBody: unknown): Promise<AuthResponse> {
  const body = asBody(rawBody);
  const challengeId = str(body.challengeId).trim();
  if (!challengeId) throw new ApiError(400, 'Thiếu phiên đăng ký. Hãy đăng ký lại.');
  const challenge = await resendRegistration(challengeId);
  await sendOtpEmail(challenge.email, challenge.code);
  return {
    requires2fa: true,
    purpose: 'register',
    challengeId: challenge.challengeId,
    email: maskEmail(challenge.email),
  };
}

/** Bước 2: kiểm tra mã 6 số gửi qua email khi đăng nhập. */
export async function verifyLoginOtp(rawBody: unknown): Promise<AuthResponse> {
  const body = asBody(rawBody);
  const challengeId = str(body.challengeId).trim();
  const code = str(body.code).replace(/\D/g, '');
  if (!challengeId) throw new ApiError(400, 'Thiếu phiên xác thực. Hãy đăng nhập lại.');
  if (code.length !== 6) throw new ApiError(400, 'Mã xác thực gồm 6 chữ số.');
  const user = await verifyOtp(challengeId, code);
  return { user, token: signToken(user) };
}

/** Gửi lại mã cho phiên xác thực còn hiệu lực. */
export async function resendLoginOtp(rawBody: unknown): Promise<AuthResponse> {
  const body = asBody(rawBody);
  const challengeId = str(body.challengeId).trim();
  if (!challengeId) throw new ApiError(400, 'Thiếu phiên xác thực. Hãy đăng nhập lại.');
  const challenge = await resendOtp(challengeId);
  await sendOtpEmail(challenge.email, challenge.code);
  return {
    requires2fa: true,
    challengeId: challenge.challengeId,
    email: maskEmail(challenge.email),
  };
}
