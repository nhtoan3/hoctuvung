-- ============================================================
-- LUYỆN ĐỌC ĐOẠN VĂN — MỞ RỘNG (multi-source + chia sẻ)
--
-- Chạy MỘT LẦN sau supabase-reading-passages.sql trong Supabase SQL Editor.
--
-- Thay đổi:
--   1. Thêm `source_refs` jsonb: mảng bắt nguồn của đoạn văn
--      [{ownerId, lessonId, lessonName}] — 1 đoạn có thể thuộc
--      nhiều bài học.
--   2. Thêm `is_public` (công khai trên Trang chủ) + `updated_at`.
--   3. Bảng `reading_passage_shares` (theo kiểu `lesson_shares`)
--      cho chia sẻ theo tài khoản cụ thể.
--   4. Backfill `source_refs` cho dòng cũ từ (owner_id, lesson_id).
--   5. Gỡ FK `reading_passages_lesson_fkey` (cascade theo bài nguồn):
--      đoạn là snapshot độc lập — không xoá khi bài nguồn bị xoá,
--      và một đoạn có thể có nhiều nguồn (FK ghép cũ không phù hợp).
--      Cột owner_id/lesson_id giữ lại (bài nguồn đầu tiên) để tương
--      thích ngược với route cũ (lịch sử trong tab Luyện đọc).
-- ============================================================

-- 1. Cột mới ----------------------------------------------

alter table public.reading_passages
  add column if not exists source_refs jsonb not null default '[]'::jsonb,
  add column if not exists is_public boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists reading_passages_public_idx
  on public.reading_passages (created_at desc)
  where is_public;

-- 4. Backfill source_refs cho các đoạn đã có ----------------
update public.reading_passages
set source_refs = jsonb_build_array(jsonb_build_object(
  'ownerId', owner_id,
  'lessonId', lesson_id,
  'lessonName', ''
))
where source_refs is null
   or source_refs = '[]'::jsonb;

-- 5. Gỡ FK ghép cascade (owner_id, lesson_id) → lessons -------
alter table public.reading_passages
  drop constraint if exists reading_passages_lesson_fkey;

-- 3. Bảng chia sẻ theo tài khoản ---------------------------
-- Giống `lesson_shares`: passage_id + shared_with_user_id.

create table if not exists public.reading_passage_shares (
  passage_id uuid not null
    references public.reading_passages(id) on delete cascade,
  shared_with_user_id uuid not null
    references public.login_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (passage_id, shared_with_user_id)
);

create index if not exists reading_passage_shares_recipient_idx
  on public.reading_passage_shares (shared_with_user_id);

alter table public.reading_passage_shares enable row level security;

-- RLS mở theo mô hình custom-auth (backend lọc theo token),
-- giống supabase-reading-passages.sql / supabase-dialogue-lessons.sql.
drop policy if exists "Client reads reading_passage_shares" on public.reading_passage_shares;
drop policy if exists "Client inserts reading_passage_shares" on public.reading_passage_shares;
drop policy if exists "Client deletes reading_passage_shares" on public.reading_passage_shares;

create policy "Client reads reading_passage_shares"
  on public.reading_passage_shares for select
  to anon, authenticated
  using (true);

create policy "Client inserts reading_passage_shares"
  on public.reading_passage_shares for insert
  to anon, authenticated
  with check (true);

create policy "Client deletes reading_passage_shares"
  on public.reading_passage_shares for delete
  to anon, authenticated
  using (true);

grant select, insert, delete on public.reading_passage_shares to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------

-- select id, title, is_public, jsonb_array_length(source_refs),
--        jsonb_array_length(sentences), created_at
-- from public.reading_passages order by created_at desc limit 20;

-- select * from public.reading_passage_shares limit 20;
