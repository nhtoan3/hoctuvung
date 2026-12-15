# Tuvung Sync — WPF app chạy nền đồng bộ Supabase → Postgres local

> **Cài lần đầu trên Windows:** làm theo [HUONG-DAN-CAI-DAT.md](HUONG-DAN-CAI-DAT.md).
> Cài PostgreSQL chi tiết ở [HUONG-DAN-CAI-POSTGRES.md](HUONG-DAN-CAI-POSTGRES.md).

Ứng dụng WPF `.NET 8` chạy nền dạng tray: tự chạy đồng bộ theo lịch đã đặt,
mỗi lượt `pg_dump` Supabase (Session pooler cổng 5432) → verify + `.sha256` →
`pg_restore --clean` vào Postgres native local. File dump nằm trong thư mục
backup đã cấu hình (mặc định `backups\` cạnh exe khi chạy từ bản publish trong repo;
khi cài bằng bộ cài `.msi`/Inno Setup sẽ dùng `%ProgramData%\Tuvung\backups`),
giữ 5 bản gần nhất, log ở `service-sync.log` trong cùng thư mục backup.

DB đích là **mirror để đọc/query** — ghi trực tiếp vào DB local sẽ bị lần restore sau thay thế.

> Bản Windows Service (`TuvungSyncService`, `Install-Service.ps1`, `dist\TuvungSyncService.exe`)
> đã bị loại bỏ khỏi repo. Nếu máy đang cài service cũ `TuvungSync`, hãy gỡ trước khi dùng WPF app
> để không có hai tiến trình cùng `pg_restore --clean` một DB đích:
>
> ```powershell
> Stop-Service TuvungSync -Force -ErrorAction SilentlyContinue
> sc.exe delete TuvungSync
> ```

## Chạy nền và đặt lịch

- Mở `TuvungSync.App.exe` để cấu hình kết nối và lịch đồng bộ. App **không có tài khoản đăng nhập riêng** —
  chỉ cần `SupabaseDbUrl` trong `appsettings.json` như trước đây.
- Đóng cửa sổ hoặc bấm “Thu xuống tray”: app tiếp tục chạy nền ở khay hệ thống.
  Chọn **Thoát hẳn** trong menu tray mới tắt hẳn tiến trình.
- Tick **Khởi động cùng Windows**: app ghi khóa `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\TuvungSyncApp`
  để tự chạy `--background` sau khi đăng nhập Windows.
- Lịch đồng bộ chọn một trong hai kiểu:
  - **Mỗi N giờ** (`IntervalHours`).
  - **Giờ cố định** (`UseFixedSchedule=true`): nhập các mốc `HH:mm` (ví dụ `02:00, 14:30`) và chọn thứ áp dụng
    (`ScheduleTimes`, `ScheduleDays`). Tùy chọn “chạy bù nếu lỡ mốc” xử lý trường hợp máy ngủ/tắt đúng giờ.
- Lưu cấu hình trong UI là app tính lại mốc tiếp theo ngay, không cần đăng xuất/đăng nhập lại.

## Build và bộ cài

Trên máy Windows có .NET SDK 8+:

```powershell
powershell -ExecutionPolicy Bypass -File .\Publish-App.ps1
```

Script publish bản self-contained `win-x64` vào `dist-app\TuvungSync.App.exe` kèm
`appsettings.example.json`. Muốn có file cài đặt, mở `TuvungSyncAppSetup.iss` bằng
Inno Setup Compiler rồi Build — bộ cài sẽ copy app vào `Program Files\Tuvung\SyncApp`,
tạo shortcut Start Menu và tùy chọn chạy nền sau khi cài xong.

## Cấu hình kết nối

App đọc `appsettings.json` theo thứ tự: biến môi trường `TUVUNG_SYNC_CONFIG` →
file cạnh exe → `%ProgramData%\Tuvung\appsettings.json` (mặc định này dùng khi exe nằm trong
`Program Files` như bản cài bằng bộ cài). Cách nhanh nhất: mở app và điền trực tiếp trong UI,
app tự ghi file đã chọn ở trên. Mẫu cấu hình nằm ở `TuvungSync.App\appsettings.example.json`:

```json
"Sync": {
  "IntervalHours": 6,
  "RunOnStart": true,
  "UseFixedSchedule": false,
  "ScheduleTimes": ["02:00"],
  "ScheduleDays": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  "RunMissedOnWake": true,
  "SupabaseDbUrl": "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres",
  "LocalDbUrl": "postgresql://postgres:postgres@localhost:5432/tuvung_restore",
  "PgBin": "",
  "BackupDir": "backups",
  "Keep": 5
}
```

File `appsettings.json` chứa mật khẩu DB — bị gitignore, tuyệt đối không commit.
Thay cho file này có thể đặt biến môi trường `SUPABASE_DB_URL` / `LOCAL_DB_URL` / `PG_BIN`.
Bắt buộc dùng **Session pooler cổng 5432** — cổng Transaction pooler 6543 thường làm `pg_dump` lỗi.

## Vận hành

- Cần **PostgreSQL for Windows** (app tự dò `C:\Program Files\PostgreSQL\<ver>\bin` và `PATH`;
  đặt `PG_BIN` nếu bản portable nằm nơi khác). App tự tạo DB đích/role còn thiếu trước khi restore.
- Đặt thư mục app/backup **ngoài** thư mục OneDrive đồng bộ — file dump chứa `login_users.password_hash`.
- Đóng các kết nối pgAdmin vào `tuvung_restore` trước khi tới giờ restore (kết nối đang mở có thể làm lỗi khoá lúc `--clean`).
- Lỗi kết nối lúc máy vừa thức dậy: lượt đó thử `pg_dump` 2 lần cách nhau 20 giây;
  vẫn lỗi thì xem `service-sync.log` trong thư mục backup để xử lý.
