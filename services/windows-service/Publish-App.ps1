<#
.SYNOPSIS
  Build bản phát hành WPF app chạy nền (win-x64, self-contained) vào .\dist-app\.
  Cần .NET SDK 8+ trên máy Windows build.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Publish-App.ps1
#>
[CmdletBinding()]
param([string]$Configuration = 'Release')

$ErrorActionPreference = 'Stop'

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
  Write-Host 'Không tìm thấy dotnet. Cài .NET SDK 8+: https://dotnet.microsoft.com/download'
  exit 1
}

$project = Join-Path $PSScriptRoot 'TuvungSync.App\TuvungSync.App.csproj'
$outDir  = Join-Path $PSScriptRoot 'dist-app'

Write-Host "Đang publish WPF app ($Configuration, win-x64, self-contained) -> $outDir"
& dotnet publish $project -c $Configuration -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -o $outDir
if ($LASTEXITCODE -ne 0) {
  Write-Host "dotnet publish thất bại (mã $LASTEXITCODE)."
  exit 1
}

$pdb = Join-Path $outDir 'TuvungSync.App.pdb'
if (Test-Path $pdb) { Remove-Item $pdb -Force }

$example = Join-Path $PSScriptRoot 'TuvungSync.App\appsettings.example.json'
if (Test-Path $example) {
  Copy-Item $example (Join-Path $outDir 'appsettings.example.json') -Force
}

Write-Host ''
Write-Host 'Xong: dist-app\TuvungSync.App.exe'
Write-Host 'Tiếp theo: tạo bộ cài bằng Inno Setup (TuvungSyncAppSetup.iss) hoặc chạy trực tiếp TuvungSync.App.exe.'
