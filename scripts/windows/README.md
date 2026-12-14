# Đồng bộ Supabase → Postgres local trên Windows (mỗi 6 giờ)

Task Scheduler tự chạy `Sync-SupabaseToLocal.ps1`: dump Supabase ra file `.dump`
(kèm `.sha256`, giữ 5 bản gần nhất) rồi restore ghi đè vào Postgres native local.
DB đích là **mirror để đọc/query** — ghi trực tiếp vào DB local sẽ bị lần restore sau thay thế.

## Chuẩn bị trên máy Windows

1. Cài **PostgreSQL for Windows** (bản mới nhất, đánh dấu cài cả công cụ dòng lệnh:
   `pg_dump.exe`, `pg_restore.exe`, `psql.exe` thường ở
   `C:\Program Files\PostgreSQL\<ver>\bin`). Kiểm tra: `pg_dump --version`.
2. Tạo DB đích (script tự tạo nếu thiếu, nhưng tạo trước cho chắc):
   mở **SQL Shell (psql)**, chạy `CREATE DATABASE tuvung_restore;`
   (nhớ mật khẩu user `postgres` đã đặt khi cài).
3. Sao chép thư mục `scripts\windows\` này sang máy Windows (đặt trong thư mục repo,
   ví dụ `...\Tuvung-projects\scripts\windows\` — tốt nhất không đặt trong thư mục
   được OneDrive đồng bộ, vì file dump chứa `password_hash`).
4. Tạo file cấu hình secret: sao chép `env.ps1.example` thành `.env.ps1` cùng thư mục,
   điền `SUPABASE_DB_URL` = connection string **Session pooler cổng 5432** từ
   Supabase Dashboard → Project Settings → Database. File `.env.ps1` đã bị gitignore —
   tuyệt đối không commit/chia sẻ.

## Chạy thử bằng tay trước khi cài task

Mở PowerShell trong thư mục `scripts\windows`:

```powershell
# 1) Chỉ backup để kiểm tra dump + thư mục bin tự dò:
powershell -ExecutionPolicy Bypass -File .\Sync-SupabaseToLocal.ps1 -BackupOnly

# 2) Backup + restore thật vào tuvung_restore:
powershell -ExecutionPolicy Bypass -File .\Sync-SupabaseToLocal.ps1
```

Đóng các kết nối pgAdmin vào `tuvung_restore` trước khi chạy restore
(kết nối đang mở có thể làm `pg_restore --clean` lỗi khoá). Xem kết quả ở
`backups\windows-sync.log` cạnh thư mục repo. Nếu bước 1 lỗi, đọc log:
thường là sai mật khẩu/cổng 6543/thiếu thư mục bin.

## Cài lịch tự động (mỗi 6 giờ)

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-SyncTask.ps1
```

- Task tên **Tuvung Supabase Sync**, chạy khi bạn đã đăng nhập Windows
  (không lưu mật khẩu Windows), máy ngủ quá giờ hẹn thì chạy bù khi mở lại
  (`StartWhenAvailable`), không đánh thức máy.
- Kiểm tra: mở **Task Scheduler** → tìm task → nút **Run** để chạy thử ngay;
  cột *Last Run Result* phải là `0x0`. Muốn xem lịch sử chạy chi tiết:
  chuột phải vào Task Scheduler (gốc) → *Enable All Tasks History*.
- Gỡ task: `Unregister-ScheduledTask -TaskName 'Tuvung Supabase Sync' -Confirm:$false`

## Tuỳ chọn

- Đổi chu kỳ: `.\Install-SyncTask.ps1 -Hours 1` (mỗi 1 giờ).
- Đổi DB đích: đặt `$env:LOCAL_DB_URL` trong `.env.ps1`
  (mặc định `postgresql://postgres:postgres@localhost:5432/tuvung_restore`).
- Đổi thư mục công cụ Postgres: `-PgBin "C:\Program Files\PostgreSQL\16\bin"`
  hoặc biến env `PG_BIN`.
- Số bản dump giữ lại: sửa tham số `-Keep` (mặc định 5).
