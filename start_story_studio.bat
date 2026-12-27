@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [Story Studio] Please install Node.js 20 or newer.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:4173"
node tools\story-studio\server.js
if errorlevel 1 pause
