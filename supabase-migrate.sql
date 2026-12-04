-- ============================================================
-- MIGRATE: tạo/nâng cấp toàn bộ bảng cho phiên bản có đăng nhập
--
-- Chạy 1 lần trong Supabase Dashboard -> SQL Editor.
-- File này chạy được cho CẢ HAI trường hợp:
--   • Database mới (chưa có bảng lessons) -> tạo mới.
--   • Database cũ (đã có lessons, chưa có user_id) -> nâng cấp.
--
-- Toàn bộ nằm trong 1 transaction: lỗi ở bất kỳ bước nào sẽ rollback sạch.
-- Chạy lại nhiều lần vẫn an toàn (idempotent).
--
-- Nếu còn bài cũ chưa có chủ:
--   • Project có ĐÚNG 1 tài khoản  -> tự gán cho tài khoản đó.
--   • Project CHƯA có tài khoản     -> tự tạo admin admin@tuvung.local / admin@123.
--   • Có nhiều tài khoản            -> báo lỗi kèm lệnh cần chạy.
-- ============================================================

begin;

-- ============================================================
-- 1. PROFILES + VAI TRÒ ADMIN
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Admins read all profiles" on public.profiles;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, email, full_name)
select
  id,
  email,
  coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name')
from auth.users
on conflict (id) do nothing;

-- ============================================================
-- 2. BẢNG LESSONS
--    Tạo mới nếu chưa có; nếu đã có bản cũ thì thêm cột còn thiếu.
-- ============================================================

create table if not exists public.lessons (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  created_at bigint not null,
  items jsonb not null default '[]'::jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Bảng cũ: bổ sung các cột mới (no-op nếu đã có).
alter table public.lessons
  add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.lessons
  add column if not exists is_public boolean not null default false;
alter table public.lessons
  add column if not exists updated_at timestamptz not null default now();

-- ============================================================
-- 3. TẠO TÀI KHOẢN ADMIN NẾU CHƯA CÓ AI
--
-- Chỉ chạy khi auth.users đang trống. Nếu bạn đã có tài khoản,
-- bước này không làm gì cả.
--
-- Đổi email / mật khẩu bên dưới nếu muốn.
-- ============================================================

create extension if not exists pgcrypto;

do $$
declare
  v_email text := 'admin@tuvung.local';
  v_pass  text := 'admin@123';
  v_id    uuid;
  user_count int;
begin
  select count(*) into user_count from auth.users;

  if user_count = 0 then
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

    update public.profiles
    set role = 'admin', email = v_email, full_name = coalesce(full_name, 'Admin')
    where id = v_id;

    raise notice 'Đã tạo tài khoản admin: % / %', v_email, v_pass;
  end if;
end;
$$;

-- ============================================================
-- 4. GÁN CHỦ CHO BÀI CŨ
-- ============================================================

do $$
declare
  user_count int;
  orphan_count bigint;
  assigned bigint;
  only_user uuid;
begin
  select count(*) into orphan_count
  from public.lessons
  where user_id is null;

  if orphan_count > 0 then
    select count(*) into user_count from auth.users;

    if user_count = 1 then
      select id into only_user from auth.users limit 1;

      update public.lessons
      set user_id = only_user
      where user_id is null;

      get diagnostics assigned = row_count;
      raise notice 'Đã tự gán % bài học cũ cho tài khoản %.', assigned, only_user;
      orphan_count := orphan_count - assigned;
    end if;

    if orphan_count > 0 then
      if user_count = 0 then
        raise exception
          'Còn % bài học chưa có user_id nhưng chưa có tài khoản nào trong auth.users. Hãy tạo 1 tài khoản (Supabase Dashboard -> Authentication -> Users -> Add user) rồi chạy lại file này.',
          orphan_count;
      end if;

      raise exception
        'Còn % bài học chưa có user_id và project có % tài khoản. Chạy 1 trong 2 lệnh sau rồi chạy lại file này: (A) delete from public.lessons where user_id is null; (B) update public.lessons set user_id = ''<uuid>'' where user_id is null;',
        orphan_count, user_count;
    end if;
  end if;
end;
$$;

-- ============================================================
-- 5. KHÓA CHÍNH (user_id, id)
-- ============================================================

alter table public.lessons alter column user_id set not null;

-- Bỏ unique constraint chỉ trên (id) nếu bảng cũ có, vì giờ
-- mỗi user được trùng id với user khác.
do $$
declare
  c record;
begin
  for c in
    select conname, conkey
    from pg_constraint
    where conrelid = 'public.lessons'::regclass
      and contype = 'u'
  loop
    if array_length(c.conkey, 1) = 1 then
      if (
        select attname
        from pg_attribute
        where attrelid = 'public.lessons'::regclass
          and attnum = c.conkey[1]
      ) = 'id' then
        execute format('alter table public.lessons drop constraint %I', c.conname);
      end if;
    end if;
  end loop;
end;
$$;

-- Đổi khóa chính hiện tại sang (user_id, id).
do $$
declare
  pk_name text;
begin
  select conname into pk_name
  from pg_constraint
  where conrelid = 'public.lessons'::regclass
    and contype = 'p';

  if pk_name is not null then
    execute format('alter table public.lessons drop constraint %I', pk_name);
  end if;
end;
$$;

alter table public.lessons add primary key (user_id, id);

create index if not exists lessons_public_idx
  on public.lessons (created_at desc)
  where is_public;

-- ============================================================
-- 6. RLS + POLICIES
-- ============================================================

alter table public.lessons enable row level security;

drop policy if exists "Allow public read/write on lessons" on public.lessons;
drop policy if exists "Anyone reads public lessons" on public.lessons;
drop policy if exists "Users read own lessons" on public.lessons;
drop policy if exists "Users insert own lessons" on public.lessons;
drop policy if exists "Users update own lessons" on public.lessons;
drop policy if exists "Users delete own lessons" on public.lessons;

create policy "Anyone reads public lessons"
  on public.lessons for select
  to anon, authenticated
  using (is_public = true);

create policy "Users read own lessons"
  on public.lessons for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users insert own lessons"
  on public.lessons for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users update own lessons"
  on public.lessons for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users delete own lessons"
  on public.lessons for delete
  to authenticated
  using (auth.uid() = user_id);

-- ============================================================
-- 7. RPC BÁO CÁO ADMIN
-- ============================================================

create or replace function public.admin_overview()
returns table (
  total_users bigint,
  total_lessons bigint,
  public_lessons bigint,
  lessons_this_month bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select
    (select count(*) from public.profiles),
    (select count(*) from public.lessons),
    (select count(*) from public.lessons where is_public),
    (
      select count(*)
      from public.lessons
      where date_trunc(
              'month',
              to_timestamp(created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh'
            )
          = date_trunc(
              'month',
              now() at time zone 'Asia/Ho_Chi_Minh'
            )
    );
end;
$$;

create or replace function public.admin_lesson_stats(
  p_from date default null,
  p_to date default null,
  p_period text default 'day'
)
returns table (
  period_start date,
  lessons bigint,
  public_lessons bigint,
  users bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_period not in ('day', 'week', 'month') then
    raise exception 'p_period phải là day, week hoặc month';
  end if;

  return query
  select
    date_trunc(
      p_period,
      to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh'
    )::date as period_start,
    count(*) as lessons,
    count(*) filter (where l.is_public) as public_lessons,
    count(distinct l.user_id) as users
  from public.lessons l
  where (p_from is null or
         (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date >= p_from)
    and (p_to is null or
         (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date <= p_to)
  group by 1
  order by 1;
end;
$$;

create or replace function public.admin_lesson_report(
  p_from date default null,
  p_to date default null,
  p_limit int default 100,
  p_offset int default 0
)
returns table (
  user_email text,
  lesson_id text,
  lesson_name text,
  created_on date,
  is_public boolean,
  item_count int
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select
    p.email,
    l.id,
    l.name,
    (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date,
    l.is_public,
    case
      when jsonb_typeof(l.items) = 'array' then jsonb_array_length(l.items)
      else 0
    end
  from public.lessons l
  left join public.profiles p on p.id = l.user_id
  where (p_from is null or
         (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date >= p_from)
    and (p_to is null or
         (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date <= p_to)
  order by l.created_at desc
  limit p_limit offset p_offset;
end;
$$;

revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

revoke all on function public.admin_lesson_stats(date, date, text) from public, anon;
grant execute on function public.admin_lesson_stats(date, date, text) to authenticated;

revoke all on function public.admin_lesson_report(date, date, int, int) from public, anon;
grant execute on function public.admin_lesson_report(date, date, int, int) to authenticated;

commit;

-- ============================================================
-- Sau khi chạy xong:
--   • Nếu project trống, tài khoản admin đã được tạo tự động:
--       admin@tuvung.local / admin@123
--     Hãy đổi mật khẩu sau khi đăng nhập (Authentication -> Users).
--   • Nếu bạn đã có tài khoản khác, cấp quyền admin bằng:
--       update public.profiles
--       set role = 'admin'
--       where email = 'ban@example.com';
--
-- Kiểm tra nhanh:
--   select id, email, role from public.profiles;
--   select user_id, id, name, is_public from public.lessons;
--   select * from public.admin_overview();
-- ============================================================
