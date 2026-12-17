import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { AUTH_SECRET, AUTH_TOKEN_TTL_SECONDS } from '../config.js';
import { ApiError } from '../errors.js';
import { AuthUser, UserRole } from '../types.js';

interface TokenPayload {
  sub: string;
  username: string;
  email: string;
  role: UserRole;
  exp: number;
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

function secret(): string {
  if (!AUTH_SECRET) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình AUTH_SECRET.');
  }
  return AUTH_SECRET;
}

/** Bí mật dùng chung cho token đăng nhập và mã xác thực 2 lớp. */
export function authSecret(): string {
  return secret();
}

function sign(encodedPayload: string): string {
  return createHmac('sha256', secret()).update(encodedPayload).digest('base64url');
}

/** Token tự ký HMAC-SHA256: <payload base64url>.<chữ ký base64url>. */
export function signToken(user: AuthUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + AUTH_TOKEN_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

export function verifyToken(token: string): AuthUser | null {
  const parts = token.split('.');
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
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: payload.sub,
      username: String(payload.username || ''),
      email: String(payload.email || ''),
      role: payload.role === 'admin' ? 'admin' : 'user',
    };
  } catch {
    return null;
  }
}

function bearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : '';
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (!token) return next(new ApiError(401, 'Bạn cần đăng nhập.'));
  const user = verifyToken(token);
  if (!user) return next(new ApiError(401, 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.'));
  req.authUser = user;
  next();
}

/** Dùng cho endpoint công khai nhưng vẫn muốn biết người gọi (để loại bài của chính họ). */
export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (token) {
    const user = verifyToken(token);
    if (user) req.authUser = user;
  }
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, (err?: unknown) => {
    if (err) return next(err);
    if (req.authUser?.role !== 'admin') {
      return next(new ApiError(403, 'Tài khoản này không có quyền admin.'));
    }
    next();
  });
}
