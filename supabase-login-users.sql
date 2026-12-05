-- ============================================================
-- LOGIN RIÊNG (bảng public.login_users) — KHÔNG dùng Supabase Auth
--
-- Chạy 1 lần trong Supabase Dashboard -> SQL Editor.
-- Toàn bộ trong 1 transaction: lỗi ở đâu sẽ rollback sạch.
--
-- Việc file này làm:
--   1. Tạo bảng public.login_users (username / mật khẩu hash bcrypt / role).
--   2. Tạo admin mặc định: admin / admin@123.
--   3. Tạo RPC login_user(), register_user() để đăng nhập/đăng ký.
--   4. Trỏ lessons.user_id về login_users.id (bỏ liên kết auth.users).
--   5. Gán mọi bài có user_id null (hoặc trỏ sai) cho admin.
--   6. Đổi khóa chính lessons sang (user_id, id).
--   7. Tạo bảng public.lesson_shares + RPC list_share_users() để
--      chia sẻ bài theo từng tài khoản (bên cạnh is_public).
--
-- ⚠️ ĐÁNH ĐỔI BẢO MẬT:
--    Không còn Supabase Auth => không còn auth.uid() => RLS không thể
--    kiểm tra "bài này của ai". File này mở quyền đọc/ghi lessons cho
--    anon key để app hoạt động. Nghĩa là ai có anon key đều đọc/ghi
--    được lessons. Phù hợp cho project cá nhân / học tập, KHÔNG phù hợp
--    để deploy công khai.
--    password_hash vẫn được bảo vệ: client không đọc trực tiếp được,
--    chỉ đăng nhập qua RPC security definer.
-- ============================================================

begin;

create extension if not exists pgcrypto;

-- ============================================================
-- 1. BẢNG TÀI KHOẢN
-- ============================================================

create table if not exists public.login_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  email text,
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists login_users_email_idx
  on public.login_users (lower(email));

-- Không cho client đọc bảng này (tránh lộ password_hash).
-- Chỉ đăng nhập qua RPC security definer bên dưới.
alter table public.login_users enable row level security;
revoke all on public.login_users from anon, authenticated;

drop policy if exists "No direct access to login_users" on public.login_users;

-- ============================================================
-- 2. ADMIN MẶC ĐỊNH
--    username: admin
--    password: admin@123
--    Đổi mật khẩu sau khi đăng nhập.
-- ============================================================

insert into public.login_users (username, email, password_hash, role)
values (
  'admin',
  'admin@tuvung.local',
  crypt('admin@123', gen_salt('bf')),
  'admin'
)
on conflict (username) do update
  set role = 'admin',
      email = coalesce(public.login_users.email, excluded.email),
      updated_at = now();
-- Lưu ý: mật khẩu admin@123 chỉ được đặt khi tài khoản admin CHƯA tồn tại.
-- Chạy lại file sẽ không ghi đè mật khẩu bạn đã đổi.
-- Nếu quên mật khẩu, reset bằng:
--   update public.login_users
--   set password_hash = crypt('admin@123', gen_salt('bf'))
--   where username = 'admin';

-- ============================================================
-- 3. RPC ĐĂNG NHẬP / ĐĂNG KÝ
-- ============================================================

create or replace function public.login_user(
  p_username text,
  p_password text
)
returns table (
  id uuid,
  username text,
  email text,
  role text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select u.id, u.username, u.email, u.role
  from public.login_users u
  where u.is_active
    and (
      lower(u.username) = lower(trim(p_username))
      or lower(u.email) = lower(trim(p_username))
    )
    and u.password_hash = crypt(p_password, u.password_hash)
  limit 1;
$$;

revoke all on function public.login_user(text, text) from public;
grant execute on function public.login_user(text, text) to anon, authenticated;

create or replace function public.register_user(
  p_username text,
  p_password text,
  p_email text default null
)
returns table (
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
  v_id uuid;
begin
  if length(trim(coalesce(p_username, ''))) < 3 then
    raise exception 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  end if;

  if length(coalesce(p_password, '')) < 6 then
    raise exception 'Mật khẩu phải có ít nhất 6 ký tự.';
  end if;

  insert into public.login_users (username, email, password_hash)
  values (
    lower(trim(p_username)),
    nullif(trim(coalesce(p_email, '')), ''),
    crypt(p_password, gen_salt('bf'))
  )
  returning login_users.id into v_id;

  return query
    select u.id, u.username, u.email, u.role
    from public.login_users u
    where u.id = v_id;
end;
$$;

revoke all on function public.register_user(text, text, text) from public;
grant execute on function public.register_user(text, text, text) to anon, authenticated;

-- ============================================================
-- 4. LESSONS.user_id -> LOGIN_USERS.id
-- ============================================================

do $$
begin
  if to_regclass('public.lessons') is null then
    raise exception 'Chưa có bảng public.lessons. Hãy tạo bảng lessons trước rồi chạy lại file này.';
  end if;
end;
$$;

alter table public.lessons
  add column if not exists user_id uuid;

alter table public.lessons
  add column if not exists is_public boolean not null default false;

alter table public.lessons
  add column if not exists updated_at timestamptz not null default now();

-- Bỏ khóa ngoại cũ trỏ về auth.users (nếu có).
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.lessons'::regclass
      and contype = 'f'
      and confrelid = 'auth.users'::regclass
  loop
    execute format('alter table public.lessons drop constraint %I', c.conname);
  end loop;
end;
$$;

-- Gán mọi bài chưa có chủ (hoặc trỏ sai) cho admin.
update public.lessons
set user_id = (
  select u.id
  from public.login_users u
  where u.role = 'admin'
  order by u.created_at
  limit 1
)
where user_id is null
   or user_id not in (select id from public.login_users);

-- Thêm khóa ngoại mới trỏ về login_users.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.lessons'::regclass
      and contype = 'f'
      and confrelid = 'public.login_users'::regclass
  ) then
    alter table public.lessons
      add constraint lessons_user_id_fkey
      foreign key (user_id) references public.login_users(id) on delete cascade;
  end if;
end;
$$;

alter table public.lessons alter column user_id set not null;

-- ============================================================
-- 5. KHÓA CHÍNH (user_id, id)
-- ============================================================

-- Bỏ unique constraint chỉ trên (id) nếu bảng cũ có.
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
-- 6. QUYỀN TRUY CẬP LESSONS
--    Không còn auth.uid() nên mở cho anon key.
-- ============================================================

alter table public.lessons enable row level security;

drop policy if exists "Allow public read/write on lessons" on public.lessons;
drop policy if exists "Anyone reads public lessons" on public.lessons;
drop policy if exists "Users read own lessons" on public.lessons;
drop policy if exists "Users insert own lessons" on public.lessons;
drop policy if exists "Users update own lessons" on public.lessons;
drop policy if exists "Users delete own lessons" on public.lessons;
drop policy if exists "Client reads lessons" on public.lessons;
drop policy if exists "Client inserts lessons" on public.lessons;
drop policy if exists "Client updates lessons" on public.lessons;
drop policy if exists "Client deletes lessons" on public.lessons;

create policy "Client reads lessons"
  on public.lessons for select
  to anon, authenticated
  using (true);

create policy "Client inserts lessons"
  on public.lessons for insert
  to anon, authenticated
  with check (true);

create policy "Client updates lessons"
  on public.lessons for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes lessons"
  on public.lessons for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.lessons to anon, authenticated;

-- ============================================================
-- 7. RPC BÁO CÁO ADMIN (dùng login_users, không có auth.uid())
--
-- Client truyền p_user_id, RPC tự kiểm tra role = 'admin'.
-- ⚠️ Không có chữ ký xác thực: ai biết id của admin đều gọi được.
--    Chấp nhận được cho project cá nhân; nếu cần chặt, phải thêm token.
-- ============================================================

create or replace function public.admin_overview(p_user_id uuid)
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
  if not exists (
    select 1 from public.login_users
    where id = p_user_id and role = 'admin' and is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select
    (select count(*) from public.login_users),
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
  p_user_id uuid,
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
  if not exists (
    select 1 from public.login_users
    where id = p_user_id and role = 'admin' and is_active
  ) then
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
  p_user_id uuid,
  p_from date default null,
  p_to date default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  username text,
  email text,
  lesson_id text,
  lesson_name text,
  created_on date,
  is_public boolean,
  item_count int,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.login_users
    where id = p_user_id and role = 'admin' and is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select
    u.username,
    u.email,
    l.id,
    l.name,
    (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date,
    l.is_public,
    case
      when jsonb_typeof(l.items) = 'array' then jsonb_array_length(l.items)
      else 0
    end,
    count(*) over ()
  from public.lessons l
  left join public.login_users u on u.id = l.user_id
  where (p_from is null or
         (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date >= p_from)
    and (p_to is null or
         (to_timestamp(l.created_at / 1000.0) at time zone 'Asia/Ho_Chi_Minh')::date <= p_to)
  order by l.created_at desc
  limit greatest(p_limit, 1) offset greatest(p_offset, 0);
end;
$$;

revoke all on function public.admin_overview(uuid) from public;
grant execute on function public.admin_overview(uuid) to anon, authenticated;

revoke all on function public.admin_lesson_stats(uuid, date, date, text) from public;
grant execute on function public.admin_lesson_stats(uuid, date, date, text) to anon, authenticated;

revoke all on function public.admin_lesson_report(uuid, date, date, int, int) from public;
grant execute on function public.admin_lesson_report(uuid, date, date, int, int) to anon, authenticated;

-- ============================================================
-- 8. CHIA SẺ BÀI HỌC THEO USER (public.lesson_shares)
--
-- Mỗi dòng = một lượt chia sẻ bài của owner_id cho shared_with.
-- is_public = true (chia sẻ mọi người) vẫn nằm trên bảng lessons;
-- khi bài ở chế độ công khai thì bảng này không cần dòng nào.
-- ============================================================

create table if not exists public.lesson_shares (
  owner_id uuid not null references public.login_users(id) on delete cascade,
  lesson_id text not null,
  shared_with uuid not null references public.login_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, lesson_id, shared_with)
);

create index if not exists lesson_shares_shared_with_idx
  on public.lesson_shares (shared_with);

alter table public.lesson_shares enable row level security;

drop policy if exists "Client reads lesson_shares" on public.lesson_shares;
drop policy if exists "Client inserts lesson_shares" on public.lesson_shares;
drop policy if exists "Client updates lesson_shares" on public.lesson_shares;
drop policy if exists "Client deletes lesson_shares" on public.lesson_shares;

create policy "Client reads lesson_shares"
  on public.lesson_shares for select
  to anon, authenticated
  using (true);

create policy "Client inserts lesson_shares"
  on public.lesson_shares for insert
  to anon, authenticated
  with check (true);

create policy "Client updates lesson_shares"
  on public.lesson_shares for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes lesson_shares"
  on public.lesson_shares for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.lesson_shares to anon, authenticated;

-- login_users bị khóa với anon key, nên phải qua RPC security definer
-- để lấy danh sách tài khoản cho hộp thoại chia sẻ.
create or replace function public.list_share_users(p_user_id uuid)
returns table (
  id uuid,
  username text,
  email text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select u.id, u.username, coalesce(u.email, '')
  from public.login_users u
  where u.is_active and u.id <> p_user_id
  order by lower(u.username);
end;
$$;

revoke all on function public.list_share_users(uuid) from public;
grant execute on function public.list_share_users(uuid) to anon, authenticated;

-- Tên chủ bài để widget Trang chủ hiển thị "người chia sẻ" cho cả khách.
-- Chỉ trả id + username, không lộ email hay password_hash.
create or replace function public.lesson_authors()
returns table (
  id uuid,
  username text
)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.username
  from public.login_users u
  where u.is_active
  order by lower(u.username);
$$;

revoke all on function public.lesson_authors() from public;
grant execute on function public.lesson_authors() to anon, authenticated;

commit;

-- ============================================================
-- Sau khi chạy xong, kiểm tra:
--   select id, username, email, role from public.login_users;
--   select user_id, id, name from public.lessons;
--
-- Đăng nhập thử (phải trả về 1 dòng admin):
--   select * from public.login_user('admin', 'admin@123');
--
-- Lưu ý: file này thay thế hướng Supabase Auth. Đừng chạy lại
-- supabase-migrate.sql sau file này (nó sẽ trỏ user_id về auth.users).
-- ============================================================
