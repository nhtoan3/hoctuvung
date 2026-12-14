<#
.SYNOPSIS
  Đồng bộ Supabase -> Postgres local trên Windows (bản PowerShell của scripts/supabase-backup.sh):
  pg_dump (Session pooler 5432) -> file .dump -> verify -> pg_restore --clean vào DB local.
  Chạy bằng tay hoặc bằng Task Scheduler mỗi 6 giờ (xem Install-SyncTask.ps1 cùng thư mục).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Sync-SupabaseToLocal.ps1
  .\Sync-SupabaseToLocal.ps1 -BackupOnly
  .\Sync-SupabaseToLocal.ps1 -PgBin "C:\Program Files\PostgreSQL\16\bin"

.NOTES
  Biến môi trường / file cấu hình (theo thứ tự ưu tiên):
    SUPABASE_DB_URL : bắt buộc cho backup. Lấy từ env máy, file .env.ps1 cạnh script
                      này, hoặc .env.local / backend/.env ở repo root.
                      Bắt buộc Session pooler cổng 5432 — cổng 6543 (Transaction) pg_dump sẽ lỗi.
    LOCAL_DB_URL    : đích restore. Mặc định postgresql://postgres:postgres@localhost:5432/tuvung_restore
    PG_BIN          : thư mục chứa pg_dump.exe/pg_restore.exe/psql.exe (mặc định tự dò
                      C:\Program Files\PostgreSQL\<ver>\bin, mới nhất trước).
  File .dump chứa login_users.password_hash — không commit/push, không chia sẻ.
#>
[CmdletBinding()]
param(
  [string]$PgBin = $env:PG_BIN,
  [string]$LocalDbUrl = $env:LOCAL_DB_URL,
  [int]$Keep = 5,
  [switch]$BackupOnly
)

$ErrorActionPreference = 'Stop'
$RepoRoot  = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$BackupDir = Join-Path $RepoRoot 'backups'
$LogFile   = Join-Path $BackupDir 'windows-sync.log'
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

function Write-Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Find-PgBin {
  if ($PgBin) { return $PgBin }
  $candidates = @(Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | ForEach-Object { $_.DirectoryName })
  if ($candidates.Count -gt 0) { return $candidates[0] }
  $cmd = Get-Command 'pg_dump.exe' -ErrorAction SilentlyContinue
  if ($cmd) { return (Split-Path $cmd.Source) }
  return $null
}

function Get-EnvValueFromFile([string]$Path, [string]$Key) {
  if (-not (Test-Path $Path)) { return $null }
  $line = Get-Content $Path | Where-Object { $_ -match "^\s*$Key\s*=" } | Select-Object -Last 1
  if (-not $line) { return $null }
  return ($line -split '=', 2)[1].Trim().Trim('"').Trim("'")
}

function Resolve-SupabaseDbUrl {
  if ($env:SUPABASE_DB_URL) { return $env:SUPABASE_DB_URL }
  $localEnv = Join-Path $PSScriptRoot '.env.ps1'
  if (Test-Path $localEnv) {
    . $localEnv
    if ($env:SUPABASE_DB_URL) { return $env:SUPABASE_DB_URL }
  }
  foreach ($f in @(
    (Join-Path $RepoRoot '.env.local'),
    (Join-Path $RepoRoot 'backend\.env.local'),
    (Join-Path $RepoRoot 'backend\.env'),
    (Join-Path $RepoRoot '.env')
  )) {
    $v = Get-EnvValueFromFile $f 'SUPABASE_DB_URL'
    if ($v) { Write-Log "Đã đọc SUPABASE_DB_URL từ $f"; return $v }
  }
  return $null
}

# ---- Khóa chống chạy chồng: có tiến trình khác đang đồng bộ thì bỏ qua lần này ----
$lockPath = Join-Path $BackupDir 'windows-sync.lock'
try {
  $lockStream = [System.IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
} catch {
  Write-Log 'Đã có lần đồng bộ khác đang chạy (lock) — bỏ qua lần này.'
  exit 0
}

try {
  # ---- Công cụ Postgres ----
  $bin = Find-PgBin
  if (-not $bin -or
      -not (Test-Path (Join-Path $bin 'pg_dump.exe')) -or
      -not (Test-Path (Join-Path $bin 'pg_restore.exe')) -or
      -not (Test-Path (Join-Path $bin 'psql.exe'))) {
    Write-Log "Không tìm thấy pg_dump/pg_restore/psql. Cài PostgreSQL for Windows hoặc đặt PG_BIN trỏ tới thư mục bin."
    exit 1
  }
  $pgDump = Join-Path $bin 'pg_dump.exe'
  $pgRestore = Join-Path $bin 'pg_restore.exe'
  $psql = Join-Path $bin 'psql.exe'
  Write-Log "Dùng công cụ Postgres tại: $bin"

  # ---- Nguồn Supabase ----
  $supabaseUrl = Resolve-SupabaseDbUrl
  if (-not $supabaseUrl) {
    Write-Log 'Thiếu SUPABASE_DB_URL. Đặt trong scripts\windows\.env.ps1 (xem env.ps1.example) — Session pooler cổng 5432.'
    exit 1
  }
  if ($supabaseUrl -notmatch '^postgres(ql)?://') {
    Write-Log 'SUPABASE_DB_URL phải bắt đầu bằng postgresql:// — xem lại connection string.'
    exit 1
  }
  if ($supabaseUrl -match '@[^/]*:6543/') {
    Write-Log 'CẢNH BÁO: URL dùng cổng 6543 (Transaction pooler) — pg_dump thường lỗi. Nên đổi sang Session pooler 5432.'
  }

  # ---- Đích local ----
  if (-not $LocalDbUrl) {
    $LocalDbUrl = 'postgresql://postgres:postgres@localhost:5432/tuvung_restore'
  }

  # ---- Backup ----
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $outName = "tuvung-public-$stamp.dump"
  $outPath = Join-Path $BackupDir $outName
  Write-Log "Đang dump schema public + extensions từ Supabase -> $outPath"

  # Thử tối đa 2 lần, cách nhau 20 giây: mạng/DNS vừa wake sau sleep dễ lỗi thoáng qua.
  $dumpCode = 1
  for ($attempt = 1; $attempt -le 2 -and $dumpCode -ne 0; $attempt++) {
    if ($attempt -gt 1) { Write-Log 'pg_dump lỗi lượt trước — thử lại sau 20 giây...'; Start-Sleep -Seconds 20 }
    $dumpOutput = & $pgDump $supabaseUrl -Fc --no-owner --no-privileges --schema=public --schema=extensions -f $outPath 2>&1
    $dumpCode = $LASTEXITCODE
    $dumpOutput | ForEach-Object { Write-Log "pg_dump: $_" }
  }
  if ($dumpCode -ne 0 -or -not (Test-Path $outPath) -or (Get-Item $outPath).Length -eq 0) {
    if (Test-Path $outPath) { Remove-Item $outPath -Force }
    Write-Log 'pg_dump thất bại — đã xoá file dump dở. Kiểm tra SUPABASE_DB_URL (mật khẩu/host/cổng 5432).'
    exit 1
  }

  # ---- Verify bằng pg_restore --list ----
  $listing = & $pgRestore --list $outPath 2>&1
  if ($LASTEXITCODE -ne 0) {
    Write-Log 'pg_restore --list thất bại — dump hỏng, dừng restore.'
    exit 1
  }
  $tableCount = @($listing | Select-String -Pattern 'TABLE ').Count
  Write-Log "Dump hợp lệ: $tableCount mục TABLE."
  if ($tableCount -eq 0) {
    Write-Log 'Dump không có TABLE nào — dừng.'
    exit 1
  }

  # ---- Checksum .sha256 ----
  $hash = (Get-FileHash -Path $outPath -Algorithm SHA256).Hash.ToLower()
  Set-Content -Path "$outPath.sha256" -Value "$hash  $outName" -Encoding ASCII
  Write-Log "Backup xong: $outPath (checksum ghi kèm). File chứa password_hash — không commit."

  # ---- Giữ $Keep bản gần nhất ----
  Get-ChildItem $BackupDir -Filter 'tuvung-public-*.dump' |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip $Keep |
    ForEach-Object {
      Write-Log "Xoá bản cũ: $($_.Name)"
      Remove-Item $_.FullName -Force
      Remove-Item "$($_.FullName).sha256" -Force -ErrorAction SilentlyContinue
    }

  if ($BackupOnly) { Write-Log 'BackupOnly — bỏ qua restore.'; exit 0 }

  # ---- Tạo DB đích + role Supabase nếu thiếu (như scripts/supabase-backup.sh) ----
  $dbName = ($LocalDbUrl -split '/')[-1].Split('?')[0]
  $serverUrl = $LocalDbUrl -replace '/[^/]+(\?.*)?$', '/postgres$1'
  $exists = & $psql $serverUrl -t -A -c "SELECT 1 FROM pg_database WHERE datname='$dbName'" 2>&1
  if (($exists | Out-String).Trim() -ne '1') {
    Write-Log "Tạo DB local: $dbName"
    & $psql $serverUrl -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE $dbName" | ForEach-Object { Write-Log "psql: $_" }
    if ($LASTEXITCODE -ne 0) { Write-Log 'Không tạo được DB đích — dừng.'; exit 1 }
  }

  $rolesSql = @'
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticator') THEN CREATE ROLE authenticator NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_storage_admin') THEN CREATE ROLE supabase_storage_admin NOLOGIN; END IF;
END $$;
'@
  & $psql $LocalDbUrl -v ON_ERROR_STOP=1 -q -c $rolesSql 2>&1 | ForEach-Object { Write-Log "psql: $_" }
  if ($LASTEXITCODE -ne 0) {
    Write-Log 'CẢNH BÁO: tạo role lỗi (user có thể không phải superuser) — vẫn chạy pg_restore, lỗi POLICY/GRANT nếu có sẽ ở log dưới.'
  }

  # ---- Restore (DESTRUCTIVE với DB local đích: --clean xoá object cũ trước khi nạp) ----
  Write-Log "Đang restore vào DB local '$dbName' (mirror đọc — dữ liệu ghi trực tiếp vào đây sẽ bị thay thế)..."
  $restoreOutput = & $pgRestore --clean --if-exists --no-owner --no-privileges -d $LocalDbUrl $outPath 2>&1
  $restoreCode = $LASTEXITCODE
  $restoreOutput | ForEach-Object { Write-Log "pg_restore: $_" }
  if ($restoreCode -ne 0) {
    Write-Log "pg_restore lỗi (mã $restoreCode) — kiểm tra Postgres local đang chạy, LOCAL_DB_URL đúng, và không có kết nối đang giữ DB."
    exit 1
  }

  Write-Log "Đồng bộ xong: Supabase -> $dbName."
  exit 0
}
finally {
  $lockStream.Dispose()
}
