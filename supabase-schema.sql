-- Chạy đoạn SQL này trong Supabase Dashboard -> SQL Editor -> New query
create table if not exists public.lessons (
  id text primary key,
  name text not null,
  created_at bigint not null,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.lessons enable row level security;

drop policy if exists "Allow public read/write on lessons" on public.lessons;
create policy "Allow public read/write on lessons"
  on public.lessons
  for all
  using (true)
  with check (true);
