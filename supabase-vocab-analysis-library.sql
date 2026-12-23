-- ============================================================
-- THƯ VIỆN PHÂN TÍCH TỪ VỰNG ĐỘC LẬP
--
-- Chạy MỘT LẦN trong Supabase SQL Editor, sau
-- supabase-login-users.sql.
--
-- - vocab_analysis_folders: folder phân tích của từng user.
-- - vocab_analysis_sets: bài phân tích lưu sẵn lựa chọn từ nhiều bài
--   từ vựng, model AI, snapshot từ nguồn + kết quả phân tích (cấu tạo
--   từ + từ tương đồng) và thời điểm/model đã phân tích. Thuộc tối đa
--   một folder (xoá folder thì bài phân tích về "chưa xếp folder").
-- ============================================================

create table if not exists public.vocab_analysis_folders (
  id text primary key,
  user_id uuid not null references public.login_users(id) on delete cascade,
  name text not null,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists vocab_analysis_folders_user_idx
  on public.vocab_analysis_folders (user_id, created_at);

create table if not exists public.vocab_analysis_sets (
  id text primary key,
  user_id uuid not null references public.login_users(id) on delete cascade,
  folder_id text references public.vocab_analysis_folders(id) on delete set null,
  name text not null,
  model text not null default '',
  -- Cấu hình lựa chọn từ: [{ ownerId, lessonId, itemIds: number[] }]
  sources jsonb not null default '[]'::jsonb,
  -- Tên các bài nguồn tại thời điểm lưu lựa chọn: [{ ownerId, lessonId, lessonName }]
  source_refs jsonb not null default '[]'::jsonb,
  -- Snapshot từ đã chọn + kết quả AI:
  -- [{ hanzi, pinyin, meaning, analysis: { hanzi, parts, explanation, similar } | null }]
  entries jsonb not null default '[]'::jsonb,
  -- Từ vựng của các bài nguồn dùng làm ngữ cảnh ưu tiên từ tương đồng:
  -- [{ hanzi, pinyin, meaning }]
  context_words jsonb not null default '[]'::jsonb,
  generated_model text not null default '',
  generated_at timestamptz,
  created_at bigint not null,
  updated_at timestamptz not null default now()
);

create index if not exists vocab_analysis_sets_user_folder_idx
  on public.vocab_analysis_sets (user_id, folder_id, created_at);

alter table public.vocab_analysis_folders enable row level security;
alter table public.vocab_analysis_sets enable row level security;

drop policy if exists "Client reads vocab_analysis_folders" on public.vocab_analysis_folders;
drop policy if exists "Client inserts vocab_analysis_folders" on public.vocab_analysis_folders;
drop policy if exists "Client updates vocab_analysis_folders" on public.vocab_analysis_folders;
drop policy if exists "Client deletes vocab_analysis_folders" on public.vocab_analysis_folders;

create policy "Client reads vocab_analysis_folders"
  on public.vocab_analysis_folders for select
  to anon, authenticated
  using (true);

create policy "Client inserts vocab_analysis_folders"
  on public.vocab_analysis_folders for insert
  to anon, authenticated
  with check (true);

create policy "Client updates vocab_analysis_folders"
  on public.vocab_analysis_folders for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes vocab_analysis_folders"
  on public.vocab_analysis_folders for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.vocab_analysis_folders to anon, authenticated;

drop policy if exists "Client reads vocab_analysis_sets" on public.vocab_analysis_sets;
drop policy if exists "Client inserts vocab_analysis_sets" on public.vocab_analysis_sets;
drop policy if exists "Client updates vocab_analysis_sets" on public.vocab_analysis_sets;
drop policy if exists "Client deletes vocab_analysis_sets" on public.vocab_analysis_sets;

create policy "Client reads vocab_analysis_sets"
  on public.vocab_analysis_sets for select
  to anon, authenticated
  using (true);

create policy "Client inserts vocab_analysis_sets"
  on public.vocab_analysis_sets for insert
  to anon, authenticated
  with check (true);

create policy "Client updates vocab_analysis_sets"
  on public.vocab_analysis_sets for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Client deletes vocab_analysis_sets"
  on public.vocab_analysis_sets for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.vocab_analysis_sets to anon, authenticated;

-- Kiểm tra nhanh ----------------------------------------------
-- select id, name from public.vocab_analysis_folders order by created_at;
-- select id, name, model, jsonb_array_length(entries) as words, generated_at
-- from public.vocab_analysis_sets order by created_at;
