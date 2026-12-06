-- ============================================================
-- FOLDER LƯU TRỮ BÀI HỌC
--
-- Chạy file này MỘT LẦN trong Supabase SQL Editor, sau
-- supabase-login-users.sql (và supabase-admin-users.sql nếu dùng).
--
-- Mỗi user có thể tạo nhiều folder. Một bài học (của chính user
-- hoặc bài được người khác chia sẻ cho user) chỉ nằm trong tối đa
-- MỘT folder của user đó — thêm vào folder mới sẽ tự "di chuyển"
-- bài khỏi folder cũ.
--
-- Thiết kế RLS giống bảng lessons hiện tại: API server giữ anon key
-- và tự lọc theo token đăng nhập; client không truy cập trực tiếp.
-- ============================================================

create table if not exists public.lesson_folders (
  id text primary key,
  user_id uuid not null references public.login_users(id) on delete cascade,
  name text not null,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists lesson_folders_user_idx
  on public.lesson_folders (user_id, created_at);

create table if not exists public.lesson_folder_items (
  user_id uuid not null references public.login_users(id) on delete cascade,
  folder_id text not null references public.lesson_folders(id) on delete cascade,
  lesson_owner_id uuid not null,
  lesson_id text not null,
  added_at timestamptz not null default now(),
  -- Một bài chỉ thuộc một folder của mỗi user.
  primary key (user_id, lesson_owner_id, lesson_id)
);

create index if not exists lesson_folder_items_folder_idx
  on public.lesson_folder_items (folder_id);

alter table public.lesson_folders enable row level security;
alter table public.lesson_folder_items enable row level security;

drop policy if exists "Client reads lesson_folders" on public.lesson_folders;
drop policy if exists "Client inserts lesson_folders" on public.lesson_folders;
drop policy if exists "Client updates lesson_folders" on public.lesson_folders;
drop policy if exists "Client deletes lesson_folders" on public.lesson_folders;

create policy "Client reads lesson_folders"
  on public.lesson_folders for select
  to anon, authenticated
  using (true);

create policy "Client inserts lesson_folders"
  on public.lesson_folders for insert
  to anon, authenticated
  with check (true);

create policy "Client updates lesson_folders"
  on public.lesson_folders for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes lesson_folders"
  on public.lesson_folders for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.lesson_folders to anon, authenticated;

drop policy if exists "Client reads lesson_folder_items" on public.lesson_folder_items;
drop policy if exists "Client inserts lesson_folder_items" on public.lesson_folder_items;
drop policy if exists "Client updates lesson_folder_items" on public.lesson_folder_items;
drop policy if exists "Client deletes lesson_folder_items" on public.lesson_folder_items;

create policy "Client reads lesson_folder_items"
  on public.lesson_folder_items for select
  to anon, authenticated
  using (true);

create policy "Client inserts lesson_folder_items"
  on public.lesson_folder_items for insert
  to anon, authenticated
  with check (true);

create policy "Client updates lesson_folder_items"
  on public.lesson_folder_items for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes lesson_folder_items"
  on public.lesson_folder_items for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.lesson_folder_items to anon, authenticated;
