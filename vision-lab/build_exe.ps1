param(
  [switch]$OneFile,
  [switch]$SkipWebBuild
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

if (-not $SkipWebBuild) {
  Write-Host "[1/3] Building frontend bundle (apps/web/dist)..." -ForegroundColor Cyan
  & "$RepoRoot\apps\web\node_modules\.bin\vite.cmd" build --config "$RepoRoot\apps\web\vite.config.ts" "$RepoRoot\apps\web"
  if ($LASTEXITCODE -ne 0) { throw "Frontend Vite build failed" }
}

$DistRoot = Join-Path $RepoRoot "dist"
$BuildRoot = Join-Path $RepoRoot "build\pyinstaller"
$IconPath = Join-Path $RepoRoot "apps\desktop\src-tauri\icons\icon.ico"

$ModeFlag = if ($OneFile) { "--onefile" } else { "--onedir" }
$AppName = "BlackwaterMap"

Write-Host "[2/3] Packaging Windows executable via PyInstaller ($ModeFlag)..." -ForegroundColor Cyan
$pyiArgs = @(
  "--noconfirm",
  "--clean",
  $ModeFlag,
  "--windowed",
  "--name", $AppName,
  "--distpath", $DistRoot,
  "--workpath", $BuildRoot,
  "--specpath", $BuildRoot,
  "--paths", (Join-Path $RepoRoot "vision-lab"),
  "--collect-all", "webview",
  "--collect-all", "clr_loader",
  "--collect-all", "pythonnet",
  "--hidden-import", "aiohttp",
  "--hidden-import", "mss",
  "--hidden-import", "cv2",
  "--hidden-import", "numpy",
  "--add-data", "$RepoRoot\apps\web\dist;apps\web\dist",
  "--add-data", "$RepoRoot\maps\blackwater\v1.0.0;maps\blackwater\v1.0.0",
  "--add-data", "$RepoRoot\generated\blackwater\v1.0.0;generated\blackwater\v1.0.0"
)
if (Test-Path $IconPath) {
  $pyiArgs += @("--icon", $IconPath)
}
$pyiArgs += (Join-Path $RepoRoot "vision-lab\live_server.py")

& pyinstaller @pyiArgs
if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed" }

if (-not $OneFile) {
  $OutDir = Join-Path $DistRoot $AppName
  $ZipPath = Join-Path $DistRoot "BlackwaterMap-win64-preview.zip"
  if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
  Write-Host "[3/3] Archiving portable zip -> $ZipPath ..." -ForegroundColor Cyan
  Compress-Archive -Path $OutDir -DestinationPath $ZipPath -CompressionLevel Optimal
  $ZipSizeMb = [Math]::Round((Get-Item $ZipPath).Length / 1MB, 1)
  Write-Host "DONE! Portable exe: $OutDir\$AppName.exe" -ForegroundColor Green
  Write-Host "DONE! Release zip : $ZipPath ($ZipSizeMb MB)" -ForegroundColor Green
} else {
  $ExePath = Join-Path $DistRoot "$AppName.exe"
  $ExeSizeMb = [Math]::Round((Get-Item $ExePath).Length / 1MB, 1)
  Write-Host "DONE! Single-file exe: $ExePath ($ExeSizeMb MB)" -ForegroundColor Green
}
