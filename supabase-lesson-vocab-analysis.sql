-- ============================================================
-- PHÂN TÍCH TỪ VỰNG THEO BÀI HỌC (tab 🔍 Phân tích)
--
-- Chạy MỘT LẦN trong Supabase SQL Editor, sau
-- supabase-login-users.sql.
--
-- - public.lesson_vocab_analysis: snapshot kết quả AI theo
--   (người phân tích, chủ bài, bài học):
--     entries: [{ itemId, hanzi, pinyin, meaning,
--                 analysis: { hanzi, radicals, parts, explanation, similar } | null }]
--     context_words: từ vựng của bài dùng ưu tiên "tương đồng" (nội bộ)
--     generated_model / generated_at: model + thời điểm lô gần nhất.
-- - Xoá bài học thì snapshot của mọi người với bài đó tự xoá (FK cascade).
-- - Bảng thư viện độc lập cũ (vocab_analysis_folders / vocab_analysis_sets)
--   không còn được dùng nữa; có thể xoá thủ công nếu trước đây đã chạy
--   supabase-vocab-analysis-library.sql.
-- ============================================================

create table if not exists public.lesson_vocab_analysis (
  user_id uuid not null references public.login_users(id) on delete cascade,
  lesson_owner_id uuid not null,
  lesson_id text not null,
  entries jsonb not null default '[]'::jsonb,
  context_words jsonb not null default '[]'::jsonb,
  generated_model text not null default '',
  generated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_owner_id, lesson_id),
  constraint lesson_vocab_analysis_lesson_fkey
    foreign key (lesson_owner_id, lesson_id)
    references public.lessons (user_id, id)
    on delete cascade
);

create index if not exists lesson_vocab_analysis_lesson_idx
  on public.lesson_vocab_analysis (lesson_owner_id, lesson_id);

alter table public.lesson_vocab_analysis enable row level security;

drop policy if exists "Client reads lesson_vocab_analysis" on public.lesson_vocab_analysis;
drop policy if exists "Client inserts lesson_vocab_analysis" on public.lesson_vocab_analysis;
drop policy if exists "Client updates lesson_vocab_analysis" on public.lesson_vocab_analysis;
drop policy if exists "Client deletes lesson_vocab_analysis" on public.lesson_vocab_analysis;

create policy "Client reads lesson_vocab_analysis"
  on public.lesson_vocab_analysis for select
  to anon, authenticated
  using (true);

create policy "Client inserts lesson_vocab_analysis"
  on public.lesson_vocab_analysis for insert
  to anon, authenticated
  with check (true);

create policy "Client updates lesson_vocab_analysis"
  on public.lesson_vocab_analysis for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes lesson_vocab_analysis"
  on public.lesson_vocab_analysis for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.lesson_vocab_analysis to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------
-- select user_id, lesson_owner_id, lesson_id, jsonb_array_length(entries) as words,
--        generated_model, generated_at, updated_at
-- from public.lesson_vocab_analysis order by updated_at desc;
