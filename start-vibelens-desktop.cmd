@echo off
setlocal
cd /d "%~dp0"
title VibeLens Desktop

set "APP=release\VibeLens-0.2.1-portable.exe"
if exist "%APP%" (
  start "" "%APP%"
  exit /b 0
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Install Node.js with npm to run this source checkout.
  pause
  exit /b 1
)
if not exist "node_modules\electron\dist\electron.exe" (
  call npm ci
  if errorlevel 1 exit /b 1
)
echo [INFO] Starting the current desktop workspace from source.
call npm run desktop
exit /b %errorlevel%
