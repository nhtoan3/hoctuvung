-- ============================================================
-- BÀI HỌC HỘI THOẠI (dialogue lessons)
--
-- Chạy MỘT LẦN sau supabase-login-users.sql trong Supabase SQL Editor.
--
-- Thay đổi:
--   1. public.lessons thêm `kind` ('vocab' | 'dialogue') + `dialogue` jsonb.
--   2. Bảng public.dialogue_attempts lưu lượt làm bài (phát âm / câu hỏi).
--
-- Bài 'vocab' giữ nguyên hành vi cũ: dialogue = null.
-- Với bài 'dialogue', cột `items` vẫn chứa danh sách từ vựng rút ra
-- (cùng cấu trúc VocabItem) nên báo cáo admin không cần sửa.
-- ============================================================

-- 1. Mở rộng bảng lessons ------------------------------------

alter table public.lessons
  add column if not exists kind text not null default 'vocab';

alter table public.lessons
  add column if not exists dialogue jsonb;

-- Chỉ cho phép 2 loại bài.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.lessons'::regclass
      and conname = 'lessons_kind_check'
  ) then
    alter table public.lessons
      add constraint lessons_kind_check check (kind in ('vocab', 'dialogue'));
  end if;
end;
$$;

create index if not exists lessons_kind_idx
  on public.lessons (kind);

-- 2. Bảng lượt làm bài ---------------------------------------

create table if not exists public.dialogue_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.login_users(id) on delete cascade,
  owner_id uuid not null references public.login_users(id) on delete cascade,
  lesson_id text not null,
  kind text not null check (kind in ('pronunciation', 'questions')),
  score numeric(5, 2),
  payload jsonb not null default '{}'::jsonb,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint dialogue_attempts_lesson_fkey
    foreign key (owner_id, lesson_id)
    references public.lessons (user_id, id) on delete cascade
);

create index if not exists dialogue_attempts_user_idx
  on public.dialogue_attempts (user_id, created_at desc);

create index if not exists dialogue_attempts_lesson_idx
  on public.dialogue_attempts (owner_id, lesson_id, created_at desc);

alter table public.dialogue_attempts enable row level security;

-- Thiết kế auth custom: anon key chỉ nằm ở backend và API kiểm tra token.
-- Giữ policy mở giống bảng lessons; backend luôn lọc theo user_id từ token.
drop policy if exists "Client reads dialogue_attempts" on public.dialogue_attempts;
drop policy if exists "Client inserts dialogue_attempts" on public.dialogue_attempts;
drop policy if exists "Client deletes dialogue_attempts" on public.dialogue_attempts;

create policy "Client reads dialogue_attempts"
  on public.dialogue_attempts for select
  to anon, authenticated
  using (true);

create policy "Client inserts dialogue_attempts"
  on public.dialogue_attempts for insert
  to anon, authenticated
  with check (true);

create policy "Client deletes dialogue_attempts"
  on public.dialogue_attempts for delete
  to anon, authenticated
  using (true);

grant select, insert, delete on public.dialogue_attempts to anon, authenticated;

-- 3. Kiểm tra nhanh ------------------------------------------

-- select kind, count(*) from public.lessons group by kind;
