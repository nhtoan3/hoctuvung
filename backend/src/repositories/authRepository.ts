import { ApiError } from '../errors.js';
import { AuthUser } from '../types.js';
import { one, query, toApiError } from './client.js';

// Auth — public.login_users qua RPC login_user / register_user
interface LoginUserRow {
  id: string;
  username: string | null;
  email: string | null;
  role: string | null;
}

function rowToAuthUser(row: LoginUserRow): AuthUser {
  return {
    id: String(row.id),
    username: String(row.username || ''),
    email: String(row.email || ''),
    role: row.role === 'admin' ? 'admin' : 'user',
  };
}

export async function loginUser(username: string, password: string): Promise<AuthUser> {
  try {
    const rows = await query<LoginUserRow>(
      'select id, username, email, role from public.login_user($1::text, $2::text)',
      [username, password]
    );
    const row = one(rows);
    if (!row) throw new ApiError(401, 'Sai tên đăng nhập hoặc mật khẩu.');
    return rowToAuthUser(row);
  } catch (error) {
    throw toApiError(error, 400);
  }
}

export async function registerUser(
  username: string,
  password: string,
  email: string
): Promise<AuthUser> {
  try {
    const rows = await query<LoginUserRow>(
      'select id, username, email, role from public.register_user($1::text, $2::text, $3::text)',
      [username, password, email || null]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không tạo được tài khoản.');
    return rowToAuthUser(row);
  } catch (error) {
    throw toApiError(error, 400);
  }
}

export async function issueOtpCode(params: {
  id: string;
  userId: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  try {
    await query(
      'select public.auth_otp_issue($1::uuid, $2::uuid, $3::text, $4::text, $5::int)',
      [params.id, params.userId, params.codeHash, 'login', params.ttlSeconds]
    );
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export interface OtpVerifyResult {
  status: string;
  user: AuthUser | null;
}

export async function verifyOtpCode(id: string, codeHash: string): Promise<OtpVerifyResult> {
  try {
    const rows = await query<LoginUserRow & { status?: string }>(
      'select status, id, username, email, role from public.auth_otp_verify($1::uuid, $2::text)',
      [id, codeHash]
    );
    const row = one(rows);
    if (!row) return { status: 'missing', user: null };

    const status = String(row.status || 'missing');
    return {
      status,
      user: status === 'ok' ? rowToAuthUser(row) : null,
    };
  } catch (error) {
    throw toApiError(error, 500);
  }
}

export async function registerStart(params: {
  id: string;
  username: string;
  email: string;
  password: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  try {
    await query(
      'select public.register_start($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::int)',
      [params.id, params.username, params.email, params.password, params.codeHash, params.ttlSeconds]
    );
  } catch (error) {
    throw toApiError(error, 400);
  }
}

export async function registerReissue(params: {
  id: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  try {
    await query('select public.register_reissue($1::uuid, $2::text, $3::int)', [
      params.id,
      params.codeHash,
      params.ttlSeconds,
    ]);
  } catch (error) {
    throw toApiError(error, 400);
  }
}

export async function registerVerify(id: string, codeHash: string): Promise<OtpVerifyResult> {
  try {
    const rows = await query<LoginUserRow & { status?: string }>(
      'select status, id, username, email, role from public.register_verify($1::uuid, $2::text)',
      [id, codeHash]
    );
    const row = one(rows);
    if (!row) return { status: 'missing', user: null };

    const status = String(row.status || 'missing');
    return {
      status,
      user: status === 'ok' ? rowToAuthUser(row) : null,
    };
  } catch (error) {
    throw toApiError(error, 500);
  }
}
