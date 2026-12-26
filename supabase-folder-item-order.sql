-- ============================================================
-- THỨ TỰ WIDGET TRONG FOLDER (sort_order + kéo thả)
--
-- Chạy MỘT LẦN trong Supabase SQL Editor, sau:
--   - supabase-lesson-folders.sql
--   - supabase-reading-passage-folders.sql
--
-- Mỗi bảng join có cột `sort_order` riêng (0 = hiển thị đầu):
--   - Bài học (lesson_folder_items) và đoạn văn
--     (reading_passage_folder_items) sắp xếp độc lập nhau.
--   - Mặc định backfill theo ngày tạo mới nhất trước:
--       lessons.created_at (bigint epoch ms) /
--       reading_passages.created_at (timestamptz).
--   - Kéo thả trong UI ghi đè sort_order; nút "Sắp xếp theo ngày tạo"
--     gọi API sắp lại theo created_at desc.
-- ============================================================

alter table public.lesson_folder_items
  add column if not exists sort_order integer not null default 0;

alter table public.reading_passage_folder_items
  add column if not exists sort_order integer not null default 0;

create index if not exists lesson_folder_items_folder_order_idx
  on public.lesson_folder_items (folder_id, sort_order);

create index if not exists reading_passage_folder_items_folder_order_idx
  on public.reading_passage_folder_items (folder_id, sort_order);

-- Backfill thứ tự hiện có theo ngày tạo mới nhất trước (chạy lại an toàn).
with ranked as (
  select
    i.user_id,
    i.lesson_owner_id,
    i.lesson_id,
    (row_number() over (
      partition by i.folder_id
      order by coalesce(l.created_at, 0) desc, i.added_at asc, i.lesson_id asc
    ) - 1)::integer as ord
  from public.lesson_folder_items i
  left join public.lessons l
    on l.user_id = i.lesson_owner_id
   and l.id = i.lesson_id
)
update public.lesson_folder_items i
set sort_order = ranked.ord
from ranked
where i.user_id = ranked.user_id
  and i.lesson_owner_id = ranked.lesson_owner_id
  and i.lesson_id = ranked.lesson_id;

with ranked as (
  select
    i.user_id,
    i.passage_id,
    (row_number() over (
      partition by i.folder_id
      order by p.created_at desc nulls last, i.added_at asc, i.passage_id asc
    ) - 1)::integer as ord
  from public.reading_passage_folder_items i
  left join public.reading_passages p
    on p.id = i.passage_id
)
update public.reading_passage_folder_items i
set sort_order = ranked.ord
from ranked
where i.user_id = ranked.user_id
  and i.passage_id = ranked.passage_id;

-- Kiểm tra nhanh ----------------------------------------------

-- select folder_id, lesson_owner_id, lesson_id, sort_order
-- from public.lesson_folder_items order by folder_id, sort_order limit 30;

-- select folder_id, passage_id, sort_order
-- from public.reading_passage_folder_items order by folder_id, sort_order limit 30;
