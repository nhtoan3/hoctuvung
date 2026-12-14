# Từ vựng tiếng Trung — Monorepo

Ứng dụng học từ vựng tiếng Trung, tách thành 2 phần trong cùng repo:

| Thư mục | Công nghệ | Vai trò |
|---|---|---|
| `frontend/` | React 19 + Vite + TypeScript | Giao diện, gọi API qua `src/utils/apiClient.ts` |
| `backend/` | Node.js 22 + Express + TypeScript | API, giữ Supabase key, xác thực token, CRUD bài học, báo cáo admin |
| `render.yaml` | Render Blueprint | Deploy `tuvung-api` (Node) + `tuvung-web` (static) |

Frontend **không** chứa Supabase URL/key và không dùng `@supabase/supabase-js` nữa.

## Chạy local

```bash
npm install                 # cài concurrently ở root
npm install --prefix backend
npm install --prefix frontend

cp backend/.env.example backend/.env
# sửa SUPABASE_URL, SUPABASE_ANON_KEY trong backend/.env

npm run dev                 # API :4000 + web :5173
```

Mở http://localhost:5173. Vite proxy `/api` sang backend, nên không cần `VITE_API_URL` khi dev.

Chạy riêng:

```bash
npm run dev:backend
npm run dev:frontend
```

Build / kiểm tra kiểu:

```bash
npm run build       # backend (tsc) + frontend (tsc -b && vite build)
npm run typecheck
```

## Biến môi trường

### Backend (`backend/.env`)

| Biến | Bắt buộc | Mô tả |
|---|---|---|
| `SUPABASE_URL` | ✅ | `https://<project>.supabase.co` (không kèm `/rest/v1`) |
| `SUPABASE_ANON_KEY` | ✅ | Anon key; chỉ nằm ở server |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Tùy chọn, bỏ qua RLS; chỉ dùng server |
| `AUTH_SECRET` | Production | Chuỗi ngẫu nhiên ký token HMAC; Render tự sinh |
| `AUTH_TOKEN_TTL_SECONDS` | — | Mặc định 7 ngày |
| `CORS_ORIGIN` | — | Mặc định `*`; nên đổi thành URL frontend |
| `PORT` | — | Mặc định `4000` |

### Frontend (`frontend/.env`)

| Biến | Mô tả |
|---|---|
| `VITE_API_URL` | Host backend, ví dụ `https://tuvung-api.onrender.com`. Để trống khi dev (dùng proxy). |

## Deploy lên Render

1. Push repo lên GitHub.
2. Render Dashboard → **New** → **Blueprint** → chọn repo (Render đọc `render.yaml`).
3. Điền `SUPABASE_URL` và `SUPABASE_ANON_KEY` cho service `tuvung-api`.
4. `AUTH_SECRET` được Render tự sinh; `VITE_API_URL` của frontend tự lấy từ backend.
5. Sau khi deploy, mở URL của `tuvung-web`.

Lưu ý:

- Backend free plan sẽ “ngủ” sau một thời gian; lần gọi đầu có thể chậm.
- Nên đặt `CORS_ORIGIN` của backend thành URL frontend (ví dụ `https://tuvung-web.onrender.com`).
- `render.yaml` dùng `RENDER_EXTERNAL_URL` (URL công khai) chứ không dùng `property: host` (hostname nội bộ).

## API

| Method | Đường dẫn | Quyền |
|---|---|---|
| GET | `/api/health` | Công khai |
| POST | `/api/auth/login` | Công khai |
| POST | `/api/auth/register` | Công khai |
| GET | `/api/lessons/mine` | Bearer token |
| GET | `/api/lessons/public` | Công khai (token tùy chọn) |
| PUT | `/api/lessons/:id` | Bearer token, chủ bài |
| DELETE | `/api/lessons/:id` | Bearer token, chủ bài |
| POST | `/api/lessons/sync` | Bearer token |
| GET | `/api/admin/overview` | Admin |
| GET | `/api/admin/stats` | Admin |
| GET | `/api/admin/report` | Admin |

Token trả về khi đăng nhập được lưu ở `localStorage` (`tuvung_auth_session_v2`) và gửi qua `Authorization: Bearer <token>`.

## Supabase

Chạy `supabase-login-users.sql` một lần trong Supabase SQL Editor. Đây là schema chuẩn cho `login_users`, RPC đăng nhập/đăng ký, khóa bài học `(user_id, id)` và các RPC báo cáo admin.

Tài khoản admin mặc định: `admin` / `admin@123` (đổi mật khẩu sau khi deploy).

Hướng dẫn backup Supabase về file, dựng Postgres local + pgAdmin để query và restore khi mất dữ liệu: xem [`guide/README.md`](guide/README.md).
