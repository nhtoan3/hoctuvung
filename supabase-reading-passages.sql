-- ============================================================
-- ĐOẠN VĂN LUYỆN ĐỌC (reading passages)
--
-- Chạy MỘT LẦN sau supabase-dialogue-lessons.sql trong Supabase SQL Editor.
--
-- Thay đổi:
--   1. Bảng public.reading_passages lưu các đoạn văn do AI sinh từ
--      một tập từ vựng của bài học.
--
-- Mỗi dòng thuộc về người tạo (`user_id`), tham chiếu bài nguồn qua
-- (`owner_id`, `lesson_id`) nên xoá bài học sẽ xoá các đoạn văn của bài đó.
-- ============================================================

create table if not exists public.reading_passages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.login_users(id) on delete cascade,
  owner_id uuid not null references public.login_users(id) on delete cascade,
  lesson_id text not null,
  title text not null default '',
  title_meaning text not null default '',
  source_words jsonb not null default '[]'::jsonb,
  sentences jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint reading_passages_lesson_fkey
    foreign key (owner_id, lesson_id)
    references public.lessons (user_id, id) on delete cascade
);

create index if not exists reading_passages_user_idx
  on public.reading_passages (user_id, created_at desc);

create index if not exists reading_passages_lesson_idx
  on public.reading_passages (owner_id, lesson_id, created_at desc);

alter table public.reading_passages enable row level security;

-- Thiết kế auth custom: anon key chỉ nằm ở backend và API kiểm tra token.
-- Giữ policy mở giống bảng lessons/dialogue_attempts; backend luôn lọc
-- theo user_id lấy từ token, không tin tham số client.
drop policy if exists "Client reads reading_passages" on public.reading_passages;
drop policy if exists "Client inserts reading_passages" on public.reading_passages;
drop policy if exists "Client deletes reading_passages" on public.reading_passages;

create policy "Client reads reading_passages"
  on public.reading_passages for select
  to anon, authenticated
  using (true);

create policy "Client inserts reading_passages"
  on public.reading_passages for insert
  to anon, authenticated
  with check (true);

create policy "Client deletes reading_passages"
  on public.reading_passages for delete
  to anon, authenticated
  using (true);

grant select, insert, delete on public.reading_passages to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------

-- select user_id, lesson_id, title, jsonb_array_length(sentences), created_at
-- from public.reading_passages order by created_at desc limit 20;
