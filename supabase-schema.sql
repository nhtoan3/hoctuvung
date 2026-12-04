-- ============================================================
-- Từ vựng tiếng Trung — Supabase schema (phiên bản có đăng nhập)
--
-- Dùng cho Supabase MỚI (chưa từng có bảng lessons).
-- Nếu project đã có bảng lessons từ phiên bản trước, hãy chạy
-- file supabase-migration-auth.sql thay vì file này.
--
-- Chạy toàn bộ file trong Supabase Dashboard -> SQL Editor.
-- ============================================================

-- ============================================================
-- 1. Hồ sơ người dùng & vai trò admin
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- SECURITY DEFINER để tránh đệ quy RLS khi policy của profiles gọi hàm này.
-- Hàm chạy bằng quyền owner (postgres trong SQL Editor) nên đọc được profiles
-- mà không bị RLS chặn.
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

-- Không cấp policy admin đọc toàn bộ profiles ở client.
-- Báo cáo admin join profiles bên trong các RPC security definer.
-- Tránh policy profiles gọi lại is_admin() (nguy cơ đệ quy RLS).

-- Tự tạo profile khi có user mới (Google hoặc email/password).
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

-- Backfill profile cho user đã tồn tại trước khi chạy schema này.
insert into public.profiles (id, email, full_name)
select
  id,
  email,
  coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name')
from auth.users
on conflict (id) do nothing;

-- ============================================================
-- 2. Bài học thuộc về từng user
-- ============================================================

-- Chặn trường hợp chạy nhầm file này trên bảng lessons cũ.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'lessons'
      and column_name = 'id'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'lessons'
      and column_name = 'user_id'
  ) then
    raise exception 'Bảng lessons cũ đã tồn tại. Hãy chạy supabase-migration-auth.sql thay vì file này.';
  end if;
end;
$$;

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

create index if not exists lessons_public_idx
  on public.lessons (created_at desc)
  where is_public;

alter table public.lessons enable row level security;

drop policy if exists "Allow public read/write on lessons" on public.lessons;
drop policy if exists "Anyone reads public lessons" on public.lessons;
drop policy if exists "Users read own lessons" on public.lessons;
drop policy if exists "Users insert own lessons" on public.lessons;
drop policy if exists "Users update own lessons" on public.lessons;
drop policy if exists "Users delete own lessons" on public.lessons;

-- Khách (anon) và user đều đọc được bài public.
create policy "Anyone reads public lessons"
  on public.lessons for select
  to anon, authenticated
  using (is_public = true);

-- User đọc bài của chính mình (kể cả private).
create policy "Users read own lessons"
  on public.lessons for select
  to authenticated
  using (auth.uid() = user_id);

-- Chỉ ghi được bài của chính mình.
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

-- Không cấp policy admin đọc toàn bộ lessons.
-- Admin chỉ lấy metadata qua các RPC báo cáo bên dưới.

-- ============================================================
-- 3. RPC báo cáo admin
-- ============================================================

-- Tổng quan cho các card trên dashboard.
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

-- Số bài tạo theo ngày / tuần / tháng.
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

-- Danh sách chi tiết: user nào tạo bài gì, ngày nào, public hay private.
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

-- ============================================================
-- 4. Cấp quyền admin
--
-- Sau khi đăng ký tài khoản admin, chạy:
--   update public.profiles
--   set role = 'admin'
--   where email = 'admin@example.com';
-- ============================================================
