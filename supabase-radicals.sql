-- ============================================================
-- BẢNG BỘ THỦ — chạy 1 lần trong Supabase SQL Editor
--
-- Tạo public.radicals (Bộ thủ / Biến thể / Tên Hán Việt / Ý nghĩa),
-- nạp sẵn 214 bộ thủ Kangxi, và các RPC chỉ admin được ghi.
-- Chạy file này sau supabase-login-users.sql. Chạy lại vẫn an toàn.
-- ============================================================

begin;

create extension if not exists pgcrypto;

create table if not exists public.radicals (
  id uuid primary key default gen_random_uuid(),
  radical text not null,
  variants text not null default '',
  name text not null,
  meaning text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists radicals_radical_key
  on public.radicals (radical);

alter table public.radicals enable row level security;

drop policy if exists "Public reads radicals" on public.radicals;
create policy "Public reads radicals"
  on public.radicals for select
  to anon, authenticated
  using (true);

grant select on public.radicals to anon, authenticated;

-- ------------------------------------------------------------
-- RPC: thêm mới / cập nhật một bộ thủ (chỉ admin đang hoạt động)
-- ------------------------------------------------------------
create or replace function public.radical_upsert(
  p_user_id uuid,
  p_id uuid,
  p_radical text,
  p_variants text,
  p_name text,
  p_meaning text
)
returns table (
  id uuid,
  radical text,
  variants text,
  name text,
  meaning text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_radical text := trim(coalesce(p_radical, ''));
  v_variants text := trim(coalesce(p_variants, ''));
  v_name text := trim(coalesce(p_name, ''));
  v_meaning text := trim(coalesce(p_meaning, ''));
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if v_radical = '' then
    raise exception 'Bộ thủ không được để trống.';
  end if;
  if v_name = '' then
    raise exception 'Tên Hán Việt không được để trống.';
  end if;

  if p_id is not null then
    update public.radicals r
      set radical = v_radical,
          variants = v_variants,
          name = v_name,
          meaning = v_meaning,
          updated_at = now()
      where r.id = p_id
      returning r.id into v_id;

    if v_id is null then
      raise exception 'Không tìm thấy bộ thủ cần sửa.';
    end if;
  else
    update public.radicals r
      set variants = v_variants,
          name = v_name,
          meaning = v_meaning,
          updated_at = now()
      where r.radical = v_radical
      returning r.id into v_id;

    if v_id is null then
      insert into public.radicals (radical, variants, name, meaning)
        values (v_radical, v_variants, v_name, v_meaning)
        returning id into v_id;
    end if;
  end if;

  return query
    select r.id, r.radical, r.variants, r.name, r.meaning
    from public.radicals r
    where r.id = v_id;
end;
$$;

-- ------------------------------------------------------------
-- RPC: xóa một bộ thủ
-- ------------------------------------------------------------
create or replace function public.radical_delete(
  p_user_id uuid,
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted boolean := false;
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  delete from public.radicals r where r.id = p_id;
  if found then
    v_deleted := true;
  end if;
  return v_deleted;
end;
$$;

-- ------------------------------------------------------------
-- RPC: xóa nhiều bộ thủ (dùng cho checkbox chọn nhiều)
-- ------------------------------------------------------------
create or replace function public.radical_delete_many(
  p_user_id uuid,
  p_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_ids is null or array_length(p_ids, 1) is null then
    return 0;
  end if;

  delete from public.radicals r where r.id = any(p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ------------------------------------------------------------
-- RPC: import hàng loạt (trùng bộ thủ thì cập nhật)
-- ------------------------------------------------------------
create or replace function public.radical_import(
  p_user_id uuid,
  p_rows jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_count integer := 0;
  v_radical text;
  v_name text;
begin
  if not exists (
    select 1 from public.login_users u
    where u.id = p_user_id and u.role = 'admin' and u.is_active
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Danh sách bộ thủ không hợp lệ.';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_radical := trim(coalesce(v_row ->> 'radical', ''));
    if v_radical = '' then
      continue;
    end if;

    v_name := trim(coalesce(v_row ->> 'name', ''));
    if v_name = '' then
      v_name := v_radical;
    end if;

    insert into public.radicals (radical, variants, name, meaning)
      values (
        v_radical,
        trim(coalesce(v_row ->> 'variants', '')),
        v_name,
        trim(coalesce(v_row ->> 'meaning', ''))
      )
      on conflict (radical) do update
        set variants = excluded.variants,
            name = excluded.name,
            meaning = excluded.meaning,
            updated_at = now();

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.radical_upsert(uuid, uuid, text, text, text, text) from public;
revoke all on function public.radical_delete(uuid, uuid) from public;
revoke all on function public.radical_delete_many(uuid, uuid[]) from public;
revoke all on function public.radical_import(uuid, jsonb) from public;
grant execute on function public.radical_upsert(uuid, uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.radical_delete(uuid, uuid) to anon, authenticated;
grant execute on function public.radical_delete_many(uuid, uuid[]) to anon, authenticated;
grant execute on function public.radical_import(uuid, jsonb) to anon, authenticated;

-- ------------------------------------------------------------
-- Dữ liệu mẫu: 214 bộ thủ Kangxi
-- ------------------------------------------------------------
insert into public.radicals (radical, variants, name, meaning) values
  ('一', '', 'nhất', 'một'),
  ('丨', '', 'cổn', 'nét sổ'),
  ('丶', '', 'chủ', 'điểm, chấm'),
  ('丿', '', 'phiệt', 'nét phẩy'),
  ('乙', '乚,乛', 'ất', 'can Ất, nét cong'),
  ('亅', '', 'quyết', 'nét móc'),
  ('二', '', 'nhị', 'hai'),
  ('亠', '', 'đầu', 'nắp, đầu'),
  ('人', '亻', 'nhân', 'người'),
  ('儿', '兀', 'nhi', 'con, trẻ'),
  ('入', '', 'nhập', 'vào'),
  ('八', '丷', 'bát', 'tám'),
  ('冂', '', 'quynh', 'khung ngoài'),
  ('冖', '', 'mịch', 'trùm, che'),
  ('冫', '⺀', 'băng', 'băng, lạnh'),
  ('几', '', 'kỷ', 'ghế nhỏ'),
  ('凵', '', 'khảm', 'hố, chứa'),
  ('刀', '刂,刁,⺈', 'đao', 'dao'),
  ('力', '', 'lực', 'sức'),
  ('勹', '', 'bao', 'bọc'),
  ('匕', '', 'chủy', 'cái thìa'),
  ('匚', '', 'phương', 'hộp'),
  ('匸', '', 'hệ', 'che giấu'),
  ('十', '', 'thập', 'mười'),
  ('卜', '⺊', 'bốc', 'bói'),
  ('卩', '㔾', 'tiết', 'đốt tre'),
  ('厂', '', 'hán', 'sườn núi'),
  ('厶', '', 'khư', 'riêng tư'),
  ('又', '', 'hựu', 'lại, tay'),
  ('口', '', 'khẩu', 'miệng'),
  ('囗', '', 'vi', 'vây quanh'),
  ('土', '', 'thổ', 'đất'),
  ('士', '', 'sĩ', 'kẻ sĩ'),
  ('夂', '', 'chi', 'đi chậm'),
  ('夊', '', 'tuy', 'đi chậm'),
  ('夕', '', 'tịch', 'chiều tối'),
  ('大', '', 'đại', 'lớn'),
  ('女', '', 'nữ', 'phụ nữ'),
  ('子', '孑', 'tử', 'con'),
  ('宀', '', 'miên', 'mái nhà'),
  ('寸', '', 'thốn', 'tấc'),
  ('小', '⺌,⺍', 'tiểu', 'nhỏ'),
  ('尢', '尣', 'uông', 'yếu, què'),
  ('尸', '', 'thi', 'thây, xác'),
  ('屮', '', 'triệt', 'mầm cây'),
  ('山', '', 'sơn', 'núi'),
  ('巛', '川', 'xuyên', 'sông'),
  ('工', '', 'công', 'thợ, việc'),
  ('己', '巳', 'kỷ', 'mình'),
  ('巾', '', 'cân', 'khăn'),
  ('干', '', 'can', 'khô, can thiệp'),
  ('幺', '', 'yêu', 'nhỏ'),
  ('广', '', 'nghiễm', 'mái nhà'),
  ('廴', '', 'dẫn', 'bước dài'),
  ('廾', '', 'củng', 'chắp tay'),
  ('弋', '', 'dặc', 'bắn chim'),
  ('弓', '', 'cung', 'cái cung'),
  ('彐', '彑', 'ký', 'đầu heo'),
  ('彡', '', 'sam', 'lông, tóc'),
  ('彳', '', 'xích', 'bước nhỏ'),
  ('心', '忄,㣺,⺗', 'tâm', 'tim, lòng'),
  ('戈', '', 'qua', 'giáo'),
  ('戶', '户', 'hộ', 'cửa'),
  ('手', '扌', 'thủ', 'tay'),
  ('支', '', 'chi', 'cành'),
  ('攴', '攵', 'phộc', 'đánh'),
  ('文', '', 'văn', 'văn vẻ'),
  ('斗', '', 'đẩu', 'cái đấu'),
  ('斤', '', 'cân', 'cái rìu'),
  ('方', '', 'phương', 'vuông'),
  ('无', '旡', 'vô', 'không'),
  ('日', '', 'nhật', 'mặt trời'),
  ('曰', '', 'viết', 'nói'),
  ('月', '', 'nguyệt', 'mặt trăng'),
  ('木', '', 'mộc', 'gỗ'),
  ('欠', '', 'khiếm', 'thiếu'),
  ('止', '', 'chỉ', 'dừng'),
  ('歹', '歺', 'ngạt', 'xấu, chết'),
  ('殳', '', 'thù', 'binh khí'),
  ('毋', '母', 'vô', 'chớ, đừng'),
  ('比', '', 'tỷ', 'so sánh'),
  ('毛', '', 'mao', 'lông'),
  ('氏', '民', 'thị', 'họ'),
  ('气', '', 'khí', 'hơi'),
  ('水', '氵,氺', 'thủy', 'nước'),
  ('火', '灬,炏', 'hỏa', 'lửa'),
  ('爪', '爫', 'trảo', 'móng vuốt'),
  ('父', '', 'phụ', 'cha'),
  ('爻', '', 'hào', 'hào'),
  ('爿', '丬', 'tường', 'mảnh gỗ'),
  ('片', '', 'phiến', 'miếng'),
  ('牙', '', 'nha', 'răng'),
  ('牛', '牜', 'ngưu', 'trâu bò'),
  ('犬', '犭', 'khuyển', 'chó'),
  ('玄', '', 'huyền', 'đen'),
  ('玉', '王,玊', 'ngọc', 'ngọc'),
  ('瓜', '', 'qua', 'dưa'),
  ('瓦', '', 'ngõa', 'ngói'),
  ('甘', '', 'cam', 'ngọt'),
  ('生', '', 'sinh', 'sống'),
  ('用', '', 'dụng', 'dùng'),
  ('田', '', 'điền', 'ruộng'),
  ('疋', '⺪', 'thất', 'chân'),
  ('疒', '', 'nạch', 'bệnh'),
  ('癶', '', 'bát', 'bước'),
  ('白', '', 'bạch', 'trắng'),
  ('皮', '', 'bì', 'da'),
  ('皿', '', 'mãnh', 'bát đĩa'),
  ('目', '', 'mục', 'mắt'),
  ('矛', '', 'mâu', 'giáo'),
  ('矢', '', 'thỉ', 'mũi tên'),
  ('石', '', 'thạch', 'đá'),
  ('示', '礻', 'thị', 'thần, chỉ bảo'),
  ('禸', '', 'nhựu', 'chân thú'),
  ('禾', '', 'hòa', 'lúa'),
  ('穴', '', 'huyệt', 'hang'),
  ('立', '', 'lập', 'đứng'),
  ('竹', '⺮', 'trúc', 'tre'),
  ('米', '', 'mễ', 'gạo'),
  ('糸', '纟,糹', 'mịch', 'tơ'),
  ('缶', '', 'phẫu', 'đồ sành'),
  ('网', '罒,罓,⺳', 'võng', 'lưới'),
  ('羊', '⺶,羋', 'dương', 'dê'),
  ('羽', '', 'vũ', 'lông vũ'),
  ('老', '耂', 'lão', 'già'),
  ('而', '', 'nhi', 'mà'),
  ('耒', '', 'lỗi', 'cày'),
  ('耳', '', 'nhĩ', 'tai'),
  ('聿', '肀', 'duật', 'bút'),
  ('肉', '⺼', 'nhục', 'thịt'),
  ('臣', '', 'thần', 'bề tôi'),
  ('自', '', 'tự', 'tự mình'),
  ('至', '', 'chí', 'đến'),
  ('臼', '', 'cữu', 'cối'),
  ('舌', '', 'thiệt', 'lưỡi'),
  ('舛', '', 'suyễn', 'sai lệch'),
  ('舟', '', 'chu', 'thuyền'),
  ('艮', '', 'cấn', 'quẻ Cấn'),
  ('色', '', 'sắc', 'màu'),
  ('艸', '艹', 'thảo', 'cỏ'),
  ('虍', '虎', 'hô', 'hổ'),
  ('虫', '', 'trùng', 'sâu'),
  ('血', '', 'huyết', 'máu'),
  ('行', '', 'hành', 'đi'),
  ('衣', '衤', 'y', 'áo'),
  ('襾', '覀,西', 'á', 'che'),
  ('見', '见', 'kiến', 'thấy'),
  ('角', '', 'giác', 'sừng'),
  ('言', '讠,訁', 'ngôn', 'nói'),
  ('谷', '', 'cốc', 'hang, lúa'),
  ('豆', '', 'đậu', 'đậu'),
  ('豕', '', 'thỉ', 'lợn'),
  ('豸', '', 'trãi', 'loài thú'),
  ('貝', '贝', 'bối', 'vỏ sò, tiền'),
  ('赤', '', 'xích', 'đỏ'),
  ('走', '', 'tẩu', 'chạy'),
  ('足', '⻊', 'túc', 'chân'),
  ('身', '', 'thân', 'thân thể'),
  ('車', '车', 'xa', 'xe'),
  ('辛', '', 'tân', 'cay'),
  ('辰', '', 'thìn', 'chi Thìn'),
  ('辵', '辶', 'sước', 'bước đi'),
  ('邑', '阝', 'ấp', 'làng, thành'),
  ('酉', '', 'dậu', 'chi Dậu'),
  ('釆', '', 'biện', 'phân biệt'),
  ('里', '', 'lý', 'dặm, làng'),
  ('金', '钅,釒', 'kim', 'vàng'),
  ('長', '长,镸', 'trường', 'dài'),
  ('門', '门', 'môn', 'cửa'),
  ('阜', '阝', 'phụ', 'gò đất'),
  ('隶', '', 'lệ', 'nô lệ'),
  ('隹', '', 'chuy', 'chim đuôi ngắn'),
  ('雨', '', 'vũ', 'mưa'),
  ('靑', '青,龶', 'thanh', 'xanh'),
  ('非', '', 'phi', 'không phải'),
  ('面', '靣', 'diện', 'mặt'),
  ('革', '', 'cách', 'da thuộc'),
  ('韋', '韦', 'vi', 'da thuộc'),
  ('韭', '', 'cửu', 'hẹ'),
  ('音', '', 'âm', 'âm thanh'),
  ('頁', '页', 'hiệt', 'đầu, trang'),
  ('風', '风', 'phong', 'gió'),
  ('飛', '飞', 'phi', 'bay'),
  ('食', '饣,飠', 'thực', 'ăn'),
  ('首', '', 'thủ', 'đầu'),
  ('香', '', 'hương', 'thơm'),
  ('馬', '马', 'mã', 'ngựa'),
  ('骨', '', 'cốt', 'xương'),
  ('高', '', 'cao', 'cao'),
  ('髟', '', 'bưu', 'tóc'),
  ('鬥', '', 'đấu', 'đánh nhau'),
  ('鬯', '', 'sưởng', 'rượu tế'),
  ('鬲', '', 'cách', 'cái nồi'),
  ('鬼', '', 'quỷ', 'ma'),
  ('魚', '鱼', 'ngư', 'cá'),
  ('鳥', '鸟', 'điểu', 'chim'),
  ('鹵', '卤', 'lỗ', 'đất mặn'),
  ('鹿', '', 'lộc', 'hươu'),
  ('麥', '麦', 'mạch', 'lúa mạch'),
  ('麻', '', 'ma', 'gai'),
  ('黃', '黄', 'hoàng', 'vàng'),
  ('黍', '', 'thử', 'kê'),
  ('黑', '黒', 'hắc', 'đen'),
  ('黹', '', 'chỉ', 'thêu'),
  ('黽', '黾', 'mãnh', 'ếch'),
  ('鼎', '', 'đỉnh', 'cái đỉnh'),
  ('鼓', '', 'cổ', 'trống'),
  ('鼠', '', 'thử', 'chuột'),
  ('鼻', '', 'tị', 'mũi'),
  ('齊', '齐', 'tề', 'đều'),
  ('齒', '齿', 'xỉ', 'răng'),
  ('龍', '龙', 'long', 'rồng'),
  ('龜', '龟', 'quy', 'rùa'),
  ('龠', '', 'dược', 'sáo')
on conflict (radical) do nothing;

commit;

-- Kiểm tra sau khi chạy:
--   select count(*) from public.radicals;  -- ~214
--   select * from public.radicals order by radical limit 20;
