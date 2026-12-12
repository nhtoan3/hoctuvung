-- ============================================================
-- ĐOẠN VĂN LUYỆN ĐỌC TRONG FOLDER
--
-- Chạy file này MỘT LẦN trong Supabase SQL Editor, sau
-- supabase-lesson-folders.sql và các file supabase-reading-passages*.sql.
--
-- Mỗi đoạn văn của một user chỉ nằm trong tối đa MỘT folder của user
-- đó — thêm vào folder mới sẽ tự "di chuyển" đoạn khỏi folder cũ
-- (giống lesson_folder_items). Đoạn được người khác chia sẻ vẫn có thể
-- nằm trong folder riêng của từng viewer.
--
-- Thiết kế RLS giống các bảng hiện hành: API server giữ anon key và
-- tự lọc theo token đăng nhập; client không truy cập trực tiếp.
-- Chưa chạy file này thì folder bài học vẫn hoạt động bình thường,
-- chỉ là đoạn văn không gắn được vào folder.
-- ============================================================

create table if not exists public.reading_passage_folder_items (
  user_id uuid not null references public.login_users(id) on delete cascade,
  folder_id text not null references public.lesson_folders(id) on delete cascade,
  passage_id uuid not null references public.reading_passages(id) on delete cascade,
  added_at timestamptz not null default now(),
  -- Một đoạn văn chỉ thuộc một folder của mỗi user.
  primary key (user_id, passage_id)
);

create index if not exists reading_passage_folder_items_folder_idx
  on public.reading_passage_folder_items (folder_id);

alter table public.reading_passage_folder_items enable row level security;

drop policy if exists "Client reads reading_passage_folder_items" on public.reading_passage_folder_items;
drop policy if exists "Client inserts reading_passage_folder_items" on public.reading_passage_folder_items;
drop policy if exists "Client updates reading_passage_folder_items" on public.reading_passage_folder_items;
drop policy if exists "Client deletes reading_passage_folder_items" on public.reading_passage_folder_items;

create policy "Client reads reading_passage_folder_items"
  on public.reading_passage_folder_items for select
  to anon, authenticated
  using (true);

create policy "Client inserts reading_passage_folder_items"
  on public.reading_passage_folder_items for insert
  to anon, authenticated
  with check (true);

create policy "Client updates reading_passage_folder_items"
  on public.reading_passage_folder_items for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes reading_passage_folder_items"
  on public.reading_passage_folder_items for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.reading_passage_folder_items to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------

-- select folder_id, passage_id, added_at
-- from public.reading_passage_folder_items order by added_at limit 20;
