<#
.SYNOPSIS
  Cài Windows Service "Tuvung Supabase Sync" trỏ tới dist\TuvungSyncService.exe
  (exe đã đóng gói sẵn trong repo), tự khởi động cùng Windows, tự restart khi
  crash. Cần chạy PowerShell bằng quyền Administrator (Run as administrator).

.EXAMPLE
  # sửa dist\appsettings.json trước ...
  powershell -ExecutionPolicy Bypass -File .\Install-Service.ps1
#>
[CmdletBinding()]
param(
  [string]$ServiceName = 'TuvungSync',
  [string]$DisplayName = 'Tuvung Supabase Sync',
  [string]$ExePath = (Join-Path $PSScriptRoot 'dist\TuvungSyncService.exe')
)

$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Cần quyền Administrator: mở PowerShell bằng "Run as administrator" rồi chạy lại.'
  exit 1
}

if (-not (Test-Path $ExePath)) {
  Write-Host "Không thấy exe: $ExePath — hãy git pull bản mới nhất (exe đóng gói trong dist\) hoặc chạy .\Publish.ps1 để build lại."
  exit 1
}
$ExePath = (Resolve-Path $ExePath).Path

if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
  Write-Host "Service '$ServiceName' đã tồn tại — dừng và xoá bản cũ trước khi cài lại..."
  Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
  & sc.exe delete $ServiceName | Out-Null
  Start-Sleep -Seconds 2
}

New-Service -Name $ServiceName -BinaryPathName "`"$ExePath`"" `
  -DisplayName $DisplayName -StartupType Automatic `
  -Description 'Moi 6 gio: pg_dump Supabase (Session pooler 5432) -> restore Postgres local (tuvung_restore).' | Out-Null

# Tự khởi động lại khi crash (3 lần, cách nhau 60 giây, đếm lại sau 1 ngày)
& sc.exe failure $ServiceName reset= 86400 actions= restart/60000/restart/60000/restart/60000 | Out-Null

Start-Service -Name $ServiceName
Start-Sleep -Seconds 2
$svc = Get-Service -Name $ServiceName
Write-Host "Đã cài service '$ServiceName' — trạng thái: $($svc.Status)"
Write-Host 'Kiểm tra: services.msc tìm "Tuvung Supabase Sync"; log ở dist\backups\service-sync.log và Event Viewer (Windows Logs > Application).'
