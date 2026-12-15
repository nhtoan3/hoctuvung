# Hướng dẫn cài PostgreSQL trên Windows — cho Tuvung Sync

> Mục đích: cài **PostgreSQL native trên Windows** để Tuvung Sync (WPF app chạy nền) đồng bộ
> dữ liệu từ Supabase về. App cần đúng 4 thứ từ Postgres:
>
> 1. Server đang chạy ở `localhost:5432`.
> 2. Bộ công cụ dòng lệnh `pg_dump.exe` / `pg_restore.exe` / `psql.exe`.
> 3. Một database đích tên `tuvung_restore` (app tự tạo được nếu thiếu, nhưng nên tạo trước).
> 4. Mật khẩu của user `postgres` để điền vào `LocalDbUrl` trong file cấu hình app đang dùng.
>
> Cài xong phần này quay lại [HUONG-DAN-CAI-DAT.md](HUONG-DAN-CAI-DAT.md) để điền cấu hình và chạy thử.

---

## 0. Chọn và tải bộ cài

- Trang tải chính thức: <https://www.postgresql.org/download/windows/>
  (nút tải sẽ trỏ sang bộ cài của EDB — EnterpriseDB).
- Chọn bản **mới nhất còn được hỗ trợ** (ví dụ PostgreSQL 17 hoặc 18 tuỳ thời điểm tải),
  kiến trúc **Windows x86-64**. File tải về dạng `postgresql-<version>-windows-x64.exe`.
- App tự dò thư mục `C:\Program Files\PostgreSQL\<version>\bin` nên cài bản nào cũng được,
  nhưng đường dẫn trong các lệnh kiểm tra bên dưới phải sửa số version cho khớp bản bạn cài.
- Chỉ cài **một** phiên bản Postgres trên máy để khỏi lẫn cổng 5432/dịch vụ.

---

## 1. Chạy bộ cài từng bước

Nháy đúp file `postgresql-<version>-windows-x64.exe` vừa tải (installer bằng tiếng Anh,
các nhãn nút trong hướng dẫn này theo đúng chữ trên màn hình):

1. **Welcome — PostgreSQL Setup**: bấm **Next**.
2. **Installation Directory**: giữ mặc định `C:\Program Files\PostgreSQL\<version>` → **Next**.
3. **Select Components** — đánh dấu như sau rồi **Next**:
   - ☑ **PostgreSQL Server** (bắt buộc)
   - ☑ **pgAdmin 4** (nên có — dùng để xem dữ liệu sau khi đồng bộ)
   - ☐ **Stack Builder** (bỏ chọn cho nhẹ máy, không cần cho project này)
   - ☑ **Command Line Tools** (bắt buộc — chứa `pg_dump.exe`, `pg_restore.exe`, `psql.exe`
     mà app dùng để kéo dữ liệu)
4. **Data Directory**: giữ mặc định `C:\Program Files\PostgreSQL\<version>\data` → **Next**.
   Đây là nơi cất toàn bộ dữ liệu local; đừng xoá thư mục này sau khi cài.
5. **Password**: đặt mật khẩu cho tài khoản siêu quản trị `postgres` rồi nhập lại lần nữa → **Next**.
   - **Ghi lại mật khẩu này** — mục 5 của HUONG-DAN-CAI-DAT sẽ cần điền vào `LocalDbUrl`.
   - Nếu mật khẩu chứa ký tự `@ : / # ? %` hoặc dấu cách, khi điền vào connection string
     phải mã hoá URL: `@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`, `?` → `%3F`, `%` → `%25`.
     Muốn đơn giản thì đặt mật khẩu chỉ gồm chữ/số và `-` / `_`.
6. **Port**: giữ mặc định **5432** → **Next**.
   (Nếu máy đã có chương trình khác chiếm 5432, installer sẽ báo lỗi — xem mục 7.)
7. **Advanced Options**: để **Locale** mặc định (`[Default locale]` theo Windows) → **Next**.
8. **Ready to Install**: bấm **Install**, chờ chạy xong → **Finish**.
9. Nếu installer hỏi chạy **Stack Builder**: chọn **Cancel/Skip** để bỏ qua (đã bỏ chọn ở bước 3).

> Tường lửa Windows: Postgres mặc định chỉ nghe ở `localhost`, app đồng bộ chạy
> cùng máy nên **không cần mở cổng tường lửa**. Nếu Windows hiện hộp hỏi quyền truy cập
> mạng, không cần bấm Allow cho tính năng này.

---

## 2. Kiểm tra dịch vụ Postgres đang chạy

1. Nhấn `Win + R`, gõ `services.msc`, Enter.
2. Tìm dòng **postgresql-x64-…** (số là version đã cài):
   - *Status* phải là **Running**
   - *Startup Type* là **Automatic** (tự chạy cùng Windows — cần thiết để Postgres sẵn sàng khi app đồng bộ)

Nếu không thấy dịch vụ này: bộ cài chưa hoàn tất ở bước 1 — chạy lại file cài đặt.

---

## 3. Tạo database đích `tuvung_restore`

Chọn một trong hai cách:

### Cách A — bằng pgAdmin (đồ hoạ)

1. Mở **pgAdmin 4** từ Start Menu.
2. Trong cây thư mục trái, chuột phải **Servers** → **Register → Server…**:
   tab *General* đặt tên `Local`, tab *Connection*: Host `localhost`, Port `5432`,
   Username `postgres`, Password = mật khẩu ở bước 1.5 → **Save**.
   (Đánh dấu *Save password* để lần sau khỏi nhập lại.)
3. Mở rộng server vừa tạo → chuột phải **Databases** → **Create → Database…** →
   tab *General*: **Database name** = `tuvung_restore`, Owner = `postgres` → **Save**.

### Cách B — bằng SQL Shell (psql)

1. Mở **SQL Shell (psql)** từ Start Menu.
2. Nhập lần lượt: Server `localhost`, Database `postgres`, Port `5432`,
   Username `postgres`, mật khẩu đã đặt.
3. Gõ lệnh:

```sql
CREATE DATABASE tuvung_restore;
```

Thấy dòng `CREATE DATABASE` trả về là đạt. Gõ `\q` để thoát.

> App tự tạo được database này nếu thiếu, nhưng tạo trước giúp bước chạy thử
> trong HUONG-DAN-CAI-DAT dễ phân biệt lỗi cấu hình với lỗi thiếu DB.

---

## 4. Kiểm tra bộ công cụ dòng lệnh

Mở PowerShell, chạy (sửa số `17` thành version bạn đã cài):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" --version
& "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" --version
```

Thấy dòng kiểu `pg_dump (PostgreSQL) 17.x` là đạt. Không biết thư mục bin ở đâu thì tìm:

```powershell
Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\pg_dump.exe" | ForEach-Object { $_.FullName }
```

Kiểm tra kết nối + database vừa tạo (sửa mật khẩu thật vào chỗ `<MAT-KHAU>`):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" "postgresql://postgres:<MAT-KHAU>@localhost:5432/tuvung_restore" -c "\conninfo"
```

Lệnh trả về thông tin kết nối tới `tuvung_restore` là Postgres đã sẵn sàng.

> **Không bắt buộc thêm PATH:** app tự dò `C:\Program Files\PostgreSQL\*\bin`
> nên không cần sửa biến môi trường. Nếu muốn gõ tắt `pg_dump` ở mọi PowerShell,
> thêm thư mục bin vào **User PATH**: Control Panel → System → Advanced system settings →
> Environment Variables → chọn `Path` (mục User) → Edit → New →
> `C:\Program Files\PostgreSQL\17\bin` → OK, rồi mở PowerShell mới.

---

## 5. Điền mật khẩu Postgres vào cấu hình app

Mở app **Tuvung Sync**, mục **Kết nối dữ liệu**, ô `LocalDbUrl` phải dùng **đúng mật khẩu
bước 1.5** và đúng cổng đã cài (mặc định 5432):

```text
postgresql://postgres:<MAT-KHAU-POSTGRES-CUA-BAN>@localhost:5432/tuvung_restore
```

Bấm **Lưu cấu hình** để app ghi vào file cấu hình (đường dẫn hiện ở dòng “File cấu hình”
đầu cửa sổ). File mẫu để sẵn mật khẩu là `postgres` — chỉ đúng khi bạn đặt mật khẩu là
`postgres` khi cài. Nếu đổi cổng lúc cài (mục 7), sửa cả số cổng trong chuỗi này cho khớp.

> Nếu trên máy có biến môi trường `LOCAL_DB_URL`, giá trị đó **ghi đè** ô này khi chạy đồng bộ.
> Gặp trường hợp sửa trong app mà không có tác dụng thì kiểm tra biến môi trường trước.

---

## 6. Kiểm chứng nhanh sau khi đồng bộ lần đầu

Sau khi chạy thử app theo HUONG-DAN-CAI-DAT mục 6, kiểm tra dữ liệu đã về:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" "postgresql://postgres:<MAT-KHAU>@localhost:5432/tuvung_restore" -c "select count(*) from public.radicals;"
```

Kết quả lớn hơn 0 (kỳ vọng 214 dòng thư viện bộ thủ) là Postgres + đồng bộ đều ổn.
Số 0 hoặc lỗi bảng không tồn tại nghĩa là lượt đồng bộ chưa restore thành công —
xem log `service-sync.log` trong thư mục backup của app (nút **Mở thư mục backup**)
và bảng lỗi trong HUONG-DAN-CAI-DAT mục 9.

---

## 7. Lỗi thường gặp khi cài/chạy Postgres

| Triệu chứng | Nguyên nhân và cách sửa |
|---|---|
| Installer báo **port 5432 already in use** | Máy đã có Postgres khác hoặc Docker container đang chiếm cổng 5432. Hoặc dừng chương trình chiếm cổng, hoặc cài lại và đặt Port khác (ví dụ 5433) — nhớ sửa cổng tương ứng trong `LocalDbUrl` ở mục 5 |
| Installer báo **data directory is not empty** | Thư mục `data` đã có dữ liệu của lần cài trước. Quay lại bước chọn Data Directory, trỏ sang thư mục trống mới, hoặc gỡ hẳn bản cũ trước khi cài lại |
| Không thấy `pg_dump.exe` sau khi cài | Lúc chọn Components đã bỏ tick *Command Line Tools*. Chạy lại file cài đặt (installer cho sửa components) và tick lại, hoặc cài bổ sung bằng cách chạy lại setup |
| `services.msc` không có `postgresql-x64-…`, hoặc Status trống | Cài đặt chưa chạy tới bước tạo dịch vụ (bị huỷ giữa chừng) hoặc dịch vụ bị tắt. Chạy lại bộ cài; nếu dịch vụ có sẵn nhưng *Stopped*, chuột phải → **Start**, và đặt *Startup Type* = Automatic |
| pgAdmin báo sai mật khẩu / không kết nối được | Nhập nhầm mật khẩu `postgres`, hoặc sai cổng. Kiểm tra lại mật khẩu bước 1.5; mở Connection trong pgAdmin đúng Host `localhost`, Port như lúc cài. Kết nối thử bằng `psql` ở mục 4 để phân biệt lỗi do pgAdmin hay do server |
| Quên mật khẩu `postgres` | Xem mục 8 bên dưới để đặt lại mật khẩu |
| Đã cài thêm bản Postgres khác (version/port khác) cạnh bản này | Mỗi version là một dịch vụ riêng và dễ nhầm cổng. Chỉ giữ một bản phục vụ project; gỡ bản thừa ở mục 9 |

---

## 8. Đặt lại mật khẩu `postgres` khi quên

Cách chuẩn của PostgreSQL (làm cẩn thận, xong là đổi lại file cấu hình về mặc định):

1. Mở `services.msc` → chuột phải dịch vụ `postgresql-x64-…` → **Stop**.
2. Mở thư mục data (mặc định `C:\Program Files\PostgreSQL\<version>\data`),
   mở file **`pg_hba.conf`** bằng Notepad.
3. Tìm các dòng kết nối từ `127.0.0.1` và tạm đổi phương thức xác thực thành `trust`.
   Ví dụ thay đoạn cuối các dòng đang có `scram-sha-256`/`md5` liên quan `127.0.0.1`:

   ```text
   host    all    all    127.0.0.1/32    trust
   ```
4. Khởi động lại dịch vụ Postgres (Start trong `services.msc`).
5. Mở PowerShell, chạy (không cần mật khẩu ở chế độ trust tạm thời):

   ```powershell
   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" "postgresql://postgres@localhost:5432/postgres" -c "ALTER USER postgres PASSWORD '<MAT-KHAU-MOI>';"
   ```

6. **Dừng dịch vụ**, sửa `pg_hba.conf` trở lại đúng như trước (khôi phục đoạn `scram-sha-256`/`md5`),
   rồi Start dịch vụ lại. Bước này không được bỏ qua — để `trust` là lỗ hổng bảo mật.
7. Cập nhật mật khẩu mới vào `LocalDbUrl` trong file cấu hình của app (mục 5),
   lưu lại trong app rồi bấm **Đồng bộ ngay** để kiểm tra.

---

## 9. Gỡ cài đặt (khi cần)

Control Panel → Programs → **PostgreSQL <version>** → Uninstall.
Bộ gỡ thường hỏi có xoá thư mục data không:

- Chọn xoá data nếu muốn cài lại từ đầu và không cần dữ liệu local cũ.
- Giữ data nếu định cài lại đúng thư mục đó — nhưng app đồng bộ sẽ nạp lại
  dữ liệu mới nhất từ Supabase ở lượt chạy sau nên mất data local không phải thảm hoạ.

Sau khi gỡ, thư mục `C:\Program Files\PostgreSQL\<version>` còn sót thì xoá tay mới cài lại sạch.

---

## 10. Checklist nhanh

```powershell
# 1. Cài PostgreSQL for Windows: Server + pgAdmin 4 + Command Line Tools, cổng 5432,
#    mật khẩu postgres ghi lại cẩn thận.
# 2. services.msc: postgresql-x64-… = Running, Automatic.
# 3. Tạo DB: CREATE DATABASE tuvung_restore;   (pgAdmin hoặc SQL Shell psql)
# 4. Kiểm tra:
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" --version
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" "postgresql://postgres:<MAT-KHAU>@localhost:5432/tuvung_restore" -c "\conninfo"
# 5. Mở app Tuvung Sync, điền mật khẩu thật vào LocalDbUrl, bấm "Lưu cấu hình",
#    rồi quay lại HUONG-DAN-CAI-DAT.md mục 6 để chạy thử.
```

Xong phần này Postgres đã sẵn sàng làm "bãi chứa" cho dữ liệu Supabase được đồng bộ theo lịch bạn đặt.
