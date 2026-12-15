# Tuvung Sync — WPF app chạy nền đồng bộ Supabase → Postgres local

> **Cài lần đầu trên Windows:** làm theo [HUONG-DAN-CAI-DAT.md](HUONG-DAN-CAI-DAT.md).
> Cài PostgreSQL chi tiết ở [HUONG-DAN-CAI-POSTGRES.md](HUONG-DAN-CAI-POSTGRES.md).

Ứng dụng WPF `.NET 8` chạy nền dạng tray: tự chạy đồng bộ theo lịch đã đặt,
mỗi lượt `pg_dump` Supabase (Session pooler cổng 5432) → verify + `.sha256` →
`pg_restore --clean` vào Postgres native local. File dump nằm trong thư mục
backup đã cấu hình (mặc định `backups\` cạnh exe khi chạy từ bản publish trong repo;
khi cài bằng bộ cài Inno Setup sẽ dùng `%ProgramData%\Tuvung\backups`),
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

**Repo đã có exe đóng gói sẵn:** `dist-app\TuvungSync.App.exe` (self-contained `win-x64`, nén single-file
~70 MB, không cần cài .NET trên máy đích) — `git pull` rồi chạy trực tiếp là dùng được.

Chỉ build lại khi sửa code. Trên máy có .NET SDK 8+ (Windows, Linux hoặc macOS đều publish chéo được):

```powershell
powershell -ExecutionPolicy Bypass -File .\Publish-App.ps1
```

Script publish bản self-contained `win-x64` vào `dist-app\TuvungSync.App.exe` kèm
`appsettings.example.json` (và `appsettings.json` thật nếu máy build đang có). Muốn có file cài đặt,
cài **Inno Setup 6**, mở `TuvungSyncAppSetup.iss` bằng Inno Setup Compiler rồi Build — bộ cài ra
`installer\TuvungSyncAppSetup.exe`, copy app vào `Program Files\Tuvung\SyncApp`, tạo shortcut
Start Menu (+ tùy chọn Desktop) và chạy nền app sau khi cài xong.
Bước đóng bộ cài **bắt buộc chạy trên Windows** (Inno Setup không có trên macOS/Linux);
publish exe thì máy nào có .NET SDK 8+ cũng làm được.

### Build bộ cài bằng GitHub Actions (không cần máy Windows)

Workflow `.github/workflows/windows-sync-app.yml` chạy trên `windows-latest`: publish exe, cài
Inno Setup 6, đóng `TuvungSyncAppSetup.exe` rồi upload artifact.

- **Lấy bộ cài:** tab **Actions** → workflow **Windows Sync App** → chọn lần chạy → tải artifact
  `TuvungSyncApp-setup` (kèm `TuvungSyncApp-exe`).
- **Phát hành bản mới:** push tag dạng `sync-v1.0.1` — workflow tự tạo GitHub Release kèm
  `TuvungSyncAppSetup.exe` và `TuvungSync.App.exe`, phiên bản lấy từ tên tag.
- Chạy tay: **Actions → Windows Sync App → Run workflow**.

## Cấu trúc thư mục

```text
services/windows-service/
├─ TuvungSync.App/            # project WPF (net8.0-windows)
│  ├─ App.xaml(.cs)           # khởi động, mutex một-instance, xử lý --background
│  ├─ MainWindow.xaml(.cs)    # cửa sổ cấu hình + tray icon
│  ├─ AppSyncScheduler.cs     # lịch chạy nền, chạy bù, ghi last-sync.txt
│  ├─ SyncConfigStore.cs      # đọc/ghi appsettings.json
│  ├─ SyncOptions.cs          # schema cấu hình + tính mốc giờ
│  ├─ SyncRunner.cs           # pg_dump → verify → pg_restore
│  ├─ FileSyncLogger.cs       # log ra service-sync.log
│  └─ appsettings.example.json
├─ Publish-App.ps1            # publish win-x64 self-contained → dist-app/
├─ TuvungSyncAppSetup.iss     # script bộ cài Inno Setup 6
├─ README.md                  # kiến trúc + cấu hình + vận hành
├─ HUONG-DAN-CAI-DAT.md       # hướng dẫn cài đặt từng bước
└─ HUONG-DAN-CAI-POSTGRES.md  # hướng dẫn cài PostgreSQL local
```

## Cấu hình kết nối

App đọc `appsettings.json` theo thứ tự: biến môi trường `TUVUNG_SYNC_CONFIG` (chỉ đường dẫn file) →
file cạnh exe → `%ProgramData%\Tuvung\appsettings.json` (mặc định này dùng khi exe nằm trong
`Program Files` như bản cài bằng bộ cài); không có file nào thì app dùng giá trị mặc định và
tạo file khi bấm **Lưu cấu hình** trong UI. Cách nhanh nhất: mở app và điền trực tiếp trong UI,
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
Ba biến môi trường `SUPABASE_DB_URL` / `LOCAL_DB_URL` / `PG_BIN` (cấp máy hoặc cấp user) **ghi đè**
ba trường cùng tên trong file lúc chạy đồng bộ; UI vẫn hiển thị giá trị trong file nên nếu hai nơi
khác nhau, hãy sửa/gỡ biến môi trường thay vì sửa mỗi UI. Các trường lịch/kết nối khác chỉ đọc từ file.
Bắt buộc dùng **Session pooler cổng 5432** — cổng Transaction pooler 6543 thường làm `pg_dump` lỗi.

Với bản cài trong `Program Files`, đặt `BackupDir` thành đường dẫn tuyệt đối
`C:\ProgramData\Tuvung\backups` (bộ cài tạo sẵn thư mục này) — giá trị tương đối `backups`
sẽ trỏ vào trong `Program Files`, nơi app không ghi được dump/log.

### Ý nghĩa từng khóa trong `Sync`

| Khóa | Kiểu / giá trị hợp lệ | Ghi chú |
|---|---|---|
| `SupabaseDbUrl` | chuỗi `postgresql://...` | Bắt buộc, **Session pooler cổng 5432**. Ghi đè bởi env `SUPABASE_DB_URL` |
| `LocalDbUrl` | chuỗi `postgresql://...` | Đích restore local, mặc định `...localhost:5432/tuvung_restore`. Ghi đè bởi env `LOCAL_DB_URL` |
| `PgBin` | đường dẫn thư mục hoặc `""` | Trống = tự dò `C:\Program Files\PostgreSQL\*\bin` rồi `PATH`. Ghi đè bởi env `PG_BIN` |
| `BackupDir` | đường dẫn tuyệt đối hoặc tương đối theo thư mục exe | Chứa `*.dump`, `*.sha256`, `service-sync.log` và `last-sync.txt` |
| `Keep` | số nguyên ≥ 1 | Số bản dump giữ lại; bản cũ hơn bị xoá **sau khi** lượt mới verify đạt |
| `IntervalHours` | số thực > 0 | Chu kỳ khi dùng chế độ “mỗi N giờ” (tính từ lượt trước) |
| `UseFixedSchedule` | `true` / `false` | `true` = chạy theo `ScheduleTimes` + `ScheduleDays` |
| `ScheduleTimes` | mảng `"HH:mm"` (cho phép `"HH:mm:ss"`) | Giờ rác bị bỏ qua; giá trị trùng được gộp và sắp xếp |
| `ScheduleDays` | mảng `Mon`…`Sun` (nhận cả `T2`…`T7`, `CN`) | Trống = mọi ngày |
| `RunOnStart` | `true` / `false` | Chạy một lượt ngay khi app khởi động |
| `RunMissedOnWake` | `true` / `false` | Chỉ có tác dụng với giờ cố định: bật = chạy bù (mỗi mốc một lần, mốc lưu ở `last-sync.txt`) khi mở app sau mốc đã lỡ; tắt = bỏ mốc trễ quá 2 phút |

## Vận hành

- Cần **PostgreSQL for Windows** (app tự dò `C:\Program Files\PostgreSQL\<ver>\bin` và `PATH`;
  đặt `PG_BIN` nếu bản portable nằm nơi khác). App tự tạo DB đích/role còn thiếu trước khi restore.
- App chạy trong phiên đăng nhập của user (khay hệ thống), nên **khởi động cùng Windows nghĩa là sau khi
  user đăng nhập**. Muốn đồng bộ trước khi đăng nhập phải dùng Windows Service — bản đó đã bị loại bỏ.
- Đặt thư mục app/backup **ngoài** thư mục OneDrive đồng bộ — file dump chứa `login_users.password_hash`.
- Đóng các kết nối pgAdmin vào `tuvung_restore` trước khi tới giờ restore (kết nối đang mở có thể làm lỗi khoá lúc `--clean`).
- Lỗi kết nối lúc máy vừa thức dậy: lượt đó thử `pg_dump` 2 lần cách nhau 20 giây;
  vẫn lỗi thì xem `service-sync.log` trong thư mục backup để xử lý.
- Bảng xử lý sự cố đầy đủ (kèm thông báo log tương ứng) ở
  [HUONG-DAN-CAI-DAT.md mục 9](HUONG-DAN-CAI-DAT.md#9-xử-lý-sự-cố).
