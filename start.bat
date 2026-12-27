@echo off
setlocal
title Chapkhane ERP
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed.
  echo Install Node.js 22 from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing packages...
  call npm ci
  if errorlevel 1 goto fail
)

if not defined DATABASE_URL if not exist ".data\pglite" (
  echo Preparing the local database for the first run...
  call npm run db:setup
  if errorlevel 1 goto fail
)

echo Building the app...
call npm run build
if errorlevel 1 goto fail

echo Starting the server in a new window...
start "Chapkhane ERP Server" cmd /k "npm run start"

echo Waiting for the server...
set tries=0
:wait
curl.exe -s -o nul --max-time 2 http://127.0.0.1:3000/login
if not errorlevel 1 goto open
set /a tries+=1
if %tries% geq 60 goto timeout
timeout /t 1 /nobreak >nul
goto wait

:open
start "" "http://localhost:3000"
exit /b 0

:timeout
echo The server did not answer in 60 seconds. Check the server window.
pause
exit /b 1

:fail
echo Something failed. Read the messages above.
pause
exit /b 1
