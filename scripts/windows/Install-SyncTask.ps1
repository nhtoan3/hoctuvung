<#
.SYNOPSIS
  Đăng ký Task Scheduler "Tuvung Supabase Sync": mỗi 6 giờ chạy Sync-SupabaseToLocal.ps1.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Install-SyncTask.ps1
  .\Install-SyncTask.ps1 -Hours 1

.NOTES
  Task chạy khi người dùng đã đăng nhập (không lưu mật khẩu Windows).
  StartWhenAvailable: máy sleep/tắt quá giờ hẹn thì chạy bù ngay khi mở lại.
#>
[CmdletBinding()]
param(
  [string]$TaskName = 'Tuvung Supabase Sync',
  [int]$Hours = 6,
  [string]$ScriptPath = (Join-Path $PSScriptRoot 'Sync-SupabaseToLocal.ps1')
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $ScriptPath)) {
  Write-Host "Không thấy script: $ScriptPath"
  exit 1
}
$ScriptPath = (Resolve-Path $ScriptPath).Path

$action    = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$ScriptPath`""
$trigger   = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) `
  -RepetitionInterval (New-TimeSpan -Hours $Hours) `
  -RepetitionDuration (New-TimeSpan -Days 3650)
$settings  = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger `
  -Settings $settings -Principal $principal -Force `
  -Description 'Moi 6 gio: pg_dump Supabase -> restore Postgres local tuvung_restore. Script: scripts\windows\Sync-SupabaseToLocal.ps1' | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host "Đã đăng ký task '$TaskName' (lặp mỗi $Hours giờ)."
Write-Host "Lần chạy kế tiếp: $($info.NextRunTime)"
Write-Host 'Kiểm tra: Task Scheduler Library -> Tuvung Supabase Sync; chạy thử ngay bằng nút Run / Start-ScheduledTask.'
