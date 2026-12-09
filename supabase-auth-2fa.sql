-- ============================================================
-- MÃ XÁC THỰC QUA EMAIL (2 LỚP + XÁC THỰC ĐĂNG KÝ)
--
-- Chạy 1 lần trong Supabase Dashboard -> SQL Editor, SAU KHI đã chạy
-- supabase-login-users.sql. Toàn bộ trong 1 transaction.
--
-- Việc file này làm:
--   1. Tạo bảng auth_otp_codes lưu mã 6 số đã băm (HMAC) cho bước 2FA.
--   2. Tạo RPC auth_otp_issue() / auth_otp_verify() để phát và kiểm tra mã.
--   3. Tạo bảng pending_registrations: đăng ký chỉ được tạo tài khoản thật
--      SAU KHI người dùng nhập đúng mã xác nhận gửi tới email.
--
-- Các bảng trên không cho client đọc/ghi trực tiếp; chỉ đi qua RPC
-- security definer. Mã gốc và mật khẩu gốc không bao giờ lưu vào DB
-- (chỉ lưu HMAC của mã và bcrypt của mật khẩu).
-- ============================================================

begin;

-- ============================================================
-- 1. BẢNG MÃ XÁC THỰC
-- ============================================================

create table if not exists public.auth_otp_codes (
  id uuid primary key,
  user_id uuid not null references public.login_users (id) on delete cascade,
  purpose text not null default 'login',
  code_hash text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  attempts int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists auth_otp_codes_user_idx
  on public.auth_otp_codes (user_id, purpose, created_at desc);

create index if not exists auth_otp_codes_expiry_idx
  on public.auth_otp_codes (expires_at);

alter table public.auth_otp_codes enable row level security;
revoke all on public.auth_otp_codes from anon, authenticated;

-- ============================================================
-- 2. RPC PHÁT MÃ
-- ============================================================

-- Phát mã mới: vô hiệu hoá các mã cũ cùng mục đích, dọn mã hết hạn cũ.
create or replace function public.auth_otp_issue(
  p_id uuid,
  p_user_id uuid,
  p_code_hash text,
  p_purpose text,
  p_ttl_seconds int
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_purpose text := coalesce(nullif(trim(p_purpose), ''), 'login');
  v_ttl int := greatest(60, least(coalesce(p_ttl_seconds, 600), 3600));
begin
  if p_id is null or p_user_id is null or coalesce(p_code_hash, '') = '' then
    raise exception 'Thiếu dữ liệu phát mã xác thực.';
  end if;

  update public.auth_otp_codes
  set consumed_at = now()
  where user_id = p_user_id
    and purpose = v_purpose
    and consumed_at is null;

  delete from public.auth_otp_codes
  where expires_at < now() - interval '1 day';

  insert into public.auth_otp_codes (id, user_id, purpose, code_hash, expires_at)
  values (p_id, p_user_id, v_purpose, p_code_hash, now() + make_interval(secs => v_ttl));

  return p_id;
end;
$$;

revoke all on function public.auth_otp_issue(uuid, uuid, text, text, int) from public;
grant execute on function public.auth_otp_issue(uuid, uuid, text, text, int) to anon, authenticated;

-- ============================================================
-- 3. RPC KIỂM TRA MÃ
-- ============================================================

-- Kiểm tra mã: trả status + thông tin user khi thành công.
-- status: ok | missing | used | expired | locked | wrong
create or replace function public.auth_otp_verify(
  p_id uuid,
  p_code_hash text
)
returns table (
  status text,
  id uuid,
  username text,
  email text,
  role text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.auth_otp_codes;
begin
  select * into v_row
  from public.auth_otp_codes c
  where c.id = p_id
  for update;

  if not found then
    return query select 'missing'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.consumed_at is not null then
    return query select 'used'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.expires_at < now() then
    return query select 'expired'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.attempts >= 5 then
    return query select 'locked'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.code_hash <> p_code_hash then
    update public.auth_otp_codes c
    set attempts = c.attempts + 1
    where c.id = p_id;

    return query select 'wrong'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  update public.auth_otp_codes c
  set consumed_at = now()
  where c.id = p_id;

  -- Tài khoản có thể đã bị khoá trong lúc chờ mã.
  if not exists (
    select 1 from public.login_users u
    where u.id = v_row.user_id and u.is_active
  ) then
    return query select 'locked'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  return query
    select 'ok'::text, u.id, u.username, u.email, u.role
    from public.login_users u
    where u.id = v_row.user_id;
end;
$$;

revoke all on function public.auth_otp_verify(uuid, text) from public;
grant execute on function public.auth_otp_verify(uuid, text) to anon, authenticated;

-- ============================================================
-- 4. ĐĂNG KÝ CHỜ XÁC THỰC EMAIL
--    Chỉ tạo dòng trong login_users khi người dùng nhập đúng mã.
--    Mật khẩu được băm bcrypt ngay khi bắt đầu đăng ký.
-- ============================================================

create table if not exists public.pending_registrations (
  id uuid primary key,
  username text not null,
  email text not null,
  password_hash text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pending_registrations_username_idx
  on public.pending_registrations (lower(username));

create index if not exists pending_registrations_email_idx
  on public.pending_registrations (lower(email));

create index if not exists pending_registrations_expiry_idx
  on public.pending_registrations (expires_at);

alter table public.pending_registrations enable row level security;
revoke all on public.pending_registrations from anon, authenticated;

-- Bắt đầu đăng ký: kiểm tra trùng, băm mật khẩu, lưu tạm (chưa tạo tài khoản).
create or replace function public.register_start(
  p_id uuid,
  p_username text,
  p_email text,
  p_password text,
  p_code_hash text,
  p_ttl_seconds int
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_ttl int := greatest(60, least(coalesce(p_ttl_seconds, 600), 3600));
begin
  if p_id is null then
    raise exception 'Thiếu mã phiên đăng ký.';
  end if;
  if length(v_username) < 3 then
    raise exception 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'Mật khẩu phải có ít nhất 6 ký tự.';
  end if;
  if position('@' in v_email) < 2 then
    raise exception 'Nhập email hợp lệ để nhận mã xác nhận.';
  end if;
  if coalesce(p_code_hash, '') = '' then
    raise exception 'Thiếu dữ liệu phát mã xác nhận.';
  end if;

  if exists (select 1 from public.login_users u where lower(u.username) = v_username) then
    raise exception 'Tên đăng nhập này đã có người dùng.';
  end if;
  if exists (select 1 from public.login_users u where lower(u.email) = v_email) then
    raise exception 'Email này đã được dùng cho tài khoản khác.';
  end if;

  -- Dọn đăng ký hết hạn để tên/email được giải phóng.
  delete from public.pending_registrations
  where consumed_at is not null
     or expires_at < now() - interval '1 day';

  if exists (
    select 1 from public.pending_registrations r
    where lower(r.username) = v_username
      and r.consumed_at is null
      and r.expires_at > now()
  ) then
    raise exception 'Tên đăng nhập đang chờ xác thực email. Kiểm tra hộp thư hoặc thử lại sau.';
  end if;
  if exists (
    select 1 from public.pending_registrations r
    where lower(r.email) = v_email
      and r.consumed_at is null
      and r.expires_at > now()
  ) then
    raise exception 'Email này đang chờ xác thực. Kiểm tra hộp thư hoặc thử lại sau.';
  end if;

  insert into public.pending_registrations (id, username, email, password_hash, code_hash, expires_at)
  values (p_id, v_username, v_email, crypt(p_password, gen_salt('bf')), p_code_hash, now() + make_interval(secs => v_ttl));

  return p_id;
end;
$$;

revoke all on function public.register_start(uuid, text, text, text, text, int) from public;
grant execute on function public.register_start(uuid, text, text, text, text, int) to anon, authenticated;

-- Phát lại mã cho một đăng ký đang chờ (giữ nguyên mật khẩu đã băm).
create or replace function public.register_reissue(
  p_id uuid,
  p_code_hash text,
  p_ttl_seconds int
)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_email text;
  v_ttl int := greatest(60, least(coalesce(p_ttl_seconds, 600), 3600));
begin
  if coalesce(p_code_hash, '') = '' then
    raise exception 'Thiếu dữ liệu phát mã xác nhận.';
  end if;

  update public.pending_registrations r
  set code_hash = p_code_hash,
      expires_at = now() + make_interval(secs => v_ttl),
      attempts = 0
  where r.id = p_id
    and r.consumed_at is null
  returning r.email into v_email;

  if v_email is null then
    raise exception 'Phiên đăng ký đã hết hạn. Hãy đăng ký lại.';
  end if;

  return v_email;
end;
$$;

revoke all on function public.register_reissue(uuid, text, int) from public;
grant execute on function public.register_reissue(uuid, text, int) to anon, authenticated;

-- Kiểm tra mã đăng ký: đúng thì tạo tài khoản thật.
-- status: ok | missing | used | expired | locked | wrong | taken
create or replace function public.register_verify(
  p_id uuid,
  p_code_hash text
)
returns table (
  status text,
  id uuid,
  username text,
  email text,
  role text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.pending_registrations;
  v_id uuid;
begin
  select * into v_row
  from public.pending_registrations r
  where r.id = p_id
  for update;

  if not found then
    return query select 'missing'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.consumed_at is not null then
    return query select 'used'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.expires_at < now() then
    return query select 'expired'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.attempts >= 5 then
    return query select 'locked'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.code_hash <> p_code_hash then
    update public.pending_registrations r
    set attempts = r.attempts + 1
    where r.id = p_id;

    return query select 'wrong'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  -- Tạo tài khoản thật. Nếu người khác vừa đăng ký trùng thì báo 'taken'.
  begin
    insert into public.login_users (username, email, password_hash)
    values (v_row.username, v_row.email, v_row.password_hash)
    returning login_users.id into v_id;
  exception
    when unique_violation then
      return query select 'taken'::text, null::uuid, null::text, null::text, null::text;
      return;
  end;

  update public.pending_registrations r
  set consumed_at = now()
  where r.id = p_id;

  return query
    select 'ok'::text, u.id, u.username, u.email, u.role
    from public.login_users u
    where u.id = v_id;
end;
$$;

revoke all on function public.register_verify(uuid, text) from public;
grant execute on function public.register_verify(uuid, text) to anon, authenticated;

commit;

-- Kiểm tra sau khi chạy:
--   select * from public.auth_otp_verify(gen_random_uuid(), 'x');
--   select * from public.register_verify(gen_random_uuid(), 'x');
