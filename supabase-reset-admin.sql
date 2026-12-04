-- ============================================================
-- RESET TOÀN BỘ + TẠO TÀI KHOẢN ADMIN
--
-- ⚠️ PHẦN A XOÁ VĨNH VIỄN toàn bộ bài học và hồ sơ. Không hoàn tác được.
--
-- Thứ tự bắt buộc:
--   1. Chạy PHẦN A bên dưới (xoá sạch).
--   2. Chạy toàn bộ file supabase-schema.sql (tạo schema mới).
--   3. Chạy PHẦN B bên dưới (tạo admin).
--
-- Tài khoản admin mặc định:
--   email    : admin@tuvung.local
--   mật khẩu : admin@123
-- Đổi 2 giá trị v_email / v_pass trong PHẦN B nếu muốn.
-- ============================================================


-- ============================================================
-- PHẦN A — XOÁ SẠCH
-- ============================================================

drop trigger if exists on_auth_user_created on auth.users;

drop table if exists public.lessons cascade;
drop table if exists public.profiles cascade;

drop function if exists public.admin_overview();
drop function if exists public.admin_lesson_stats(date, date, text);
drop function if exists public.admin_lesson_report(date, date, int, int);
drop function if exists public.is_admin();
drop function if exists public.handle_new_user();

-- (tuỳ chọn) xoá luôn mọi tài khoản đã tạo:
-- delete from auth.users;


-- ============================================================
-- PHẦN B — TẠO TÀI KHOẢN ADMIN
-- Chạy SAU khi đã chạy supabase-schema.sql.
-- ============================================================

create extension if not exists pgcrypto;

do $$
declare
  v_email text := 'admin@tuvung.local';
  v_pass  text := 'admin@123';
  v_id    uuid;
begin
  select id into v_id from auth.users where email = v_email;

  if v_id is null then
    v_id := gen_random_uuid();

    insert into auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      created_at,
      updated_at,
      raw_app_meta_data,
      raw_user_meta_data,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change
    ) values (
      '00000000-0000-0000-0000-000000000000',
      v_id,
      'authenticated',
      'authenticated',
      v_email,
      crypt(v_pass, gen_salt('bf')),
      now(),
      now(),
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Admin"}'::jsonb,
      '',
      '',
      '',
      ''
    );
  else
    -- Tài khoản đã tồn tại: đặt lại mật khẩu + xác nhận email.
    update auth.users
    set encrypted_password = crypt(v_pass, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        updated_at = now()
    where id = v_id;
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (v_id, v_email, 'Admin', 'admin')
  on conflict (id) do update
    set role = 'admin',
        email = excluded.email,
        full_name = coalesce(public.profiles.full_name, excluded.full_name);

  raise notice 'Đã tạo/cập nhật admin: % / %', v_email, v_pass;
end;
$$;

-- Kiểm tra:
-- select id, email, role from public.profiles;
