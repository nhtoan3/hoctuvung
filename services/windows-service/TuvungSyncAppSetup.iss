; Inno Setup script cho WPF app Tuvung Sync chay nen.
; Build truoc: .\Publish-App.ps1  (sinh dist-app\TuvungSync.App.exe)
; Sau do mo file nay bang Inno Setup Compiler va Build.

#define MyAppName "Tuvung Sync"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "Tuvung"
#define MyAppExeName "TuvungSync.App.exe"

[Setup]
AppId={{7A4C8D92-2E42-4C7A-9E7B-9A0D3B8F51C6}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\Tuvung\SyncApp
DefaultGroupName=Tuvung Sync
DisableProgramGroupPage=yes
PrivilegesRequired=admin
OutputDir=installer
OutputBaseFilename=TuvungSyncAppSetup
Compression=lzma
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Tao shortcut ngoai Desktop"; GroupDescription: "Shortcut them:"; Flags: unchecked

[Dirs]
Name: "{commonappdata}\Tuvung\backups"; Permissions: users-modify

[Files]
Source: "dist-app\TuvungSync.App.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist-app\appsettings.example.json"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Tuvung Sync"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Chay nen Tuvung Sync"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--background"
Name: "{autodesktop}\Tuvung Sync"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--background"; Description: "Chay nen Tuvung Sync"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "taskkill.exe"; Parameters: "/IM TuvungSync.App.exe /F"; Flags: runhidden; RunOnceId: "KillTuvungSyncApp"
