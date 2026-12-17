-- ============================================================
-- BÀI HỌC NGỮ PHÁP (grammar note lessons)
--
-- Chạy MỘT LẦN sau supabase-dialogue-lessons.sql trong Supabase SQL Editor.
-- Chạy lại nhiều lần vẫn an toàn (idempotent).
--
-- Thay đổi:
--   1. public.lessons thêm cột `note_doc` (document JSON GrammarDoc của editor CKEditor 5).
--   2. public.lessons thêm cột `note_text` (văn bản thuần, do SERVER sinh từ note_doc).
--   3. Mở rộng ràng buộc lessons_kind_check cho phép kind = 'note'.
--
-- Bài 'vocab' / 'dialogue' giữ nguyên: note_text = '', note_doc = doc rỗng.
-- Bài 'note': items = [] (rỗng), dialogue = null, nội dung nằm ở note_doc;
--   note_text là bản dẫn xuất (trích đoạn danh sách + fallback hiển thị).
-- Báo cáo admin đếm item_count từ jsonb_array_length(items) nên bài note ra 0.
-- ============================================================

-- 1. Cột nội dung ngữ pháp dạng văn bản thuần (server sinh) ------

alter table public.lessons
  add column if not exists note_text text not null default '';

-- 2. Cột document JSON của editor (CKEditor 5 chuyển HTML ↔ GrammarDoc) ---
--    Mặc định là document rỗng: một đoạn văn trống.

alter table public.lessons
  add column if not exists note_doc jsonb not null
  default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb;

-- 3. Cho phép thêm loại bài 'note' ------------------------------

alter table public.lessons
  drop constraint if exists lessons_kind_check;

alter table public.lessons
  add constraint lessons_kind_check
  check (kind in ('vocab', 'dialogue', 'note'));

-- Index lessons_kind_idx đã tạo ở supabase-dialogue-lessons.sql vẫn dùng được.
