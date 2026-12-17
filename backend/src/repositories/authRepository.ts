import { ApiError } from '../errors.js';
import { AuthUser } from '../types.js';
import { client, firstRow } from './client.js';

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
  const { data, error } = await client().rpc('login_user', {
    p_username: username,
    p_password: password,
  });
  if (error) throw new ApiError(400, error.message);
  const row = firstRow<LoginUserRow>(data);
  if (!row) throw new ApiError(401, 'Sai tên đăng nhập hoặc mật khẩu.');
  return rowToAuthUser(row);
}

export async function registerUser(
  username: string,
  password: string,
  email: string
): Promise<AuthUser> {
  const { data, error } = await client().rpc('register_user', {
    p_username: username,
    p_password: password,
    p_email: email || null,
  });
  if (error) throw new ApiError(400, error.message);
  const row = firstRow<LoginUserRow>(data);
  if (!row) throw new ApiError(500, 'Không tạo được tài khoản.');
  return rowToAuthUser(row);
}

export async function issueOtpCode(params: {
  id: string;
  userId: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  const { error } = await client().rpc('auth_otp_issue', {
    p_id: params.id,
    p_user_id: params.userId,
    p_code_hash: params.codeHash,
    p_purpose: 'login',
    p_ttl_seconds: params.ttlSeconds,
  });
  if (error) throw new ApiError(500, error.message);
}

export interface OtpVerifyResult {
  status: string;
  user: AuthUser | null;
}

export async function verifyOtpCode(id: string, codeHash: string): Promise<OtpVerifyResult> {
  const { data, error } = await client().rpc('auth_otp_verify', {
    p_id: id,
    p_code_hash: codeHash,
  });
  if (error) throw new ApiError(500, error.message);

  const row = firstRow(data) as (LoginUserRow & { status?: string }) | null;
  if (!row) return { status: 'missing', user: null };

  const status = String(row.status || 'missing');
  return {
    status,
    user: status === 'ok' ? rowToAuthUser(row) : null,
  };
}

export async function registerStart(params: {
  id: string;
  username: string;
  email: string;
  password: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  const { error } = await client().rpc('register_start', {
    p_id: params.id,
    p_username: params.username,
    p_email: params.email,
    p_password: params.password,
    p_code_hash: params.codeHash,
    p_ttl_seconds: params.ttlSeconds,
  });
  if (error) throw new ApiError(400, error.message);
}

export async function registerReissue(params: {
  id: string;
  codeHash: string;
  ttlSeconds: number;
}): Promise<void> {
  const { error } = await client().rpc('register_reissue', {
    p_id: params.id,
    p_code_hash: params.codeHash,
    p_ttl_seconds: params.ttlSeconds,
  });
  if (error) throw new ApiError(400, error.message);
}

export async function registerVerify(id: string, codeHash: string): Promise<OtpVerifyResult> {
  const { data, error } = await client().rpc('register_verify', {
    p_id: id,
    p_code_hash: codeHash,
  });
  if (error) throw new ApiError(500, error.message);

  const row = firstRow(data) as (LoginUserRow & { status?: string }) | null;
  if (!row) return { status: 'missing', user: null };

  const status = String(row.status || 'missing');
  return {
    status,
    user: status === 'ok' ? rowToAuthUser(row) : null,
  };
}
