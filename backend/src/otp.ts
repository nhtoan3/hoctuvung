import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { authSecret } from './auth.js';
import {
  OTP_MAX_SENDS_PER_WINDOW,
  OTP_SEND_WINDOW_SECONDS,
  OTP_TTL_SECONDS,
} from './config.js';
import { ApiError } from './errors.js';
import { issueOtpCode, verifyOtpCode } from './supabase.js';
import { AuthUser } from './types.js';

const CODE_LENGTH = 6;

interface ChallengePayload {
  typ: 'otp';
  sub: string;
  email: string;
  jti: string;
  exp: number;
}

export interface OtpChallenge {
  /** Token ký HMAC chứa user + mã phiên (không chứa mã 6 số). */
  challengeId: string;
  /** Mã 6 số chỉ trả về cho backend để gửi mail, không lưu DB. */
  code: string;
  email: string;
}

function sign(encoded: string): string {
  return createHmac('sha256', authSecret()).update(`otp-challenge:${encoded}`).digest('base64url');
}

/** Băm mã 6 số kèm mã phiên để DB không bao giờ chứa mã gốc. */
function hashCode(jti: string, code: string): string {
  return createHmac('sha256', authSecret()).update(`otp-code:${jti}:${code}`).digest('hex');
}

function encodeChallenge(payload: ChallengePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

function decodeChallenge(token: string): ChallengePayload | null {
  const parts = (token || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  let expected: string;
  try {
    expected = sign(encoded);
  } catch {
    return null;
  }

  const given = Buffer.from(signature, 'utf8');
  const want = Buffer.from(expected, 'utf8');
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ChallengePayload;
    if (!payload || payload.typ !== 'otp') return null;
    if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Ẩn bớt email khi hiển thị: nguyen@gmail.com -> n****n@gmail.com. */
export function maskEmail(email: string): string {
  const value = (email || '').trim();
  const at = value.lastIndexOf('@');
  if (at <= 0) return value;
  const local = value.slice(0, at);
  const domain = value.slice(at);
  if (local.length <= 2) return `${local[0] || '*'}***${domain}`;
  return `${local[0]}${'*'.repeat(Math.min(6, local.length - 2))}${local[local.length - 1]}${domain}`;
}

/**
 * Email có thể nhận mã thật. Bỏ qua địa chỉ nội bộ/giả lập (vd. admin mặc
 * định admin@tuvung.local) để không chặn đăng nhập khi bật 2FA.
 */
const UNDELIVERABLE_DOMAIN =
  /@(?:[^@\s]*\.local|localhost|[^@\s]*\.localhost|[^@\s]*\.internal|[^@\s]*\.invalid|[^@\s]*\.test)$/i;

export function canReceiveOtp(email: string): boolean {
  const value = (email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value)) return false;
  return !UNDELIVERABLE_DOMAIN.test(value);
}

/**
 * Giới hạn số lần gửi mã theo email (bộ nhớ tiến trình). Đủ để chặn spam
 * trong một instance; khởi động lại server sẽ reset bộ đếm.
 */
const sendLog = new Map<string, number[]>();

function assertSendRate(email: string): void {
  const now = Date.now();
  const windowMs = OTP_SEND_WINDOW_SECONDS * 1000;
  const recent = (sendLog.get(email) || []).filter((time) => now - time < windowMs);

  if (recent.length >= OTP_MAX_SENDS_PER_WINDOW) {
    throw new ApiError(429, 'Bạn đã yêu cầu mã quá nhiều lần. Thử lại sau ít phút.');
  }

  recent.push(now);
  sendLog.set(email, recent);

  if (sendLog.size > 500) {
    for (const [key, times] of sendLog) {
      if (times.every((time) => now - time >= windowMs)) sendLog.delete(key);
    }
  }
}

async function issueChallenge(userId: string, email: string): Promise<OtpChallenge> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    throw new ApiError(400, 'Tài khoản chưa có email để nhận mã xác thực.');
  }

  assertSendRate(normalized);

  const jti = randomUUID();
  const code = String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');

  await issueOtpCode({
    id: jti,
    userId,
    codeHash: hashCode(jti, code),
    ttlSeconds: OTP_TTL_SECONDS,
  });

  const payload: ChallengePayload = {
    typ: 'otp',
    sub: userId,
    email: normalized,
    jti,
    exp: Math.floor(Date.now() / 1000) + OTP_TTL_SECONDS + 60,
  };

  return { challengeId: encodeChallenge(payload), code, email: normalized };
}

/** Phát mã mới cho một lần đăng nhập. */
export function issueOtp(user: AuthUser): Promise<OtpChallenge> {
  return issueChallenge(user.id, user.email || '');
}

/** Gửi lại mã cho phiên xác thực còn hiệu lực. */
export function resendOtp(challengeId: string): Promise<OtpChallenge> {
  const challenge = decodeChallenge(challengeId);
  if (!challenge) {
    throw new ApiError(400, 'Phiên xác thực đã hết hạn. Hãy đăng nhập lại.');
  }
  return issueChallenge(challenge.sub, challenge.email);
}

/** Kiểm tra mã 6 số và trả về tài khoản khi thành công. */
export async function verifyOtp(challengeId: string, code: string): Promise<AuthUser> {
  const challenge = decodeChallenge(challengeId);
  if (!challenge) {
    throw new ApiError(400, 'Phiên xác thực đã hết hạn. Hãy đăng nhập lại.');
  }

  const result = await verifyOtpCode(challenge.jti, hashCode(challenge.jti, code));

  switch (result.status) {
    case 'ok':
      if (!result.user) throw new ApiError(403, 'Tài khoản này đang bị khoá.');
      return result.user;
    case 'wrong':
      throw new ApiError(400, 'Mã xác thực không đúng.');
    case 'expired':
      throw new ApiError(400, 'Mã đã hết hạn. Bấm gửi lại mã.');
    case 'used':
      throw new ApiError(400, 'Mã này đã được dùng. Bấm gửi lại mã.');
    case 'locked':
      throw new ApiError(429, 'Nhập sai quá nhiều lần. Bấm gửi lại mã mới.');
    default:
      throw new ApiError(400, 'Mã xác thực không còn hiệu lực. Hãy đăng nhập lại.');
  }
}
