@echo off
chcp 65001 >nul
title 黑水基地 3D 战术地图 - 本地实时视觉定位
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-live-map.ps1" %*
pause
