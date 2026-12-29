@echo off
setlocal
rem Runs the auto-update script. Use "update.bat -pause" to keep the window open.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0auto-update.ps1"
set "RC=%ERRORLEVEL%"
if /i "%~1"=="-pause" pause
exit /b %RC%
