@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js, then run this file again.
  pause
  exit /b 1
)
powershell -NoProfile -Command "try { Invoke-RestMethod -Uri 'http://localhost:8000/api/me' -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if not errorlevel 1 (
  start "" "http://localhost:8000/"
  exit /b 0
)
node server.js --open
pause
