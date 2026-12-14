<#
.SYNOPSIS
  Build bản phát hành win-x64 (self-contained, 1 file exe) vào .\publish\ bằng dotnet publish.
  Cần .NET SDK 8+ trên máy build (máy Windows đích hoặc máy dev bất kỳ).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Publish.ps1
#>
[CmdletBinding()]
param([string]$Configuration = 'Release')

$ErrorActionPreference = 'Stop'

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
  Write-Host 'Không tìm thấy dotnet. Cài .NET SDK 8+: https://dotnet.microsoft.com/download'
  exit 1
}

$project = Join-Path $PSScriptRoot 'TuvungSyncService\TuvungSyncService.csproj'
$outDir  = Join-Path $PSScriptRoot 'publish'

Write-Host "Đang publish ($Configuration, win-x64, self-contained) -> $outDir"
& dotnet publish $project -c $Configuration -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -o $outDir
if ($LASTEXITCODE -ne 0) {
  Write-Host "dotnet publish thất bại (mã $LASTEXITCODE)."
  exit 1
}

Write-Host ''
Write-Host 'Xong: publish\TuvungSyncService.exe'
Write-Host 'Bước tiếp: copy appsettings.example.json thành appsettings.json trong publish\, điền SupabaseDbUrl, rồi chạy Install-Service.ps1 (Run as administrator).'
