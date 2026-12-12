-- ============================================================
-- QUIZ TỔNG HỢP — LƯỢT LÀM TỪ TẤT CẢ BÀI CỦA USER
--
-- Chạy MỘT LẦN trong Supabase SQL Editor (không phụ thuộc thứ tự
-- với các file reading/dialogue vì chỉ FK tới login_users).
--
-- Tạo bảng `quiz_attempts` lưu mỗi lượt quiz tổng hợp:
--   mode            'mcq' (trắc nghiệm) | 'ordering' (sắp xếp câu)
--   requested_count số câu user chọn (20 / 30 / 50)
--   questions       snapshot toàn bộ câu hỏi + đáp án chuẩn (jsonb,
--                   chỉ backend dùng để chấm và xem lại; lượt chưa nộp
--                   được trả cho client ở bản đã ẩn đáp án)
--   answers         câu trả lời của user theo thứ tự câu (null khi chưa nộp)
--   score           điểm phần trăm 0..100 (null khi chưa nộp)
--   detail          kết quả chấm {score,total,percent,results[],poolSize,model}
--   model           model Gemini thực tế khi có phần sắp xếp ('' nếu trắc nghiệm thuần)
-- Lượt quiz tự chứa snapshot, không FK tới lessons nên xem lại được cả
-- khi bài nguồn đã sửa/xoá (giống reading_passages sau bản extend).
-- ============================================================

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null
    references public.login_users(id) on delete cascade,
  mode text not null check (mode in ('mcq', 'ordering')),
  direction text not null default 'mix'
    check (direction in ('mix', 'hanzi-to-meaning', 'meaning-to-hanzi')),
  requested_count integer not null check (requested_count in (20, 30, 50)),
  questions jsonb not null default '[]'::jsonb,
  answers jsonb,
  score numeric(5, 2),
  detail jsonb not null default '{}'::jsonb,
  model text not null default '',
  created_at timestamptz not null default now(),
  submitted_at timestamptz
);

create index if not exists quiz_attempts_user_created_idx
  on public.quiz_attempts (user_id, created_at desc);

alter table public.quiz_attempts enable row level security;

-- RLS mở theo mô hình custom-auth (backend lọc theo user_id từ token),
-- giống dialogue_attempts / reading_passage_attempts.
drop policy if exists "Client reads quiz_attempts" on public.quiz_attempts;
drop policy if exists "Client inserts quiz_attempts" on public.quiz_attempts;
drop policy if exists "Client updates quiz_attempts" on public.quiz_attempts;
drop policy if exists "Client deletes quiz_attempts" on public.quiz_attempts;

create policy "Client reads quiz_attempts"
  on public.quiz_attempts for select
  to anon, authenticated
  using (true);

create policy "Client inserts quiz_attempts"
  on public.quiz_attempts for insert
  to anon, authenticated
  with check (true);

create policy "Client updates quiz_attempts"
  on public.quiz_attempts for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes quiz_attempts"
  on public.quiz_attempts for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.quiz_attempts to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------

-- select id, mode, requested_count, jsonb_array_length(questions) as question_count,
--        score, model, created_at, submitted_at
-- from public.quiz_attempts order by created_at desc limit 20;
