-- ============================================================
-- ADMIN USERS — CRUD public.login_users cho Admin manager
--
-- Chạy file này trong Supabase SQL Editor sau supabase-login-users.sql.
-- Chạy lại vẫn an toàn (create or replace).
--
-- Mọi RPC đều tự kiểm tra p_user_id là admin đang hoạt động.
-- ============================================================

begin;

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- Danh sách tài khoản
-- ------------------------------------------------------------
create or replace function public.admin_list_users(p_user_id uuid)
returns table (
  id uuid,
  username text,
  email text,
  role text,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    u.username,
    coalesce(u.email, ''),
    u.role,
    u.is_active,
    u.created_at,
    u.updated_at
  from public.login_users u
  order by u.created_at asc, lower(u.username) asc;
end;
$$;

-- ------------------------------------------------------------
-- Tạo mới (p_id = null) hoặc cập nhật tài khoản
-- Mật khẩu để trống khi cập nhật = giữ nguyên mật khẩu cũ.
-- ------------------------------------------------------------
create or replace function public.admin_save_user(
  p_user_id uuid,
  p_id uuid,
  p_username text,
  p_password text,
  p_email text,
  p_role text,
  p_is_active boolean
)
returns table (
  id uuid,
  username text,
  email text,
  role text,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
  v_username text := lower(trim(coalesce(p_username, '')));
  v_email text := nullif(trim(coalesce(p_email, '')), '');
  v_password text := coalesce(p_password, '');
  v_role text := coalesce(nullif(trim(p_role), ''), 'user');
  v_active boolean := coalesce(p_is_active, true);
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if length(v_username) < 3 then
    raise exception 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  end if;
  if v_role not in ('user', 'admin') then
    raise exception 'Vai trò không hợp lệ.';
  end if;

  if p_id is null then
    if length(v_password) < 6 then
      raise exception 'Mật khẩu phải có ít nhất 6 ký tự.';
    end if;

    insert into public.login_users (username, email, password_hash, role, is_active)
    values (
      v_username,
      v_email,
      crypt(v_password, gen_salt('bf')),
      v_role,
      v_active
    )
    returning login_users.id into v_id;
  else
    -- Không cho admin tự hạ quyền hoặc tự khóa chính mình.
    if p_id = p_user_id and (v_role <> 'admin' or not v_active) then
      raise exception 'Không thể tự hạ quyền hoặc khóa tài khoản của chính mình.';
    end if;

    if v_password <> '' and length(v_password) < 6 then
      raise exception 'Mật khẩu phải có ít nhất 6 ký tự.';
    end if;

    update public.login_users u
      set username = v_username,
          email = v_email,
          role = v_role,
          is_active = v_active,
          password_hash = case
            when v_password = '' then u.password_hash
            else crypt(v_password, gen_salt('bf'))
          end,
          updated_at = now()
      where u.id = p_id
      returning u.id into v_id;

    if v_id is null then
      raise exception 'Không tìm thấy tài khoản.';
    end if;
  end if;

  return query
  select
    u.id,
    u.username,
    coalesce(u.email, ''),
    u.role,
    u.is_active,
    u.created_at,
    u.updated_at
  from public.login_users u
  where u.id = v_id;
end;
$$;

-- ------------------------------------------------------------
-- Xóa tài khoản (bài học và chia sẻ liên quan tự xóa theo FK)
-- ------------------------------------------------------------
create or replace function public.admin_delete_user(
  p_user_id uuid,
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_id = p_user_id then
    raise exception 'Không thể xóa tài khoản của chính mình.';
  end if;

  delete from public.login_users u where u.id = p_id;
  return found;
end;
$$;

revoke all on function public.admin_list_users(uuid) from public;
revoke all on function public.admin_save_user(uuid, uuid, text, text, text, text, boolean) from public;
revoke all on function public.admin_delete_user(uuid, uuid) from public;

grant execute on function public.admin_list_users(uuid) to anon, authenticated;
grant execute on function public.admin_save_user(uuid, uuid, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.admin_delete_user(uuid, uuid) to anon, authenticated;

commit;

-- Kiểm tra sau khi chạy:
--   select * from public.admin_list_users('<admin-uuid>');
