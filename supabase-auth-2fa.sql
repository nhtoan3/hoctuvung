-- ============================================================
-- MÃ XÁC THỰC 2 LỚP (GỬI QUA EMAIL)
--
-- Chạy 1 lần trong Supabase Dashboard -> SQL Editor, SAU KHI đã chạy
-- supabase-login-users.sql. Toàn bộ trong 1 transaction.
--
-- Việc file này làm:
--   1. Tạo bảng auth_otp_codes lưu mã 6 số đã băm (HMAC).
--   2. Tạo RPC auth_otp_issue() / auth_otp_verify() để phát và kiểm tra mã.
--
-- Bảng auth_otp_codes không cho client đọc/ghi trực tiếp; chỉ đi qua RPC
-- security definer. Mã gốc không bao giờ lưu vào DB (chỉ lưu HMAC).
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

commit;

-- Kiểm tra sau khi chạy:
--   select * from public.auth_otp_verify(gen_random_uuid(), 'x');
