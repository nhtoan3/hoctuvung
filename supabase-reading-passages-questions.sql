-- ============================================================
-- LUYỆN ĐỌC ĐOẠN VĂN — CÂU HỎI KIỂM TRA + LƯỢT LÀM
--
-- Chạy MỘT LẦN sau supabase-reading-passages-extend.sql
-- trong Supabase SQL Editor.
--
-- Thay đổi:
--   1. Thêm cột `questions` jsonb vào reading_passages:
--      5 câu hỏi kiểm tra hiểu đoạn văn sinh kèm khi tạo đoạn
--      [{question, answer}] (answer là đáp án chuẩn để AI chấm).
--   2. Bảng `reading_passage_attempts` lưu lượt trả lời của user
--      kèm kết quả AI chấm (theo kiểu `dialogue_attempts`):
--      answers jsonb (mảng câu trả lời), detail jsonb (kết quả chấm
--      {score, total, percent, results[], model}), score = percent.
-- ============================================================

-- 1. Cột câu hỏi trên đoạn văn --------------------------------
alter table public.reading_passages
  add column if not exists questions jsonb not null default '[]'::jsonb;

-- Đoạn văn cũ chưa có câu hỏi: giữ mảng rỗng, UI chỉ hiện phần
-- làm bài khi questions có dữ liệu. Tạo đoạn văn mới sẽ sinh đủ 5 câu.

-- 2. Bảng lượt làm bài ---------------------------------------
create table if not exists public.reading_passage_attempts (
  id uuid primary key default gen_random_uuid(),
  passage_id uuid not null
    references public.reading_passages(id) on delete cascade,
  user_id uuid not null
    references public.login_users(id) on delete cascade,
  score numeric(5, 2),
  answers jsonb not null default '[]'::jsonb,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists reading_passage_attempts_user_idx
  on public.reading_passage_attempts (user_id, created_at desc);

create index if not exists reading_passage_attempts_passage_idx
  on public.reading_passage_attempts (passage_id, created_at desc);

alter table public.reading_passage_attempts enable row level security;

-- RLS mở theo mô hình custom-auth (backend lọc theo token),
-- giống reading_passages / reading_passage_shares.
drop policy if exists "Client reads reading_passage_attempts" on public.reading_passage_attempts;
drop policy if exists "Client inserts reading_passage_attempts" on public.reading_passage_attempts;
drop policy if exists "Client deletes reading_passage_attempts" on public.reading_passage_attempts;

create policy "Client reads reading_passage_attempts"
  on public.reading_passage_attempts for select
  to anon, authenticated
  using (true);

create policy "Client inserts reading_passage_attempts"
  on public.reading_passage_attempts for insert
  to anon, authenticated
  with check (true);

create policy "Client deletes reading_passage_attempts"
  on public.reading_passage_attempts for delete
  to anon, authenticated
  using (true);

grant select, insert, delete on public.reading_passage_attempts to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------

-- select id, title, jsonb_array_length(questions) as question_count
-- from public.reading_passages order by created_at desc limit 20;

-- select passage_id, user_id, score, created_at
-- from public.reading_passage_attempts order by created_at desc limit 20;
