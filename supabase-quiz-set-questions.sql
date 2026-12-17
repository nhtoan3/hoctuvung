-- ============================================================
-- QUIZ TỔNG HỢP — LƯU SẴN BỘ CÂU HỎI ĐÃ SOẠN TRONG BẢNG quiz_sets
--
-- Chạy MỘT LẦN trong Supabase SQL Editor, sau
-- supabase-login-users.sql, supabase-quiz-attempts.sql,
-- supabase-quiz-library.sql.
--
-- - questions: snapshot toàn bộ câu hỏi đã sinh (kể cả đáp án chuẩn)
--   để lần sau bấm vào bài quiz chỉ tạo lượt làm mới, không gọi AI
--   soạn lại câu hỏi.
-- - reading_passage: snapshot đoạn văn đọc hiểu của bài quiz (nếu có).
-- - generated_model: model AI thực tế đã dùng để soạn câu hỏi.
-- - generated_at: thời điểm soạn xong bộ câu hỏi.
-- - pool_size: số từ vựng khác nhau trong kho tại lúc soạn.
-- ============================================================

alter table public.quiz_sets
  add column if not exists questions jsonb not null default '[]'::jsonb;

alter table public.quiz_sets
  add column if not exists reading_passage jsonb;

alter table public.quiz_sets
  add column if not exists generated_model text not null default '';

alter table public.quiz_sets
  add column if not exists generated_at timestamptz;

alter table public.quiz_sets
  add column if not exists pool_size integer not null default 0;

-- Kiểm tra nhanh ----------------------------------------------
-- select id, name, jsonb_array_length(questions) as so_cau, generated_model, generated_at
-- from public.quiz_sets order by created_at;
