# Hướng dẫn cài đặt chi tiết — Tuvung Sync (WPF app chạy nền)

Mục tiêu: một WPF app chạy nền ở khay hệ thống, tự đồng bộ Supabase về Postgres
local theo lịch bạn đặt (mỗi N giờ hoặc vào giờ cố định). App không có tài khoản
đăng nhập riêng; chỉ cần thông tin kết nối DB trong `appsettings.json`.

```
Supabase (đám mây) ──pg_dump qua Session pooler cổng 5432──▶ file .dump (+ .sha256)
                                                             │
                               TuvungSync.App.exe ───────────┘  (lịch đặt trong app)
                                         │
                                         └──pg_restore --clean──▶ Postgres local
                                                                    (DB tuvung_restore)
```

DB local là **bản mirror để đọc**. Mỗi lượt đồng bộ sẽ thay thế toàn bộ dữ liệu local
bằng dữ liệu mới nhất từ Supabase — không ghi trực tiếp vào DB local.

> Nâng cấp từ bản Windows Service cũ? Gỡ service `TuvungSync` trước để chỉ một tiến trình ghi DB đích:
>
> ```powershell
> Stop-Service TuvungSync -Force -ErrorAction SilentlyContinue
> sc.exe delete TuvungSync
> ```

---

## 0. Chuẩn bị trước khi bắt đầu

| Cần có | Chi tiết |
|---|---|
| Máy Windows 64-bit | Windows 10/11, có kết nối Internet |
| PostgreSQL for Windows | Bản mới nhất (16/17/18) kèm Command Line Tools (`pg_dump.exe`): <https://www.postgresql.org/download/windows/> |
| Thông tin Supabase | Đăng nhập được <https://supabase.com> vào project Tuvung (lấy ở mục 3) |
| File cài đặt app | `TuvungSyncAppSetup.exe` do build bằng Inno Setup (mục 4), hoặc exe tự publish bằng `Publish-App.ps1` |

Khi cài PostgreSQL, installer sẽ hỏi mật khẩu cho user `postgres` — **ghi lại mật khẩu này**
để điền vào `LocalDbUrl`. Giữ cổng mặc định 5432.

---

## 1. Lấy code về máy (chỉ khi tự build)

```powershell
git clone https://github.com/nhtoan3/hoctuvung.git
cd hoctuvung\services\windows-service
```

> Đặt thư mục repo ở nơi **không được OneDrive đồng bộ** — file dump chứa `password_hash`,
> không nên để lên mây cá nhân. Nếu chỉ dùng bộ cài dựng sẵn thì bỏ qua mục này.

## 2. Cài và kiểm tra Postgres local

Chi tiết từng bước (chọn bản, đặt mật khẩu, cổng 5432, tạo DB `tuvung_restore`,
xử lý lỗi cổng bận): **[HUONG-DAN-CAI-POSTGRES.md](HUONG-DAN-CAI-POSTGRES.md)**.
Tóm tắt: cài PostgreSQL for Windows → giữ mặc định → tạo DB đích nếu muốn
(app tự tạo được khi thiếu):

```sql
CREATE DATABASE tuvung_restore;
```

Kiểm tra công cụ dòng lệnh:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" --version
```

(sửa số `17` thành version đã cài).

## 3. Lấy connection string Supabase (Session pooler 5432)

Vào Project Settings → Database → khối Connection pooling, chọn **Session pooler (cổng 5432)**.
Không chọn Transaction pooler (6543) — `pg_dump` thường lỗi ở cổng đó. Chuỗi mẫu:

```
postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
```

Thay `<password>` bằng mật khẩu DB thật; ký tự `@ : / # ?` trong mật khẩu phải mã hoá URL
(ví dụ `@` → `%40`).

## 4. Cài app

**Cách A — bộ cài (khuyến nghị cho máy dùng thật):** chạy `TuvungSyncAppSetup.exe`.
Bộ cài copy app vào `Program Files\Tuvung\SyncApp`, tạo shortcut Start Menu
và tùy chọn Desktop, rồi chạy nền app sau khi cài xong.

**Cách B — chạy exe tự publish:**

```powershell
powershell -ExecutionPolicy Bypass -File .\Publish-App.ps1
.\dist-app\TuvungSync.App.exe
```

(cần .NET SDK 8+ trên máy build; máy chạy exe self-contained không cần cài runtime).
Muốn tự đóng bộ cài Cách A: build bằng PowerShell như trên, rồi mở
`TuvungSyncAppSetup.iss` bằng Inno Setup Compiler và Build.

## 5. Điền thông tin kết nối trong app

Mở app → mục **Kết nối dữ liệu**:

- `SupabaseDbUrl`: chuỗi ở mục 3.
- `LocalDbUrl`: mặc định `postgresql://postgres:postgres@localhost:5432/tuvung_restore`
  — sửa mật khẩu `postgres` cho khớp máy bạn.
- `PgBin`: để trống để app tự dò `C:\Program Files\PostgreSQL\<ver>\bin`.
- Thư mục backup và số bản giữ lại: giữ mặc định nếu chưa có nhu cầu khác.

App lưu vào file hiển thị ở dòng “File cấu hình” đầu cửa sổ
(`%ProgramData%\Tuvung\appsettings.json` với bản cài trong `Program Files`,
hoặc `appsettings.json` cạnh exe với bản chạy từ `dist-app\`).
File này chứa mật khẩu DB — bị gitignore, tuyệt đối không commit/chia sẻ.

## 6. Đặt lịch và chạy nền

Trong mục **Lịch đồng bộ**, chọn một kiểu:

- **Mỗi N giờ**: nhập số giờ vào `IntervalHours`.
- **Giờ cố định**: nhập các mốc `HH:mm` cách nhau bởi dấu phẩy (ví dụ `02:00, 14:30`),
  tick các thứ áp dụng. Muốn chạy bù khi lỡ mốc vì máy ngủ/tắt thì giữ tick
  “Chạy bù nếu lỡ mốc giờ”.

Tùy chọn khác:

- **Chạy ngay khi khởi động**: một lượt đồng bộ chạy ngay lần mở app đầu tiên.
- **Khởi động cùng Windows**: tick để app tự chạy nền (`--background`) mỗi lần đăng nhập Windows.
  Đây là khóa `HKCU\...\Run\TuvungSyncApp` của user hiện tại, không cần quyền Administrator.

Bấm **Lưu cấu hình**: lịch được tính lại ngay; không cần đăng xuất/đăng nhập lại.

Kiểm tra nhanh: bấm **Đồng bộ ngay**, chờ log trong ô “Log gần nhất” báo
`Đồng bộ xong` và file `.dump` mới xuất hiện trong thư mục backup
(nút **Mở thư mục backup**). Lần đầu nên đóng pgAdmin đang nối `tuvung_restore`
trước khi bấm, tránh lỗi khoá lúc restore.

## 7. Thu app xuống tray / thoát hẳn

- Bấm dấu × hoặc nút **Thu xuống tray**: cửa sổ ẩn xuống khay hệ thống, app vẫn đồng bộ theo lịch.
- Muốn tắt hẳn: chuột phải biểu tượng tray → **Thoát hẳn**.
- Mở lại bằng cách bấm đúp biểu tượng tray.

## 8. Gỡ cài đặt

- Bản cài bằng bộ cài: gỡ qua Settings → Apps (“Tuvung Sync”) hoặc chạy lại bộ cài và chọn Uninstall.
  Thư mục backup và file cấu hình trong `%ProgramData%\Tuvung\` được giữ lại — xoá tay nếu không cần nữa
  (chứa dump có `password_hash` và mật khẩu DB, hãy xoá cẩn thận).
- Bản chạy exe rời: tắt app (Thoát hẳn ở tray), xoá thư mục `dist-app\` và bỏ tick
  “Khởi động cùng Windows” trước khi xoá để gỡ khóa Run tự khởi động.
