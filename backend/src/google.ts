import { OAuth2Client } from 'google-auth-library';
import { GOOGLE_CLIENT_ID, GOOGLE_CONFIGURED } from './config.js';
import { ApiError } from './errors.js';

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

let oauthClient: OAuth2Client | null = null;

function client(): OAuth2Client {
  if (!GOOGLE_CONFIGURED) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID.');
  }
  if (!oauthClient) oauthClient = new OAuth2Client(GOOGLE_CLIENT_ID);
  return oauthClient;
}

/**
 * Xác minh ID token do Google Identity Services trả về (chữ ký, issuer,
 * audience và hạn dùng). Chỉ tin dữ liệu lấy từ payload sau bước này.
 */
export async function verifyGoogleCredential(credential: string): Promise<GoogleProfile> {
  const idToken = credential.trim();
  if (!idToken) throw new ApiError(400, 'Thiếu mã đăng nhập Google.');

  let payload;
  try {
    const ticket = await client().verifyIdToken({
      idToken,
      audience: GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, 'Không xác minh được tài khoản Google. Hãy đăng nhập lại.');
  }

  if (!payload?.sub || !payload.email) {
    throw new ApiError(401, 'Tài khoản Google không trả về email.');
  }
  if (payload.email_verified === false) {
    throw new ApiError(403, 'Email Google chưa được xác minh.');
  }

  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name || '',
    picture: payload.picture || '',
  };
}
