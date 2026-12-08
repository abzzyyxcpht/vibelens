@echo off
setlocal
cd /d "%~dp0"
title VibeLens

where node >nul 2>nul
if errorlevel 1 goto no_node

if not exist "node_modules" (
  echo [1/3] Installing dependencies...
  call npm install
  if errorlevel 1 goto install_fail
)

echo [2/3] Building production bundle...
call npm run build
if errorlevel 1 goto build_fail

echo [3/3] Starting http://localhost:4173
echo The browser will open in 2 seconds. Close this window or press Ctrl+C to stop.
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:4173"
call npm run preview -- --port 4173
echo.
echo Server stopped. Press any key to close.
pause >nul
exit /b 0

:no_node
echo [ERROR] Node.js not found. Install Node.js 20+ from https://nodejs.org/
pause
exit /b 1

:install_fail
echo [ERROR] npm install failed. Check your network or proxy.
pause
exit /b 1

:build_fail
echo [ERROR] Build failed. See the log above.
pause
exit /b 1
