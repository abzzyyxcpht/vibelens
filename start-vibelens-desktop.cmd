@echo off
setlocal
cd /d "%~dp0"
title VibeLens Desktop

set "APP=release\VibeLens-0.1.0-portable.exe"
if exist "%APP%" (
  start "" "%APP%"
  exit /b 0
)

echo [INFO] Desktop build not found.
echo Build it with: npm install ^&^& npm run desktop:pack
echo Or run the web version with start-vibelens.cmd
pause
exit /b 1
