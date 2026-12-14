# Guide: Backup Supabase, Postgres local + pgAdmin, Restore

Mục lục hướng dẫn vận hành database cho project Tuvung, gom các bước đã dựng trong repo:

| Phần | Việc |
|---|---|
| [1. Lấy `SUPABASE_DB_URL`](#1-lấy-supabase_db_url) | Connection string Session pooler để script backup kết nối được vào Supabase |
| [2. Backup Supabase về file](#2-backup-supabase-về-file) | Chạy `scripts/supabase-backup.sh backup` → file `.dump` + checksum |
| [3. Postgres local + pgAdmin (UI query)](#3-postgres-local--pgadmin-ui-query) | `docker-compose.local.yml`: Postgres 17 + pgAdmin trên trình duyệt |
| [4. Restore vào Postgres local](#4-restore-vào-postgres-local) | Nạp file backup vào DB local để xem/query |
| [5. Mang backup sang thiết bị khác](#5-mang-backup-sang-thiết-bị-khác) | Chép `.dump` + `.sha256`, kiểm tra `verify` |
| [6. Restore ngược vào Supabase](#6-restore-ngược-vào-supabase-khi-mất-dữ-liệu) | Khôi phục khi mất dữ liệu trên Supabase (nguy hiểm, đọc kỹ) |
| [7. Lệnh thường dùng](#7-lệnh-thường-dùng) | Cheat sheet bật/tắt, xem trạng thái |
| [8. Xử lý lỗi thường gặp](#8-xử-lý-lỗi-thường-gặp) | `EXPORT` viết hoa, thiếu biến, Docker chưa chạy… |
| [9. Bảo mật](#9-bảo-mật) | File dump chứa mật khẩu hash — quy tắc giữ an toàn |

> Kiến trúc cần nhớ: backend production vẫn đọc/ghi Supabase qua
> `@supabase/supabase-js` (`backend/src/supabase.ts`). Postgres local + pgAdmin
> chỉ là nơi **cất bản sao lưu và xem/query** dữ liệu, không thay runtime của app.
> Đồng bộ realtime giữa Supabase và Postgres local **chưa làm** — hiện chỉ backup
> một chiều theo từng lần chạy script.

---

## 1. Lấy `SUPABASE_DB_URL`

`SUPABASE_DB_URL` là chuỗi kết nối Postgres tới Supabase, để `pg_dump` tải toàn bộ
database xuống. Nó **khác** `SUPABASE_URL` (`https://<ref>.supabase.co`) và anon key
đang dùng trong app: hai thứ đó chỉ gọi API dữ liệu, không tải được cấu trúc bảng/hàm.

Cách lấy:

1. Vào [supabase.com](https://supabase.com) → chọn đúng project Tuvung.
2. Bấm nút **Connect** ở góc trên bên phải (bản dashboard cũ: biểu tượng bánh răng
   **Settings** góc dưới bên trái → **Project Settings** → mục **Database**).
3. Chọn tab **Session pooler** (cổng **5432**). Đừng chọn Transaction pooler
   (cổng 6543): `pg_dump` cần một phiên kết nối cố định, qua pooler 6543 sẽ lỗi.
4. Copy connection string rồi thay phần mật khẩu:

```
postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

   - `<ref>`, host `<region>`: copy nguyên của project, đừng tự đoán.
   - `<password>`: mật khẩu database đặt lúc tạo project. Quên thì vào
     Settings → Database để reset (lưu ngay mật khẩu mới được cấp). App chạy bằng
     anon/service key nên reset mật khẩu DB không làm app chết, nhưng phải cập nhật
     lại chuỗi này ở mọi nơi đang dùng kết nối Postgres trực tiếp.

Đặt chuỗi vào **một** trong hai chỗ (script đọc theo thứ tự: biến môi trường trước,
rồi tới `.env.local` / `backend/.env.local` / `backend/.env`):

```bash
# Cách A — ghi 1 lần vào backend/.env.local (đã bị .gitignore chặn, không lên git).
# Trong file chỉ ghi 1 dòng, KHÔNG thêm chữ export ở đầu:
SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres'
```

```bash
# Cách B — export trong terminal (mất khi đóng terminal, phải làm lại mỗi phiên):
export SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres'
```

> ⚠️ Lệnh là `export` viết thường — gõ `EXPORT` hoa sẽ báo `command not found: EXPORT`.
> Chuỗi chứa mật khẩu thật: không commit, không chụp màn hình, không gửi qua chat.

Nếu vừa sửa `backend/.env.local` mà script vẫn dùng mật khẩu cũ, là do terminal còn
biến `export` cũ (script ưu tiên biến môi trường). Chạy `unset SUPABASE_DB_URL`
để script đọc lại từ file, hoặc export lại giá trị mới.

---

## 2. Backup Supabase về file

Điều kiện: **Docker Desktop đang chạy** (`open -a Docker`, chờ biểu tượng cá voi
báo running). Không cần cài `postgresql@17` bằng brew — script tự dùng
`postgres:17-alpine` trong Docker khi máy không có `pg_dump` sẵn.

Từ thư mục gốc repo:

```bash
chmod +x scripts/supabase-backup.sh   # chỉ lần đầu, nếu báo "permission denied"
./scripts/supabase-backup.sh backup
ls -lh backups/                        # kiểm tra file vừa tạo
```

Kết quả: `backups/tuvung-public-<timestamp>.dump` (+ file `.sha256` đi kèm để
kiểm chứng khi chép file). Script dump schema `public` + `extensions` bằng
`pg_dump -Fc`, tự kiểm tra file bằng `pg_restore --list` sau khi dump xong.
Thư mục `backups/` và `*.dump` đã nằm trong `.gitignore`.

Chạy lại sau này: cứ chạy lại lệnh `backup` ở trên — mỗi lần là một snapshot mới
theo thời điểm chạy, snapshot cũ giữ nguyên trong `backups/`.

---

## 3. Postgres local + pgAdmin (UI query)

Từ thư mục gốc repo:

```bash
docker compose -f docker-compose.local.yml up -d
docker compose -f docker-compose.local.yml ps    # tuvung-postgres healthy, tuvung-pgadmin Up
```

Mở trình duyệt vào **http://localhost:5050** (pgAdmin), đăng nhập mặc định:

- Email: `admin@tuvung.dev`
- Mật khẩu: `admin123`

Thêm server Postgres vào pgAdmin **một lần duy nhất**: chuột phải **Servers →
Register → Server...** → tab *Connection* điền:

| Mục | Giá trị |
|---|---|
| Host name/address | `postgres` (tên service trong mạng Docker nội bộ) |
| Port | `5432` |
| Maintenance database | `tuvung_restore` |
| Username | `postgres` |
| Password | `postgres` |

Từ đó query bằng UI, không cần `psql`: bấm vào database `tuvung_restore` → mở
bảng để xem/sửa dữ liệu dạng lưới, hoặc chuột phải vào database → **Query Tool**
để viết SQL tự do.

Tuỳ chọn UI nhẹ hơn — Adminer (đăng nhập ngay ở form, không cần thêm server):

```bash
docker compose -f docker-compose.local.yml --profile adminer up -d
# http://localhost:8080 — System=PostgreSQL, Server=postgres, User=postgres,
# Password=postgres, Database=tuvung_restore
```

Thay đổi mật khẩu mặc định (Postgres/pgAdmin): tạo file `.env` ở repo root
(đã bị `.gitignore`) với `POSTGRES_PASSWORD=...`, `PGADMIN_DEFAULT_PASSWORD=...`
rồi `docker compose -f docker-compose.local.yml up -d` lại. Chi tiết biến xem
comment đầu file `docker-compose.local.yml`.

---

## 4. Restore vào Postgres local

Khi DB local còn trống (như vừa dựng ở mục 3, `tuvung_restore` có 0 bảng),
nạp bản backup vào để có dữ liệu mà query:

```bash
LOCAL_DB_URL='postgresql://postgres:postgres@localhost:5432/tuvung_restore' \
  ./scripts/supabase-backup.sh restore backups/tuvung-public-<timestamp>.dump
```

Script tự kiểm tra checksum (nếu có file `.sha256` đi kèm), tạo trước các role
Supabase hay bị tham chiếu (`anon`, `service_role`, …) và database đích nếu thiếu,
rồi `pg_restore --clean --if-exists`. Xong là refresh pgAdmin sẽ thấy toàn bộ bảng
`lessons`, `login_users`, …

> ⚠️ `--clean` xoá các bảng/object trùng tên ở DB đích trước khi nạp lại.
> Mặc định đích là DB local `tuvung_restore` nên an toàn; cẩn thận khi đổi đích.

---

## 5. Mang backup sang thiết bị khác

1. Chép **cả hai** file đi cùng nhau: `tuvung-public-<timestamp>.dump` và
   `tuvung-public-<timestamp>.dump.sha256`, bằng kênh riêng tư (USB, AirDrop,
   ổ cứng riêng…). File `.dump` chứa `login_users.password_hash` — xem mục 9.
2. Ở thiết bị đích: cài Docker Desktop (hoặc Postgres client), copy repo (hoặc tối
   thiểu `scripts/supabase-backup.sh` + `docker-compose.local.yml`) sang.
3. Kiểm tra file trước khi dùng:

```bash
./scripts/supabase-backup.sh verify backups/tuvung-public-<timestamp>.dump
```

4. Dựng Postgres local (mục 3) rồi restore như mục 4.

---

## 6. Restore ngược vào Supabase (khi mất dữ liệu)

Khi project Supabase gốc mất dữ liệu/bị xoá bảng, nạp file backup **vào chính
Supabase** qua Session pooler:

```bash
LOCAL_DB_URL="$SUPABASE_DB_URL" ./scripts/supabase-backup.sh restore backups/tuvung-public-<timestamp>.dump
```

> 🚨 Đây là thao tác phá huỷ: `--clean` xoá object trùng tên trên Supabase rồi
> nạp lại từ file. Chỉ chạy khi chắc chắn muốn thay dữ liệu hiện tại bằng bản
> backup, và kiểm tra kỹ `LOCAL_DB_URL` trước khi Enter.

---

## 7. Lệnh thường dùng

```bash
# Docker / Postgres local + pgAdmin
open -a Docker                                                    # mở Docker Desktop
docker ps                                                         # kiểm tra daemon
docker compose -f docker-compose.local.yml up -d                  # bật Postgres + pgAdmin
docker compose -f docker-compose.local.yml --profile adminer up -d # bật thêm Adminer
docker compose -f docker-compose.local.yml ps                     # xem trạng thái
docker compose -f docker-compose.local.yml down                   # dừng (giữ dữ liệu trong volume)
docker compose -f docker-compose.local.yml down -v                # dừng + XOÁ dữ liệu local

# Backup / restore
./scripts/supabase-backup.sh backup
./scripts/supabase-backup.sh verify backups/<file>.dump
LOCAL_DB_URL='postgresql://postgres:postgres@localhost:5432/tuvung_restore' \
  ./scripts/supabase-backup.sh restore backups/<file>.dump
```

---

## 8. Xử lý lỗi thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `command not found: EXPORT` | Gõ hoa `EXPORT`. Lệnh đúng là `export` thường, và trong `backend/.env.local` thì không có chữ `export` nào cả. |
| `❌ Thiếu SUPABASE_DB_URL` | Chưa đặt biến ở cả terminal lẫn `.env.local`. Xem mục 1. |
| Vừa sửa `.env.local` nhưng script vẫn dùng mật khẩu cũ | Terminal còn `export` cũ (script ưu tiên biến môi trường). `unset SUPABASE_DB_URL` rồi chạy lại, hoặc export giá trị mới. |
| `Cannot connect to the Docker daemon` / lỗi socket | Docker Desktop chưa mở. Chạy `open -a Docker`, chờ daemon lên rồi `docker ps` kiểm tra. |
| `permission denied` khi chạy script | `chmod +x scripts/supabase-backup.sh` (1 lần). |
| Lỗi kết nối cổng 6543 khi dump | Đang dùng Transaction pooler. Đổi sang Session pooler cổng 5432 (mục 1). |
| pgAdmin báo email không hợp lệ với `admin@tuvung.local` | pgAdmin từ chối đuôi `.local`. Login mặc định đúng là `admin@tuvung.dev` (mục 3). |
| Cổng 5432/5050 bị chiếm | Đổi cổng qua env `POSTGRES_PORT` / `PGADMIN_PORT` trong `.env` ở repo root rồi `up -d` lại. |

---

## 9. Bảo mật

- File `.dump` chứa hash mật khẩu (`login_users.password_hash`) và toàn bộ dữ liệu
  học tập: coi như dữ liệu nhạy cảm — không commit (đã chặn bằng `.gitignore`:
  `backups/`, `*.dump`), không gửi qua chat/mạng công cộng, không chụp màn hình.
- `SUPABASE_DB_URL` chứa mật khẩu database thật: chỉ nằm trong terminal hoặc
  `backend/.env.local` (đã gitignore). Đổi mật khẩu DB trên Supabase là phải
  cập nhật lại chuỗi này.
- Mật khẩu mặc định của Postgres local (`postgres`) và pgAdmin (`admin123`) chỉ an
  toàn vì mọi cổng đều bind `127.0.0.1` (chỉ chính máy này vào được). Không đổi
  bind sang `0.0.0.0` khi chưa đổi mật khẩu mạnh hơn.
