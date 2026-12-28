# Blackwater Base 3D Tactical Map - Local Real-Time Vision Launcher (Windows)
# Strictly read-only external minimap ROI capture on 127.0.0.1.

param(
  [int]$Port = 17420,
  [double]$Fps = 12,
  [ValidateSet("app", "browser", "none")]
  [string]$WindowMode = "app",
  [switch]$OnTop
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$DistIndex = Join-Path $RepoRoot "apps\web\dist\index.html"

if (-not (Test-Path $DistIndex)) {
  Write-Host "[Blackwater] 未找到前端构建产物，正在执行首次构建..." -ForegroundColor Yellow
  Push-Location $RepoRoot
  try {
    & pnpm.cmd --filter @blackwater/web build
  } finally {
    Pop-Location
  }
}

$PyArgs = @(
  (Join-Path $RepoRoot "vision-lab\live_server.py"),
  "--port", "$Port",
  "--fps", "$Fps",
  "--window-mode", "$WindowMode"
)
if ($OnTop) {
  $PyArgs += "--on-top"
}

& python @PyArgs
