; Inno Setup script cho WPF app Tuvung Sync chay nen.
; Build truoc: .\Publish-App.ps1  (sinh dist-app\TuvungSync.App.exe)
; Sau do mo file nay bang Inno Setup Compiler va Build.

#define MyAppName "Tuvung Sync"
#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif
#define MyAppPublisher "Tuvung"
#define MyAppExeName "TuvungSync.App.exe"

[Setup]
AppId={{7A4C8D92-2E42-4C7A-9E7B-9A0D3B8F51C6}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\Tuvung\SyncApp
DefaultGroupName=Tuvung Sync
DisableProgramGroupPage=yes
; Cài vào Program Files cần admin; người dùng vẫn có thể chọn cài riêng cho mình.
PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=installer
OutputBaseFilename=TuvungSyncAppSetup
Compression=lzma
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#MyAppName}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
; Inno Setup 6 mặc định có sẵn bộ ngôn ngữ tiếng Anh. Muốn giao diện cài đặt tiếng Việt,
; thêm dòng dưới (bỏ dấu ;) và đặt Vietnamese lên trước:
; Name: "vi"; MessagesFile: "compiler:Languages\Vietnamese.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Tao shortcut ngoai Desktop"; GroupDescription: "Shortcut them:"; Flags: unchecked

[Dirs]
; Cấu hình + backup nằm trong ProgramData để user thường ghi được; giữ lại khi gỡ cài đặt.
Name: "{commonappdata}\Tuvung"; Permissions: users-modify; Flags: uninsneveruninstall
Name: "{commonappdata}\Tuvung\backups"; Permissions: users-modify; Flags: uninsneveruninstall

[Files]
Source: "dist-app\TuvungSync.App.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist-app\appsettings.example.json"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Tuvung Sync"; Filename: "{app}\{#MyAppExeName}"; Comment: "Mở cửa sổ cấu hình đồng bộ"
Name: "{group}\Chay nen Tuvung Sync"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--background"; Comment: "Chạy nền ở khay hệ thống"
Name: "{autodesktop}\Tuvung Sync"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--background"; Description: "Chay nen Tuvung Sync"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill.exe"; Parameters: "/IM TuvungSync.App.exe /F"; Flags: runhidden; RunOnceId: "KillTuvungSyncApp"
