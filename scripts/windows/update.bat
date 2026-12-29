@echo off
setlocal
rem Runs the auto-update script.
rem All arguments are passed to auto-update.ps1, for example:
rem   update.bat -NoRestart
rem   update.bat -RestartCommand "pm2 restart erp"
rem Use "update.bat -pause" to keep the window open and see the result.

set "PAUSE_FLAG="
set "ARGS="

:parse
if "%~1"=="" goto run
if /i "%~1"=="-pause" goto setpause
set "ARGS=%ARGS% "%~1""
shift
goto parse

:setpause
set "PAUSE_FLAG=1"
shift
goto parse

:run
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0auto-update.ps1" %ARGS%
set "RC=%ERRORLEVEL%"
if defined PAUSE_FLAG pause
exit /b %RC%
