-- ============================================================
-- CHIA SẺ BÀI HỌC THEO USER — chạy 1 lần trong Supabase SQL Editor
--
-- Thêm bảng public.lesson_shares và RPC list_share_users().
-- Đây là phần trích từ supabase-login-users.sql (mục 8); chạy file này
-- nếu database của bạn đã cài schema cũ và chỉ muốn thêm phần chia sẻ.
--
-- Chạy lại nhiều lần vẫn an toàn (idempotent).
-- ============================================================

begin;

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

commit;

-- Kiểm tra sau khi chạy:
--   select * from public.lesson_shares;
--   select * from public.list_share_users((select id from public.login_users where username = 'admin'));
