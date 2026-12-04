# Plan: Đăng nhập, phân quyền và báo cáo admin

> Trạng thái: **Phase 2–4 đã code xong với auth tự quản lý (`login_users`) + dashboard báo cáo admin. Phase 5 (QA/deploy) chưa làm.**
> Cập nhật lần cuối: 2026-12-04.
>
> **Pivot 2026-12-04:** bỏ Supabase Auth, chuyển sang bảng `public.login_users`
> + RPC `login_user` / `register_user` (bcrypt trong Postgres). Lý do: không phụ thuộc
> `auth.users`, không cần Google OAuth. Hệ quả: `auth.uid()` không còn, RLS của
> `lessons` mở cho anon key — chỉ phù hợp project cá nhân.
> File schema chuẩn bây giờ là `supabase-login-users.sql`; các mục "Supabase Auth",
> "Google OAuth", `profiles`, `is_admin()` bên dưới là thiết kế cũ, giữ để tham khảo.
>
> **Pivot 2026-12-04 (backend):** tách thành monorepo `frontend/` (React + Vite) và
> `backend/` (Node.js + Express + TypeScript). Backend giữ Supabase URL/key, gọi RPC,
> cấp token HMAC cho frontend. Deploy bằng `render.yaml` (2 service: API + static site).

## 1. Mục tiêu

- Đăng nhập bằng **Google OAuth** và **email/password** qua Supabase Auth.
- Bài học từ vựng được tạo và lưu **theo từng user**.
- **Khách** (chưa đăng nhập) chỉ xem được các bài được chia sẻ **public**.
- **Admin** có dashboard báo cáo: user nào tạo bao nhiêu bài, ngày/tháng nào, bài gì.
- Backend Express giữ toàn bộ truy cập Supabase; frontend chỉ gọi API nội bộ.

## 2. Quyết định đã chốt

| Vấn đề | Quyết định |
|---|---|
| Bắt buộc đăng nhập để tạo/sửa bài | Có |
| Khách | Chỉ đọc bài `is_public = true` |
| Khách dùng Flashcard/Quiz/Bút thuận | Có, nhưng **không lưu tiến độ** |
| Admin xem nội dung từ vựng của user khác | Không — chỉ metadata báo cáo |
| Nguồn xác thực | `public.login_users` + token HMAC do backend cấp |
| Nguồn dữ liệu khi đã đăng nhập | Supabase là nguồn duy nhất, **không cache bài học trong localStorage** |
| Khóa bài học | Composite `(user_id, id)` |
| Múi giờ báo cáo | `Asia/Ho_Chi_Minh` |

## 3. Ma trận quyền

| Chức năng | Khách (anon) | User | Admin |
|---|---|---|---|
| Xem bài public | ✅ | ✅ | ✅ |
| Xem bài riêng của mình | ❌ | ✅ | ✅ |
| Tạo / sửa / xóa bài | ❌ | ✅ bài của mình | ✅ bài của mình |
| Import Excel/Word/backup | ❌ | ✅ | ✅ |
| Đổi trạng thái học | ❌ (không lưu) | ✅ | ✅ |
| Chia sẻ bài public | ❌ | ✅ | ✅ |
| Xem báo cáo tổng hợp | ❌ | ❌ | ✅ |
| Xem nội dung từ vựng của user khác | ❌ | ❌ | ❌ |

## 4. Kiến trúc & mô hình dữ liệu

### 4.0. Monorepo

- `frontend/` — React 19 + Vite, gọi API qua `src/utils/apiClient.ts`, không chứa Supabase key.
- `backend/` — Express + TypeScript, giữ `SUPABASE_URL` / `SUPABASE_ANON_KEY`, gọi RPC, ký token HMAC.
- `render.yaml` — Render Blueprint: `tuvung-api` (Node) + `tuvung-web` (static `dist`).
- Dev: Vite proxy `/api` → `http://localhost:4000`.

### 4.1. Bảng `profiles`

- `id uuid` — khóa ngoại `auth.users(id)`, cascade delete.
- `email`, `full_name`, `role` (`user` / `admin`), `created_at`.
- Trigger `on_auth_user_created` tự tạo profile khi đăng ký.
- Hàm `is_admin()` — `security definer`, đọc `profiles.role`, dùng cho RLS và RPC.

### 4.2. Bảng `lessons`

- Khóa chính `(user_id, id)`.
- `user_id uuid` — chủ sở hữu.
- `is_public boolean default false`.
- Giữ nguyên `name`, `created_at` (bigint ms), `items` (jsonb), `updated_at`.

### 4.3. RLS

- `anon` + `authenticated`: `select` khi `is_public = true`.
- `authenticated`: `select/insert/update/delete` khi `auth.uid() = user_id`.
- Không cấp policy admin đọc toàn bộ `lessons`.
- Admin lấy metadata qua RPC `security definer`, có guard `is_admin()`.

### 4.4. RPC báo cáo

| RPC | Trả về |
|---|---|
| `admin_overview()` | Tổng user, tổng bài, bài public, bài tạo trong tháng |
| `admin_lesson_stats(p_from, p_to, p_period)` | Số bài + số user theo ngày/tuần/tháng |
| `admin_lesson_report(p_from, p_to, p_limit, p_offset)` | Email user, tên bài, ngày tạo, public/private, số từ |

Tất cả RPC: `security definer`, `revoke` khỏi `public`/`anon`, chỉ `grant` cho `authenticated`, bên trong kiểm tra `is_admin()`.

## 5. Thay đổi database

### Đã làm (Phase 1)

- [x] Viết lại `supabase-schema.sql` cho Supabase mới.
- [x] Thêm `supabase-migration-auth.sql` cho project đã có bảng `lessons` cũ.
- [x] `SupabaseModal.tsx` import schema bằng `?raw` để SQL trong app không lệch file.
- [x] Cập nhật `AGENTS.md`.
- [x] Parse cú pháp SQL bằng `pglast`.
- [x] `npm run build` thành công.
- [ ] Chạy migration trên Supabase staging và test RLS bằng 2 tài khoản thật.

### Cách áp dụng

**Supabase mới:**

1. Chạy toàn bộ `supabase-schema.sql` trong SQL Editor.
2. Đăng ký tài khoản admin.
3. Cấp quyền:
   ```sql
   update public.profiles
   set role = 'admin'
   where email = 'admin@example.com';
   ```

**Supabase đã có bảng `lessons` cũ:**

1. Backup dữ liệu.
2. Chạy `supabase-migration-auth.sql`.
3. Nếu báo còn `user_id is null`, chọn:
   ```sql
   -- Xóa dữ liệu demo/test
   delete from public.lessons where user_id is null;

   -- Hoặc gán cho admin
   update public.lessons
   set user_id = '<admin-uuid>'
   where user_id is null;
   ```
4. Chạy lại migration.
5. Cấp quyền admin như trên.

> **Frontend đã auth-aware** (Phase 2–3). Vẫn cần chạy schema/migration trên Supabase staging trước khi test đăng nhập; nếu chưa chạy, mọi thao tác sync sẽ báo lỗi trong banner.

## 6. Thay đổi frontend

### File mới

| File | Trạng thái | Nhiệm vụ |
|---|---|---|
| `src/auth/AuthProvider.tsx` | ✅ | Session, user, profile, `isAdmin`, đăng nhập/đăng xuất |
| `src/components/AuthModal.tsx` | ✅ | Google + email/password, đăng ký |
| `src/components/AdminReports.tsx` | ⬜ Phase 4 | Dashboard báo cáo admin |
| `src/utils/lessonStorage.ts` | ✅ | Khóa bài đang chọn, cờ migrate dữ liệu cũ, dọn cache cũ (không lưu bài học) |

Quyền được tính trực tiếp trong `App.tsx` (`canEdit = user && activeLesson.ownerId === user.id`), không cần file `permissions.ts` riêng.

### File sửa

- `src/types.ts`: thêm `ownerId`, `isPublic`, `authorName`, `Profile`, `UserRole`. ✅
- `src/utils/supabaseClient.ts`:
  - Auth helpers: `signInWithGoogle`, `signInWithEmail`, `signUpWithEmail`, `signOut`, `fetchProfile`. ✅
  - CRUD theo user: `fetchOwnLessons`, `fetchPublicLessons`, `upsertLessonToSupabase`, `deleteLessonFromSupabase`, `syncAllLessonsToSupabase`. ✅
  - `onConflict: 'user_id,id'`. ✅
  - RPC: `adminOverview`, `adminLessonStats`, `adminLessonReport`. ⬜ Phase 4.
- `src/App.tsx`:
  - Bọc `AuthProvider` (trong `src/main.tsx`). ✅
  - Khách chỉ fetch public; ẩn nút ghi. ✅
  - User fetch bài của mình + bài public của người khác. ✅
  - Nút chia sẻ public/private. ✅
  - Tab báo cáo nếu admin. ⬜ Phase 4.
  - Composite key `ownerId:id` cho bài học. ✅
  - Logout xóa state user cũ. ✅
- `TableView` / `FlashcardView` / `QuizView`: thêm `readOnly`, ẩn thao tác ghi với khách. ✅
- `SupabaseModal.tsx`: chỉ user đăng nhập mới sync. ✅
- `src/data/defaultLessons.ts`: **không seed tự động** — tài khoản mới bắt đầu trống và dùng Import/Backup. Có thể thêm sau nếu cần.

## 7. Luồng hoạt động

### Khách

1. Không có session → gọi `fetchPublicLessons()`.
2. RLS chỉ trả về `is_public = true`.
3. Hiển thị danh sách, chế độ chỉ đọc.
4. Bấm đăng nhập để mở `AuthModal`.

### User

1. Đăng nhập Google hoặc email/password.
2. `AuthProvider` lấy session + profile.
3. Fetch bài của mình; hiển thị thêm "Bài cộng đồng".
4. Mọi thao tác ghi kèm `user_id`; RLS chặn nếu sai chủ.
5. Bật public → khách/user khác thấy ở lần load sau.

### Admin

1. Đăng nhập tài khoản có `profiles.role = 'admin'`.
2. Thấy tab "Báo cáo".
3. Gọi `admin_overview`, `admin_lesson_stats`, `admin_lesson_report`.
4. Chỉ thấy metadata, không thấy nội dung từ vựng của user khác.

## 8. Migration dữ liệu cũ

### LocalStorage trước khi có login

- Key cũ: `tuvung_app_lessons_v1`.
- Sau khi đăng nhập lần đầu, nếu có bài và chưa migrate:
  - Hỏi: "Tìm thấy X bài trên máy. Nhập vào tài khoản?"
  - Có → upsert với `user_id`, đánh dấu `tuvung_migrated:<userId>`.
  - Không → giữ key cũ để nhập lại sau.
- Không xóa key cũ ngay; giữ backup.

### Dữ liệu cloud cũ

- Row `user_id is null` phải xóa hoặc gán chủ trước khi `set not null`.
- Nếu muốn bài cũ public: `update ... set is_public = true`.

## 9. Phases

### Phase 0 — Chuẩn bị ✅/một phần

- [x] Chốt mô hình quyền.
- [ ] Bật Google provider trong Supabase.
- [ ] Tạo Google OAuth Client, cấu hình redirect URI.
- [ ] Cấu hình Site URL + Redirect URLs cho localhost và GitHub Pages.
- [ ] Tạo tài khoản admin đầu tiên.

### Phase 1 — Database, RLS, RPC ✅ (chưa test live)

- [x] Schema + migration.
- [x] RLS policies.
- [x] RPC báo cáo.
- [x] SQL snippet trong app dùng chung file schema.
- [ ] Test RLS với `anon`, user A, user B, admin trên staging.

### Phase 2 — Auth layer & UI ✅ (chưa test live)

- [x] `AuthProvider` + `AuthModal`.
- [x] Đăng nhập Google, đăng ký/đăng nhập email.
- [x] Menu user + đăng xuất.
- [x] Fetch profile + `isAdmin`.
- [ ] **Nghiệm thu (cần Supabase thật):** đăng ký → đăng nhập → refresh giữ session → logout sạch state.

### Phase 3 — Dữ liệu theo user + public/guest ✅ (chưa test live)

- [x] Refactor `supabaseClient` theo `user_id`.
- [x] Composite key `ownerId:id`.
- [x] Chế độ khách chỉ đọc.
- [x] Nút chia sẻ public/private.
- [x] Ẩn thao tác ghi với khách.
- [x] Migration localStorage.
- [ ] **Nghiệm thu (cần Supabase thật):**
  - User tạo bài → chỉ user đó thấy.
  - Bật public → khách thấy nhưng không sửa được.
  - Tắt public → khách không còn thấy.
  - Logout không lộ dữ liệu user trước.

### Phase 4 — Admin reports ✅ (theo hướng `login_users`)

- [x] `AdminReports.tsx`.
- [x] Cards tổng quan (tổng tài khoản, tổng bài, bài công khai, tạo trong tháng).
- [x] Biểu đồ cột theo ngày/tuần/tháng (CSS, không thêm thư viện).
- [x] Bảng chi tiết + phân trang 50 dòng.
- [x] Bộ lọc khoảng ngày + kỳ thống kê. (Lọc public/private chưa làm — có thể thêm sau.)
- [x] Xuất CSV.
- [ ] **Nghiệm thu (cần Supabase thật):** admin thấy đúng số liệu; user thường không thấy nút Báo cáo; gọi RPC với `p_user_id` không phải admin bị `Forbidden`.

### Phase 5 — QA & deploy (1 ngày)

- [ ] Test trên GitHub Pages thật.
- [ ] Test mobile.
- [ ] `npm run build`.
- [ ] Cập nhật `AGENTS.md` và plan này.

**Tổng ước tính:** 6.5–7.5 ngày.

## 10. Checklist test

- [ ] Khách mở app → chỉ thấy bài public.
- [ ] Khách gọi REST `POST /lessons` bằng anon key → bị chặn.
- [ ] User A tạo bài private → B không thấy, không đọc được qua REST.
- [ ] User A bật public → B và khách thấy; B không sửa/xóa được.
- [ ] User A tắt public → bài biến mất khỏi danh sách khách.
- [ ] Hai user cùng `lesson.id` → không xung đột, React không lỗi key.
- [ ] Khách đổi trạng thái học → không ghi DB, refresh về 0.
- [ ] User mới đăng nhập có bài local cũ → được hỏi migrate, không nhân đôi.
- [ ] Admin thấy báo cáo; user thường không thấy tab.
- [ ] User thường gọi RPC báo cáo → `Forbidden`.
- [ ] Báo cáo nhóm theo tháng đúng múi giờ Việt Nam.
- [ ] `npm run build` thành công.

## 11. Rủi ro & gotcha

1. **`status` nằm trong `items` của bài học.** Khi chia sẻ public, khách sẽ thấy trạng thái học của chủ bài.
   - Phase 3: map `status: 0` cho bài public; không cho khách ghi.
   - Dài hạn: tách bảng `lesson_progress` theo `(user_id, lesson_id, item_id)`.
2. **Composite key ở frontend.** `activeLessonId` phải là `ownerId:id`, nếu không sẽ chọn nhầm bài hoặc lỗi React key.
3. **Không cấp admin quyền đọc toàn bộ `lessons`** nếu chỉ cần báo cáo.
4. **RPC `security definer`** phải có guard `is_admin()` và `revoke` khỏi `anon`.
5. **Đổi khóa chính** phải đổi `onConflict` thành `'user_id,id'`.
6. **`created_at` là bigint do client tạo**, có thể lệch giờ. Báo cáo dùng `Asia/Ho_Chi_Minh`; nếu cần audit chính xác, thêm `server_created_at timestamptz default now()`.
7. **PostgREST giới hạn row** (mặc định 1000) → bảng báo cáo phải phân trang.
8. **Xóa user cascade xóa bài** → mất lịch sử báo cáo. Nếu cần giữ, dùng soft-delete.
9. **Email confirmation mặc định bật** → tester tưởng đăng ký lỗi; tắt khi dev hoặc hướng dẫn rõ.
10. **OAuth redirect** phải khớp chính xác URL GitHub Pages, kể cả dấu `/` cuối.
11. **Không đưa Google Client Secret** vào frontend/GitHub Actions; chỉ lưu trong Supabase Dashboard.
12. **Schema phải khớp frontend.** File chuẩn hiện tại là `supabase-login-users.sql`. Nếu DB chưa có bảng `login_users` / RPC, đăng nhập và báo cáo sẽ lỗi ngay.

## 12. Việc tiếp theo

1. Chạy lại `supabase-login-users.sql` để cài 3 RPC báo cáo admin.
2. Test luồng đăng nhập (`admin` / `admin@123`), tạo user thường, bật/tắt public.
3. Test dashboard báo cáo: số liệu, biểu đồ, phân trang, CSV.
4. Phase 5: QA trên GitHub Pages và mobile.
