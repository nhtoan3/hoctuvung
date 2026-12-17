-- ============================================================
-- THƯ VIỆN QUIZ TỔNG HỢP — FOLDER + BÀI QUIZ CHỌN DẠNG CÂU HỎI
--
-- Chạy MỘT LẦN trong Supabase SQL Editor, sau
-- supabase-login-users.sql và supabase-quiz-attempts.sql.
--
-- - quiz_folders: folder quiz của từng user (giống folder bài học).
-- - quiz_sets: bài quiz lưu sẵn cấu hình (tên, các dạng câu hỏi,
--   số câu 20/30/50, model AI); thuộc tối đa một folder quiz
--   (xoá folder thì bài quiz về "chưa xếp folder", không bị xoá).
-- - Mở rộng quiz_attempts:
--     mode nhận thêm 'translation' | 'reading' | 'mixed'
--     quiz_set_id / quiz_set_name: bài quiz nguồn của lượt
--     reading_passage: snapshot đoạn văn đọc hiểu của lượt
-- ============================================================

create table if not exists public.quiz_folders (
  id text primary key,
  user_id uuid not null references public.login_users(id) on delete cascade,
  name text not null,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists quiz_folders_user_idx
  on public.quiz_folders (user_id, created_at);

create table if not exists public.quiz_sets (
  id text primary key,
  user_id uuid not null references public.login_users(id) on delete cascade,
  folder_id text references public.quiz_folders(id) on delete set null,
  name text not null,
  types jsonb not null default '["mcq"]'::jsonb,
  question_count integer not null default 20 check (question_count in (20, 30, 50)),
  model text not null default '',
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists quiz_sets_user_folder_idx
  on public.quiz_sets (user_id, folder_id, created_at);

alter table public.quiz_attempts
  add column if not exists quiz_set_id text references public.quiz_sets(id) on delete set null;

alter table public.quiz_attempts
  add column if not exists quiz_set_name text not null default '';

alter table public.quiz_attempts
  add column if not exists reading_passage jsonb;

alter table public.quiz_attempts drop constraint if exists quiz_attempts_mode_check;
alter table public.quiz_attempts
  add constraint quiz_attempts_mode_check
  check (mode in ('mcq', 'ordering', 'translation', 'reading', 'mixed'));

alter table public.quiz_folders enable row level security;
alter table public.quiz_sets enable row level security;

drop policy if exists "Client reads quiz_folders" on public.quiz_folders;
drop policy if exists "Client inserts quiz_folders" on public.quiz_folders;
drop policy if exists "Client updates quiz_folders" on public.quiz_folders;
drop policy if exists "Client deletes quiz_folders" on public.quiz_folders;

create policy "Client reads quiz_folders"
  on public.quiz_folders for select
  to anon, authenticated
  using (true);

create policy "Client inserts quiz_folders"
  on public.quiz_folders for insert
  to anon, authenticated
  with check (true);

create policy "Client updates quiz_folders"
  on public.quiz_folders for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes quiz_folders"
  on public.quiz_folders for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.quiz_folders to anon, authenticated;

drop policy if exists "Client reads quiz_sets" on public.quiz_sets;
drop policy if exists "Client inserts quiz_sets" on public.quiz_sets;
drop policy if exists "Client updates quiz_sets" on public.quiz_sets;
drop policy if exists "Client deletes quiz_sets" on public.quiz_sets;

create policy "Client reads quiz_sets"
  on public.quiz_sets for select
  to anon, authenticated
  using (true);

create policy "Client inserts quiz_sets"
  on public.quiz_sets for insert
  to anon, authenticated
  with check (true);

create policy "Client updates quiz_sets"
  on public.quiz_sets for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes quiz_sets"
  on public.quiz_sets for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.quiz_sets to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------
-- select id, name from public.quiz_folders order by created_at;
-- select id, name, types, question_count, folder_id from public.quiz_sets order by created_at;
