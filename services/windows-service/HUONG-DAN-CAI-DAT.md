# Hướng dẫn cài đặt chi tiết — Windows Service đồng bộ Supabase → Postgres local

> Mục tiêu: một Windows Service tự chạy mỗi **6 giờ/lần**, kéo dữ liệu từ Supabase
> về Postgres local trên máy Windows để tra cứu bằng pgAdmin/psql. Service tự khởi
> động cùng Windows, chạy cả khi chưa đăng nhập, tự khởi động lại khi crash.

```
Supabase (đám mây) ──pg_dump qua Session pooler cổng 5432──▶ file .dump (+ .sha256)
                                                            │
                              TuvungSyncService.exe ◀───────┘  (Timer 6 giờ)
                                        │
                                        └──pg_restore --clean──▶ Postgres local
                                                                   (DB tuvung_restore)
```

DB local là **bản mirror để đọc**. Mỗi lượt đồng bộ sẽ thay thế toàn bộ dữ liệu local
bằng dữ liệu mới nhất từ Supabase — không ghi trực tiếp vào DB local.

---

## 0. Chuẩn bị trước khi bắt đầu

| Cần có | Chi tiết |
|---|---|
| Máy Windows 64-bit | Windows 10/11, có kết nối Internet |
| Quyền **Administrator** | Cần ở bước cài service (mục 7) |
| Git | Để lấy code từ GitHub: <https://git-scm.com/download/win> |
| PostgreSQL for Windows | Bản mới nhất (16/17/18): <https://www.postgresql.org/download/windows/> — installer có kèm pgAdmin |
| Exe của service | Đã đóng gói sẵn trong repo tại `dist\TuvungSyncService.exe` (self-contained) — **không cần cài .NET SDK/runtime** |
| Thông tin Supabase | Đăng nhập được <https://supabase.com> vào project Tuvung (lấy ở mục 3) |

Khi cài PostgreSQL, installer sẽ hỏi mật khẩu cho user `postgres` — **ghi lại mật khẩu này**,
để ở mục 5 bạn điền vào `LocalDbUrl`. Giữ các lựa chọn mặc định của bộ cài
(cổng 5432, cài đặt *Command Line Tools* để có `pg_dump.exe`).

> Exe đã đóng gói sẵn trong repo (`dist\TuvungSyncService.exe`), nên bạn không cần
> cài .NET SDK hay build lại — mục 4 chỉ là bước kiểm tra file exe có mặt sau khi pull.

---

## 1. Lấy code về máy Windows

Mở PowerShell (không cần quyền admin ở bước này):

```powershell
git clone https://github.com/nhtoan3/hoctuvung.git
cd hoctuvung\services\windows-service
```

Nếu đã có thư mục repo: `git pull` để lấy bản mới nhất (bản có sẵn exe đóng gói trong `dist\`).

> Đặt thư mục repo ở ổ đĩa/thư mục **không được OneDrive đồng bộ** — các file dump
> sinh ra ở bước chạy thử chứa `password_hash`, không nên để lên mây cá nhân.

---

## 2. Cài và kiểm tra Postgres local

> Cài từ đầu trên Windows (chọn bản, các bước trong bộ cài EDB, đặt mật khẩu, cổng 5432,
> tạo DB `tuvung_restore`, đặt lại mật khẩu khi quên, xử lý lỗi cổng bận):
> **[HUONG-DAN-CAI-POSTGRES.md](HUONG-DAN-CAI-POSTGRES.md)**.
> Tóm tắt các bước chính ở ngay dưới đây cho người đã quen cài Postgres.

1. Chạy bộ cài PostgreSQL for Windows, giữ mặc định, đặt mật khẩu user `postgres`.
   Ghi nhớ mật khẩu này.
2. Kiểm tra dịch vụ Postgres đang chạy: nhấn `Win + R`, gõ `services.msc`,
   tìm **postgresql-x64-…** — trạng thái phải là *Running*.
3. Tạo database đích (app tự tạo được nếu thiếu, nhưng tạo trước cho chắc):
   mở **SQL Shell (psql)** từ Start Menu → đăng nhập `postgres` →
   mật khẩu đã đặt ở bước 1 → gõ:

   ```sql
   CREATE DATABASE tuvung_restore;
   ```

4. Kiểm tra công cụ dòng lệnh nhìn thấy Postgres: mở PowerShell mới, chạy

   ```powershell
   & "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" --version
   ```

   (sửa số `17` thành version bạn đã cài). Thấy dòng `pg_dump (PostgreSQL) 17.x` là đúng.

---

## 3. Lấy connection string Supabase (Session pooler 5432)

1. Vào <https://supabase.com>, mở project Tuvung.
2. Bấm biểu tượng bánh răng **Project Settings** (góc trái dưới) → mục **Database**.
3. Tìm khối **Connection string** / **Connection pooling**, chọn loại
   **Session pooler** (cổng **5432**). Không chọn *Transaction pooler* (6543) —
   `pg_dump` sẽ lỗi ở cổng đó.
4. Sao chép URI, ví dụ:
   `postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`
   — thay `<password>` bằng mật khẩu database thật của project.
   Nếu mật khẩu chứa ký tự `@ : / # ?` thì phải mã hoá URL (ví dụ `@` → `%40`) nếu không sẽ lỗi kết nối.

---

## 4. Kiểm tra file exe đóng gói sẵn

Exe đã đóng gói sẵn trong repo tại `dist\TuvungSyncService.exe` (self-contained win-x64,
khoảng 67 MB, máy chạy không cần .NET runtime). Kiểm tra nhanh trong PowerShell
tại thư mục `services\windows-service`:

```powershell
Test-Path .\dist\TuvungSyncService.exe
```

Thấy `True` là đạt, làm tiếp mục 5. Nếu thấy `False`: chạy `git pull` lại để lấy
bản mới nhất có đóng gói exe. Chỉ khi bạn tự sửa code trong `TuvungSyncService\`
mới cần build lại bằng `powershell -ExecutionPolicy Bypass -File .\Publish.ps1`
(lúc đó mới cần cài .NET SDK 8) — script này publish thẳng vào `dist\`.

---

## 5. Điền thông tin kết nối vào appsettings.json

1. Sao chép file mẫu thành file cấu hình thật:

   ```powershell
   Copy-Item .\dist\appsettings.example.json .\dist\appsettings.json
   ```

2. Mở `dist\appsettings.json` bằng Notepad, sửa các trường:

   | Trường | Ý nghĩa | Cách điền |
   |---|---|---|
   | `IntervalHours` | Chu kỳ đồng bộ (giờ) | `6` (đổi 1, 12, 24 tuỳ ý) |
   | `RunOnStart` | Chạy ngay 1 lượt khi service khởi động | `true` |
   | `SupabaseDbUrl` | **Bắt buộc** — chuỗi ở mục 3 | Dán connection string Session pooler 5432 |
   | `LocalDbUrl` | DB đích local | Sửa mật khẩu: `postgresql://postgres:<MAT-KHAU-POSTGRES-CUA-BAN>@localhost:5432/tuvung_restore` |
   | `PgBin` | Đường dẫn thư mục bin của Postgres | Để trống (`""`) = tự dò `C:\Program Files\PostgreSQL\*\bin` |
   | `BackupDir` | Thư mục chứa file `.dump` | `backups` = thư mục `dist\backups` |
   | `Keep` | Số bản dump gần nhất được giữ | `5` |

   File mẫu để sẵn mật khẩu local là `postgres` — **phải sửa thành mật khẩu thật**
   bạn đặt khi cài Postgres ở mục 2, nếu không restore sẽ lỗi xác thực.

3. File `appsettings.json` chứa mật khẩu DB: thư mục `services\windows-service\.gitignore`
   đã chặn không cho commit file này. Tuyệt đối không chia sẻ/commit nó.

> Cách thay thế: đặt biến môi trường cấp máy `SUPABASE_DB_URL`, `LOCAL_DB_URL`, `PG_BIN`
> (Control Panel → System → Advanced system settings → Environment Variables) —
> giá trị biến môi trường ghi đè `appsettings.json`.

---

## 6. Chạy thử bằng tay trước khi cài service (bắt buộc)

Đảm bảo **đóng mọi kết nối pgAdmin** vào DB `tuvung_restore` trước bước này
(kết nối đang mở có thể làm `pg_restore --clean` lỗi khoá). Trong PowerShell
tại thư mục `dist`:

```powershell
.\TuvungSyncService.exe
```

- Chạy trực tiếp như chương trình thường **không cần quyền admin**.
- Lượt đầu (`RunOnStart`) sẽ dump + restore và in tiến trình ra màn hình.
  Thấy dòng `Đồng bộ xong: Supabase -> tuvung_restore.` là đạt.
- Nhấn **Ctrl+C** để dừng chương trình thử.
- Kiểm tra thêm: thư mục `dist\backups\` có file
  `tuvung-public-<ngay-gio>.dump` + file `.sha256` kèm theo, và
  `dist\backups\service-sync.log` ghi lại lượt chạy.

Nếu lỗi, app vẫn chạy dạng chờ chu kỳ tiếp theo — xem *Xử lý lỗi thường gặp* bên dưới,
sửa cấu hình rồi chạy lại bước này. **Chỉ cài service ở mục 7 khi chạy thử đạt.**

---

## 7. Cài Windows Service

Mở PowerShell bằng **Run as administrator** (chuột phải icon PowerShell → Run as administrator),
tại thư mục `services\windows-service`:

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Service.ps1
```

Script sẽ: tạo service `TuvungSync` (tên hiển thị *Tuvung Supabase Sync*), đặt tự khởi
động cùng Windows, cấu hình tự restart khi crash (3 lần, cách nhau 60 giây), rồi khởi động luôn.

Kiểm tra:

1. `Win + R` → `services.msc` → tìm **Tuvung Supabase Sync**:
   *Startup Type* = Automatic, *Status* = Running.
2. Mở `dist\backups\service-sync.log` — phải thấy lượt đồng bộ đầu tiên thành công.

---

## 8. Kiểm chứng dữ liệu đã về

Cách 1 — pgAdmin (đã cài kèm PostgreSQL): mở pgAdmin → Connect server localhost →
mở Databases → `tuvung_restore` → Schemas → public → Tables.
Các bảng kỳ vọng có dữ liệu, ví dụ `radicals` có 214 dòng (thư viện bộ thủ Kangxi).

Cách 2 — psql trong PowerShell:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" "postgresql://postgres:<MAT-KHAU>@localhost:5432/tuvung_restore" -c "select count(*) from public.radicals;"
```

Số dòng lớn hơn 0 là dữ liệu đã vào. (Nhắc lại: dump chứa `password_hash` của
`login_users` — giữ thư mục `backups\` ở nơi riêng tư.)

---

## 9. Vận hành hằng ngày

| Việc | Cách làm |
|---|---|
| Đổi chu kỳ 6 giờ → khác | Sửa `IntervalHours` trong `dist\appsettings.json`, rồi Restart service (mục *Restart*) |
| Restart service | PowerShell admin: `Restart-Service TuvungSync` — hoặc chuột phải service trong `services.msc` → Restart |
| Xem log | `dist\backups\service-sync.log` (mỗi lượt một khối dòng có mốc thời gian) và Event Viewer → Windows Logs → Application |
| Dừng tạm | `Stop-Service TuvungSync` (quyền admin) |
| Gỡ hẳn | Chạy `Uninstall-Service.ps1` bằng quyền admin; file trong `dist\` và DB local vẫn còn trên đĩa nếu muốn xoá tay |

Máy ngủ/tắt quá chu kỳ: khi mở lại, timer sẽ chạy lượt tiếp theo ngay (lượt bị lỡ
không chạy bù nhiều lần xếp chồng). Lượt nào lỗi cũng tự thử lại ở chu kỳ sau.

---

## 10. Xử lý lỗi thường gặp

| Triệu chứng (trong `service-sync.log` / màn hình chạy thử) | Nguyên nhân và cách sửa |
|---|---|
| `Không tìm thấy pg_dump.exe...` | Chưa cài PostgreSQL, hoặc cài thiếu *Command Line Tools*. Cài lại và tick chọn command line tools; hoặc điền `PgBin` = `C:\Program Files\PostgreSQL\17\bin` (sửa số version) trong appsettings |
| `pg_dump thất bại` / lỗi mật khẩu, host | Sai `SupabaseDbUrl`: kiểm tra đã dùng **Session pooler 5432**, đúng mật khẩu; mật khẩu có ký tự `@ : / # ?` phải mã hoá `%40 %3A %2F %23 %3F` |
| `CẢNH BÁO: URL dùng cổng 6543` | Đang lấy connection string Transaction pooler — quay lại mục 3 chọn Session pooler |
| `Tạo DB local` rồi lỗi / `Không tạo được DB đích` | Sai mật khẩu địa phương `LocalDbUrl`, hoặc Postgres local chưa chạy. Sửa mật khẩu về đúng mật khẩu đặt ở mục 2; kiểm tra service `postgresql-x64-…` ở `services.msc` |
| `pg_restore lỗi (mã 1)` | Thường do đang có pgAdmin kết nối vào `tuvung_restore`. Đóng mọi kết nối tới DB này rồi chờ lượt sau / Restart service |
| Service cài xong không ở trạng thái Running | Chạy thử trực tiếp `dist\TuvungSyncService.exe` ở mục 6 để xem lỗi thật được in ra; thường là thiếu thư mục bin (dòng 1 bảng này) hoặc sai config |
| Không thấy `dist\TuvungSyncService.exe` ở mục 4 | Chưa `git pull` bản có đóng gói exe, hoặc pull lỗi giữa chừng. Chạy `git pull` lại; nếu vẫn thiếu mới build tay bằng `Publish.ps1` (cần .NET SDK 8) |
| Lượt đầu chạy rất lâu | Dump toàn bộ DB lần đầu; các lượt sau cũng dump toàn bộ nhưng DB hiện tại nhỏ nên thường xong trong vài giây tới vài chục giây |
| Không thấy service trong `services.msc` | Chạy lại `Install-Service.ps1` bằng PowerShell **Run as administrator** (thiếu quyền admin script sẽ báo rõ và dừng) |

---

## 11. Bảo mật — đọc trước khi vận hành dài hạn

- `dist\appsettings.json` và `dist\backups\*.dump` chứa mật khẩu DB và
  `login_users.password_hash`: **không commit Git** (đã có `.gitignore`),
  không gửi qua chat/email công khai, không đặt trong thư mục OneDrive.
- Service chạy bằng tài khoản hệ thống mặc định của Windows và cần đọc
  `appsettings.json` + ghi thư mục `backups\` cạnh exe. Nếu đặt thư mục app trong
  repo của user hiện tại thì mặc định chạy được; chỉ cấp thêm quyền khi đổi tài khoản service.
- Muốn thu hẹp quyền: đặt thư mục app ở `C:\ProgramData\TuvungSync\` và chỉ tài
  khoản bạn + SYSTEM đọc được `appsettings.json`.

---

## 12. Checklist chạy nhanh (tóm tắt toàn bộ)

```powershell
# 0. Cài trước: Git, PostgreSQL for Windows (nhớ mật khẩu postgres) — exe đã đóng gói sẵn, không cần .NET
git pull
cd services\windows-service

# 2. Tạo DB đích nếu chưa có (SQL Shell psql):  CREATE DATABASE tuvung_restore;

# 4. Exe đã đóng gói sẵn ở dist\TuvungSyncService.exe — kiểm tra nhanh:
Test-Path .\dist\TuvungSyncService.exe   # phải ra True

# 5. Điền config (Notepad): dist\appsettings.json — SupabaseDbUrl (Session pooler 5432)
#    + mật khẩu thật trong LocalDbUrl
Copy-Item .\dist\appsettings.example.json .\dist\appsettings.json

# 6. Đóng pgAdmin -> chạy thử tay, thấy "Đồng bộ xong" rồi Ctrl+C
cd dist; .\TuvungSyncService.exe; cd ..

# 7. Cài service (PowerShell Run as administrator)
powershell -ExecutionPolicy Bypass -File .\Install-Service.ps1
# -> services.msc: "Tuvung Supabase Sync" = Running
```

Xong các bước trên: cứ mỗi 6 giờ dữ liệu Supabase tự chảy về Postgres local
(`tuvung_restore`) trên máy Windows, mở pgAdmin lên là xem được.
