<#
.SYNOPSIS
  Gỡ Windows Service "Tuvung Supabase Sync". Cần quyền Administrator.
#>
[CmdletBinding()]
param([string]$ServiceName = 'TuvungSync')

$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Cần quyền Administrator: mở PowerShell bằng "Run as administrator" rồi chạy lại.'
  exit 1
}

if (-not (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue)) {
  Write-Host "Service '$ServiceName' không tồn tại — không có gì để gỡ."
  exit 0
}

Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
& sc.exe delete $ServiceName
Write-Host "Đã gỡ service '$ServiceName'. (Thư mục publish\ và backups\ vẫn giữ nguyên trên đĩa.)"
