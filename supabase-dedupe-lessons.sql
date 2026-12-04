-- ============================================================
-- DỌN BÀI HỌC BỊ TRÙNG
--
-- Nguyên nhân: trước khi sửa, mỗi lần đăng nhập app lại hỏi nhập
-- dữ liệu cũ và tạo bài với id mới (legacy-...), nên sinh nhiều bản
-- trùng tên.
--
-- Chạy trong Supabase Dashboard -> SQL Editor.
-- Nên chạy PHẦN 1 trước để xem sẽ xoá gì.
-- ============================================================


-- ============================================================
-- PHẦN 1 — XEM TRƯỚC (không thay đổi dữ liệu)
-- ============================================================

select
  coalesce(u.username, '(không rõ)') as nguoi_dung,
  l.name,
  count(*) as so_ban,
  jsonb_agg(
    jsonb_build_object('id', l.id, 'created_at', l.created_at)
    order by l.created_at
  ) as cac_ban
from public.lessons l
left join public.login_users u on u.id = l.user_id
group by u.username, l.user_id, l.name
having count(*) > 1
order by count(*) desc, l.name;


-- ============================================================
-- PHẦN 2 — XOÁ BẢN TRÙNG
--
-- Quy tắc giữ lại:
--   1. Ưu tiên bài KHÔNG phải bản nhập tự động (id không bắt đầu legacy-)
--   2. Nhiều từ vựng nhất
--   3. Tạo sớm nhất
--   4. id nhỏ nhất (ổn định)
--
-- Bài bị xoá là các bản cùng tên trong cùng một tài khoản.
-- Nếu bạn cố ý có 2 bài khác nội dung nhưng trùng tên, hãy đổi tên
-- một bài trước khi chạy.
-- ============================================================

begin;

delete from public.lessons l
using (
  select
    ctid,
    row_number() over (
      partition by user_id, lower(trim(name))
      order by
        (id like 'legacy-%') asc,
        (
          case
            when jsonb_typeof(items) = 'array' then jsonb_array_length(items)
            else 0
          end
        ) desc,
        created_at asc,
        id asc
    ) as rn
  from public.lessons
) ranked
where l.ctid = ranked.ctid
  and ranked.rn > 1;

commit;


-- ============================================================
-- PHẦN 3 — KIỂM TRA SAU KHI XOÁ
-- ============================================================

select count(*) as tong_bai_hoc from public.lessons;

select
  coalesce(u.username, '(không rõ)') as nguoi_dung,
  l.name,
  count(*) as so_ban
from public.lessons l
left join public.login_users u on u.id = l.user_id
group by u.username, l.user_id, l.name
having count(*) > 1;
-- Kỳ vọng: không còn dòng nào.
