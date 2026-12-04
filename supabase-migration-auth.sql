-- ============================================================
-- Migration: thêm đăng nhập + phân quyền cho project ĐÃ CÓ bảng lessons
--
-- Chạy 1 lần trong Supabase Dashboard -> SQL Editor.
-- SAO LƯU dữ liệu trước khi chạy.
--
-- LƯU Ý: cả file chạy trong MỘT transaction. Nếu bước 3 báo còn bài
-- chưa có user_id, toàn bộ file được rollback (DB không đổi). Cách xử lý:
--   1. Chạy file này -> đọc số bài còn thiếu chủ trong thông báo lỗi.
--   2. Chạy 1 trong 2 lệnh ở phần 3 (xóa hoặc gán chủ).
--   3. Chạy lại TOÀN BỘ file này.
-- File dùng if not exists / drop policy if exists nên chạy lại an toàn.
-- ============================================================

begin;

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
-- 2. Thêm cột mới vào bảng lessons cũ
-- ============================================================

alter table public.lessons
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

alter table public.lessons
  add column if not exists is_public boolean not null default false;

alter table public.lessons
  add column if not exists updated_at timestamptz not null default now();

-- ============================================================
-- 3. XỬ LÝ DỮ LIỆU CŨ (BẮT BUỘC chọn 1)
--
-- Tự động: nếu project chỉ có ĐÚNG 1 tài khoản trong auth.users,
-- file sẽ tự gán toàn bộ bài cũ cho tài khoản đó (an toàn cho app 1 người dùng).
--
-- Nếu có 0 hoặc nhiều tài khoản, chọn thủ công 1 trong 2 cách dưới đây:
--
-- ⚠️ Các lệnh thủ công phải chạy TRONG file này, sau khi cột user_id
--    được tạo ở phần 2. Nếu chạy riêng trong SQL Editor (trước khi
--    phần 2 commit), sẽ báo: column "user_id" does not exist.
-- ============================================================

do $$
declare
  user_count int;
  only_user uuid;
begin
  select count(*) into user_count from auth.users;

  if user_count = 1 then
    select id into only_user from auth.users limit 1;

    update public.lessons
    set user_id = only_user
    where user_id is null;

    raise notice 'Đã tự gán bài học cũ cho tài khoản % (project chỉ có 1 user).', only_user;
  end if;
end;
$$;

-- Lựa chọn A — XÓA các bài cũ chưa có chủ (bài demo/test):
-- delete from public.lessons where user_id is null;

-- Lựa chọn B — GÁN cho một tài khoản cụ thể (thay <uuid> bằng id trong auth.users):
-- update public.lessons
-- set user_id = '<uuid>'
-- where user_id is null;

-- Nếu muốn các bài cũ hiển thị công khai cho khách:
-- update public.lessons set is_public = true where user_id = '<uuid>';
-- ============================================================

-- Chặn migration nếu vẫn còn row chưa có chủ.
do $$
declare
  orphan_count bigint;
  user_count int;
begin
  select count(*) into orphan_count
  from public.lessons
  where user_id is null;

  if orphan_count > 0 then
    select count(*) into user_count from auth.users;

    if user_count = 0 then
      raise exception
        'Chưa có tài khoản nào trong auth.users. Hãy đăng ký tài khoản trong app (hoặc Supabase Dashboard -> Authentication -> Users -> Add user) rồi chạy lại file này.';
    end if;

    raise exception
      'Còn % bài học chưa có user_id và project có % tài khoản. Bỏ comment lựa chọn B ở phần 3, thay <uuid> bằng id trong auth.users, rồi chạy lại TOÀN BỘ file này.',
      orphan_count, user_count;
  end if;
end;
$$;

-- ============================================================
-- 4. Bắt buộc user_id + đổi khóa chính sang (user_id, id)
-- ============================================================

alter table public.lessons alter column user_id set not null;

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
-- 5. RLS + policies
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
-- 6. RPC báo cáo admin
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
-- Sau khi migration xong, đăng ký tài khoản admin rồi chạy:
--   update public.profiles
--   set role = 'admin'
--   where email = 'admin@example.com';
-- ============================================================
