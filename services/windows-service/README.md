# Tuvung Supabase Sync — Windows Service đồng bộ dữ liệu

> **Cài lần đầu trên Windows:** làm theo [HUONG-DAN-CAI-DAT.md](HUONG-DAN-CAI-DAT.md)
> (hướng dẫn chi tiết từng bước kèm xử lý lỗi). Tài liệu dưới đây là tóm tắt kiến trúc + vận hành.

App .NET Worker Service: tự khởi động cùng Windows, chạy cả khi chưa đăng nhập,
**mỗi 6 giờ** `pg_dump` Supabase (Session pooler cổng 5432) → verify + `.sha256` →
`pg_restore --clean` vào Postgres native local (mặc định thư mục `backups\` cạnh exe,
giữ 5 bản gần nhất, log ở `backups\service-sync.log` và Event Viewer).

DB đích là **mirror để đọc/query** — ghi trực tiếp vào DB local sẽ bị lần restore sau thay thế.

## Cài trên máy Windows

### 1. Chuẩn bị

- **PostgreSQL for Windows** bản mới nhất (cần `pg_dump.exe`/`pg_restore.exe`/`psql.exe`,
  script tự dò `C:\Program Files\PostgreSQL\<ver>\bin`). Tạo DB đích trước nếu muốn:
  `CREATE DATABASE tuvung_restore;` qua SQL Shell (psql).
  Hướng dẫn cài chi tiết từng bước: [HUONG-DAN-CAI-POSTGRES.md](HUONG-DAN-CAI-POSTGRES.md).
- **Exe đóng gói sẵn**: `dist\TuvungSyncService.exe` đã có trong repo (self-contained win-x64,
  khoảng 67 MB) — máy Windows không cần cài .NET SDK hay .NET runtime.

### 2. Dùng exe đóng gói sẵn

Chỉ cần kiểm tra file `dist\TuvungSyncService.exe` tồn tại sau `git pull`.
Chỉ khi tự sửa code mới cần build lại bằng `.\Publish.ps1` (lúc đó mới cần .NET SDK 8+)
— script này publish thẳng vào `dist\`.

### 3. Điền thông tin kết nối

Copy `dist\appsettings.example.json` thành `dist\appsettings.json`,
điền `SupabaseDbUrl` = connection string **Session pooler cổng 5432** từ
Supabase Dashboard → Project Settings → Database:

```json
"Sync": {
  "IntervalHours": 6,
  "RunOnStart": true,
  "SupabaseDbUrl": "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres",
  "LocalDbUrl": "postgresql://postgres:postgres@localhost:5432/tuvung_restore",
  "PgBin": "",
  "BackupDir": "backups",
  "Keep": 5
}
```

File `appsettings.json` chứa mật khẩu DB — đã bị gitignore, tuyệt đối không commit.
Thay cho file này có thể đặt biến môi trường cấp máy `SUPABASE_DB_URL` / `LOCAL_DB_URL` / `PG_BIN`
(Control Panel → System → Environment Variables) rồi khởi động lại service.

### 4. Cài service (cần Administrator)

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Service.ps1
```

- Service tên nội bộ `TuvungSync`, tên hiển thị **Tuvung Supabase Sync**, tự khởi động cùng Windows,
  tự restart khi crash. Chạy ngay một lượt đồng bộ khi khởi động (`RunOnStart`).
- Kiểm tra: `services.msc` tìm *Tuvung Supabase Sync*; xem `dist\backups\service-sync.log`
  hoặc Event Viewer → Windows Logs → Application.
- Đóng các kết nối pgAdmin vào `tuvung_restore` trước khi service restore
  (kết nối đang mở có thể làm lỗi khoá lúc `--clean`).

### 5. Gỡ

```powershell
powershell -ExecutionPolicy Bypass -File .\Uninstall-Service.ps1
```

## Lưu ý vận hành

- Service chạy bằng tài khoản hệ thống mặc định: thư mục `dist\` và `backups\` cạnh exe
  phải ghi được bởi tài khoản service (cài trong thư mục repo của user hiện tại là đủ
  với LocalSystem; nếu đổi tài khoản service sang user khác thì cấp quyền Modify cho họ).
- Đặt thư mục app **ngoài** thư mục được OneDrive đồng bộ — file dump chứa `login_users.password_hash`.
- Đổi chu kỳ: sửa `IntervalHours` trong `appsettings.json` rồi khởi động lại service.
- Lỗi kết nối lúc máy vừa thức dậy: lượt đó thử `pg_dump` 2 lần cách nhau 20 giây;
  vẫn lỗi thì lượt 6 giờ sau chạy lại, chi tiết trong log.
