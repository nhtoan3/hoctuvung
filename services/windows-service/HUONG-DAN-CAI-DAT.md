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
| File cài đặt app | `dist-app\TuvungSync.App.exe` — **đã đóng gói sẵn trong repo** (self-contained, không cần cài .NET). Bộ cài `TuvungSyncAppSetup.exe` phải tự build bằng Inno Setup (mục 4) |
| .NET SDK 8+ | Chỉ cần khi **tự build** từ source (mục 1, 4) — máy chạy exe self-contained không cần |
| Inno Setup | Chỉ cần khi **tự đóng bộ cài** từ `TuvungSyncAppSetup.iss` (mục 4) — dùng Inno Setup 6+ |

Khi cài PostgreSQL, installer sẽ hỏi mật khẩu cho user `postgres` — **ghi lại mật khẩu này**
để điền vào `LocalDbUrl`. Giữ cổng mặc định 5432.

---

## 1. Lấy code về máy (chỉ khi tự build)

```powershell
git clone https://github.com/nhtoan3/hoctuvung.git
cd hoctuvung\services\windows-service
```

> Đặt thư mục repo ở nơi **không được OneDrive đồng bộ** — file dump chứa `password_hash`,
> không nên để lên mây cá nhân. Nếu chỉ chạy exe đã đóng gói sẵn trong `dist-app\` thì bỏ qua mục này.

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
Chưa có file này thì lấy từ **GitHub → Actions → workflow “Windows Sync App” → artifact
`TuvungSyncApp-setup`** (hoặc mục Releases nếu project đã phát hành tag `sync-v*`) — không cần
máy Windows để build.
Bộ cài mặc định cài cho mọi user (xin quyền Administrator để ghi vào `Program Files`) và có nút
đổi sang cài riêng cho user hiện tại (không cần admin, cài vào `%LOCALAPPDATA%\Programs`).
Bộ cài copy app vào `Program Files\Tuvung\SyncApp`, tạo shortcut Start Menu
(Tùy chọn: shortcut Desktop) và chạy nền app sau khi cài xong — cửa sổ **không hiện lên**,
chỉ có biểu tượng ở khay hệ thống; bấm đúp biểu tượng đó để mở cửa sổ cấu hình.
Trong Start Menu có hai shortcut: `Tuvung Sync` (mở cửa sổ) và `Chay nen Tuvung Sync`
(chạy thẳng xuống tray, không hiện cửa sổ).

**Cách B — chạy exe có sẵn trong repo (nhanh nhất, không cần build):**

```powershell
# sau khi git pull, từ thư mục services\windows-service
.\dist-app\TuvungSync.App.exe
```

`dist-app\TuvungSync.App.exe` là bản self-contained `win-x64` đã nén sẵn (khoảng 70 MB) — máy đích
**không cần cài .NET runtime**. Đây cũng là file bộ cài sẽ dùng, nên nếu bạn chỉ cần chạy thì bỏ qua
phần build bên dưới.

**Cách C — tự build lại exe từ source:**

```powershell
powershell -ExecutionPolicy Bypass -File .\Publish-App.ps1
.\dist-app\TuvungSync.App.exe
```

(cần .NET SDK 8+ trên máy build; máy chạy exe self-contained không cần cài runtime).
Muốn có bộ cài mà không cần máy Windows: để GitHub Actions build (xem README mục
“Build bộ cài bằng GitHub Actions”). Trên máy Windows thì mở `TuvungSyncAppSetup.iss`
bằng Inno Setup 6 và Build.

## 5. Điền thông tin kết nối trong app

Mở app → mục **Kết nối dữ liệu**:

- `SupabaseDbUrl`: chuỗi ở mục 3.
- `LocalDbUrl`: mặc định `postgresql://postgres:postgres@localhost:5432/tuvung_restore`
  — sửa mật khẩu `postgres` cho khớp máy bạn.
- `PgBin`: để trống để app tự dò `C:\Program Files\PostgreSQL\<ver>\bin`.
- Thư mục backup và số bản giữ lại: giữ mặc định nếu chưa có nhu cầu khác.

App lưu vào file hiển thị ở dòng “File cấu hình” đầu cửa sổ
(`%ProgramData%\Tuvung\appsettings.json` với bản cài trong `Program Files`,
hoặc `appsettings.json` cạnh exe với bản chạy từ `dist-app\`). Muốn ép một đường dẫn khác,
đặt biến môi trường `TUVUNG_SYNC_CONFIG=<đường dẫn file json>` trước khi mở app.
File này chứa mật khẩu DB — bị gitignore, tuyệt đối không commit/chia sẻ.

Ba biến môi trường `SUPABASE_DB_URL`, `LOCAL_DB_URL`, `PG_BIN` (nếu có) **ghi đè** giá trị
tương ứng trong file lúc chạy đồng bộ. UI không hiển thị giá trị từ biến môi trường, nên nếu
kết quả đồng bộ khác với những gì bạn vừa lưu, kiểm tra các biến này trước.

Với bản cài trong `Program Files`: để `BackupDir` là đường dẫn tuyệt đối
`C:\ProgramData\Tuvung\backups` (bộ cài đã tạo thư mục này và cấp quyền ghi). Nếu để giá trị
tương đối `backups`, app sẽ cố ghi vào trong `Program Files` và thất bại vì thiếu quyền.
Cài riêng cho user (`%LOCALAPPDATA%\Programs`) thì giữ mặc định `backups` — thư mục đó user ghi được.

## 6. Đặt lịch và chạy nền

Trong mục **Lịch đồng bộ**, chọn một kiểu:

- **Mỗi N giờ**: nhập số giờ vào `IntervalHours`. Chu kỳ tính từ lúc lượt trước chạy xong,
  không phải mốc cố định trên đồng hồ.
- **Giờ cố định**: nhập các mốc `HH:mm` cách nhau bởi dấu phẩy (ví dụ `02:00, 14:30`),
  tick các thứ áp dụng. Có thể nhập giờ có giây (`02:00:30`) nếu cần.

Cách tùy chọn “Chạy bù nếu lỡ mốc giờ khi máy ngủ/tắt” hoạt động (chỉ áp dụng cho **giờ cố định**):

- Bật (mặc định): mở app sau khi đã lỡ mốc → app chạy bù **một** lượt ngay khi khởi động
  (khi “Chạy ngay khi khởi động” đang tắt; nếu đang bật thì lượt khởi động đó đã là lượt bù).
  Mốc chạy thành công gần nhất được lưu ở `last-sync.txt` trong thư mục backup, nên mỗi mốc
  chỉ bù **một lần** — mở/đóng app nhiều lần không chạy lặp.
- Tắt: mốc nào trễ quá 2 phút (ví dụ máy ngủ qua giờ) sẽ bị **bỏ**, app chờ mốc kế tiếp.

Tùy chọn khác:

- **Chạy ngay khi khởi động**: một lượt đồng bộ chạy ngay khi app khởi động (kể cả lúc chạy nền
  `--background` sau khi đăng nhập Windows).
- **Khởi động cùng Windows**: tick để app tự chạy nền (`--background`) mỗi lần đăng nhập Windows.
  Đây là khóa `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\TuvungSyncApp` của user hiện tại,
  không cần quyền Administrator. Bỏ tick để gỡ khóa này.

Bấm **Lưu cấu hình**: lịch được tính lại ngay (dòng “Lượt tiếp theo” cập nhật), không cần
khởi động lại app hay đăng nhập lại Windows.

Kiểm tra nhanh: bấm **Đồng bộ ngay**, chờ log trong ô “Log gần nhất” báo
`Đồng bộ xong` và file `tuvung-public-<ngày>-<giờ>.dump` (kèm `.sha256`) xuất hiện trong thư mục
backup (nút **Mở thư mục backup**). Lần đầu nên đóng pgAdmin đang nối `tuvung_restore`
trước khi bấm, tránh lỗi khoá lúc restore.

> Tên file log vẫn là `service-sync.log` (giữ từ bản Windows Service cũ) để máy đã nâng cấp
> không mất log cũ; log ghi cùng thư mục backup và hiện ngay trong cửa sổ app.
> Dòng “Lượt thành công gần nhất” lấy từ `last-sync.txt` (cùng thư mục) — xoá file này chỉ làm
> app quên mốc đã chạy, không ảnh hưởng dữ liệu đã restore.

## 7. Thu app xuống tray / thoát hẳn

- Bấm dấu ×, nút **Thu xuống tray**, hoặc thu nhỏ cửa sổ: cửa sổ ẩn xuống khay hệ thống,
  app vẫn đồng bộ theo lịch.
- Muốn tắt hẳn: chuột phải biểu tượng tray → **Thoát hẳn** (đóng cửa sổ không tắt app).
- Menu tray có sẵn: **Mở cấu hình**, **Đồng bộ ngay**, **Thoát hẳn**.
- Mở lại cửa sổ bằng cách bấm đúp biểu tượng tray. Chỉ chạy được **một** bản app tại một thời điểm:
  mở bản thứ hai sẽ hiện thông báo và tự đóng, không ảnh hưởng bản đang chạy.

## 8. Gỡ cài đặt

- Bản cài bằng bộ cài: gỡ qua Settings → Apps (“Tuvung Sync”) hoặc chạy lại bộ cài và chọn Uninstall.
  Bộ gỡ tắt tiến trình đang chạy trước khi xoá file.
  Thư mục backup và file cấu hình trong `%ProgramData%\Tuvung\` được **giữ lại** — xoá tay nếu
  không cần nữa (chứa dump có `password_hash` và mật khẩu DB, hãy xoá cẩn thận).
- Bản chạy exe rời: mở app → bỏ tick “Khởi động cùng Windows” → **Lưu cấu hình**, chọn
  **Thoát hẳn** ở tray, rồi xoá thư mục `dist-app\`. Bỏ tick trước để không còn khóa Run trỏ
  vào file đã xoá.
- Gỡ xong muốn kiểm tra khóa tự khởi động còn hay không:
  `reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v TuvungSyncApp`
  (báo `ERROR: The system was unable to find...` là đã sạch).

## 9. Xử lý sự cố

| Triệu chứng | Nguyên nhân và cách sửa |
|---|---|
| Log báo `Không tìm thấy pg_dump.exe` | Chưa cài PostgreSQL, hoặc lúc cài bỏ tick *Command Line Tools*. Cài bổ sung rồi bấm **Đồng bộ ngay**; nếu Postgres nằm ở thư mục khác thì điền đường dẫn `...\bin` vào ô `PgBin` |
| Log báo `Thiếu SUPABASE_DB_URL` | Ô `SupabaseDbUrl` đang trống. Dán lại connection string Session pooler (mục 3) rồi **Lưu cấu hình** |
| Log báo `pg_dump thất bại` | Sai mật khẩu/host trong `SupabaseDbUrl`, dùng cổng 6543 (Transaction pooler), hoặc mạng chặn. Kiểm tra lại chuỗi; app đã tự thử lại 2 lần cách nhau 20 giây nên lỗi mạng thoáng qua thường tự hết |
| Log cảnh báo `cổng 6543` | Đang dùng Transaction pooler. Đổi sang **Session pooler 5432** — cổng 6543 thường làm `pg_dump` lỗi giữa chừng |
| Log báo `pg_restore lỗi` | Postgres local không chạy, sai `LocalDbUrl`, hoặc pgAdmin đang giữ kết nối vào `tuvung_restore`. Đóng kết nối đó (hoặc tắt pgAdmin) rồi chạy lại |
| Log báo `Không tạo được DB đích` | Tài khoản trong `LocalDbUrl` không có quyền tạo database. Tạo tay `CREATE DATABASE tuvung_restore;` theo HUONG-DAN-CAI-POSTGRES mục 3 |
| Log báo `Access to the path ... denied` | `BackupDir` đang trỏ vào `Program Files`. Đổi sang `C:\ProgramData\Tuvung\backups` (xem mục 5) |
| Sửa cấu hình trong app nhưng lượt chạy vẫn dùng giá trị cũ | Có biến môi trường `SUPABASE_DB_URL` / `LOCAL_DB_URL` / `PG_BIN` đang ghi đè file. Gỡ biến đó (hoặc sửa cho khớp) rồi mở lại app |
| Máy ngủ qua mốc giờ, không thấy lượt đồng bộ | Bật “Chạy bù nếu lỡ mốc giờ”. Lưu ý app chỉ chạy khi tiến trình còn sống: nếu đã **Thoát hẳn**, phải mở lại app (hoặc để “Khởi động cùng Windows” lo việc đó) |
| Không thấy biểu tượng ở khay hệ thống | Windows đang ẩn icon: bấm mũi tên `^` cạnh đồng hồ, hoặc kéo biểu tượng ra ngoài để ghim. Chạy lại exe: nếu app chưa chạy thì cửa sổ cấu hình hiện ra, nếu đang chạy thì chỉ hiện nhắc mở từ tray |
| Mở app lần hai nhưng chỉ thấy thông báo “đang chạy nền” | Đúng thiết kế: mỗi máy chỉ một tiến trình. Mở bằng biểu tượng tray để xem cửa sổ của bản đang chạy |
| Vẫn còn service `TuvungSync` cũ chạy song song | Hai tiến trình cùng `pg_restore --clean` một DB sẽ tranh chấp khoá. Gỡ service cũ: `Stop-Service TuvungSync -Force` rồi `sc.exe delete TuvungSync` |

## 10. Checklist nhanh

```text
1. Cài PostgreSQL for Windows (Server + Command Line Tools, cổng 5432) — ghi lại mật khẩu postgres.
2. Tạo DB đích: CREATE DATABASE tuvung_restore;
3. Cài app: chạy TuvungSyncAppSetup.exe (bộ cài) hoặc .\dist-app\TuvungSync.App.exe có sẵn trong repo.
4. Mở app từ tray, điền SupabaseDbUrl (Session pooler 5432) + LocalDbUrl, bấm "Lưu cấu hình".
5. Chọn lịch (mỗi N giờ hoặc giờ cố định + thứ), tick "Khởi động cùng Windows" nếu muốn.
6. Bấm "Đồng bộ ngay" → log báo "Đồng bộ xong", có file .dump trong thư mục backup.
7. Kiểm tra dữ liệu: psql "postgresql://postgres:<MK>@localhost:5432/tuvung_restore" -c "select count(*) from public.radicals;"
```
