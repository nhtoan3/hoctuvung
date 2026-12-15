<#
.SYNOPSIS
  Build bản phát hành WPF app chạy nền (win-x64, self-contained, 1 file exe) vào .\dist-app\.
  Cần .NET SDK 8+ trên máy Windows build; máy chạy exe không cần cài .NET runtime.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Publish-App.ps1

.NOTES
  Sau khi publish: chạy .\dist-app\TuvungSync.App.exe để dùng ngay, hoặc mở
  TuvungSyncAppSetup.iss bằng Inno Setup Compiler rồi Build để có bộ cài.
#>
[CmdletBinding()]
param(
  [string]$Configuration = 'Release',
  [string]$Runtime = 'win-x64'
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
  Write-Host 'Không tìm thấy dotnet. Cài .NET SDK 8+: https://dotnet.microsoft.com/download'
  exit 1
}

$project = Join-Path $PSScriptRoot 'TuvungSync.App\TuvungSync.App.csproj'
$outDir  = Join-Path $PSScriptRoot 'dist-app'
$example = Join-Path $PSScriptRoot 'TuvungSync.App\appsettings.example.json'

Write-Host "Đang publish WPF app ($Configuration, $Runtime, self-contained) -> $outDir"
& dotnet publish $project -c $Configuration -r $Runtime --self-contained true `
  -p:PublishSingleFile=true -p:PublishTrimmed=false -p:EnableCompressionInSingleFile=true -o $outDir
if ($LASTEXITCODE -ne 0) {
  Write-Host "dotnet publish thất bại (mã $LASTEXITCODE)."
  exit 1
}

# Không cần file debug đi kèm bản phát hành.
Get-ChildItem $outDir -Filter '*.pdb' | Remove-Item -Force -ErrorAction SilentlyContinue

# File cấu hình mẫu để người dùng biết các khóa cần điền (không phải cấu hình thật).
if (Test-Path $example) {
  Copy-Item $example (Join-Path $outDir 'appsettings.example.json') -Force
}

# Nếu máy build đang có appsettings.json thật (chứa mật khẩu DB) thì copy sang để chạy thử ngay.
$realConfig = Join-Path $PSScriptRoot 'TuvungSync.App\appsettings.json'
if (Test-Path $realConfig) {
  Copy-Item $realConfig (Join-Path $outDir 'appsettings.json') -Force
  Write-Host 'Đã copy appsettings.json (cấu hình thật) sang dist-app\.'
} else {
  Write-Host 'Chưa có appsettings.json thật — mở app rồi điền trong UI (app tự tạo file cạnh exe).'
}

Write-Host ''
Write-Host "Xong: $outDir\TuvungSync.App.exe"
Write-Host 'Chạy thử:  .\dist-app\TuvungSync.App.exe'
Write-Host 'Bộ cài:    mở TuvungSyncAppSetup.iss bằng Inno Setup Compiler rồi Build (ra installer\TuvungSyncAppSetup.exe).'
