@echo off
setlocal EnableExtensions

rem One-time setup on a Windows server.
rem Usage: setup.bat [target folder]   (default: C:\chapkhane-erp)
rem Does: clone repo, create .env, npm install, db migrate, db seed, build, start server, register task.

set "REPO_URL=https://github.com/sinafinch/Erp.git"
set "TASK_NAME=ChapKhane ERP Auto Update"
set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=C:\chapkhane-erp"

echo === ChapKhane ERP setup ===
echo Target folder: %TARGET%
echo.

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Run this file as Administrator. Right click it and choose "Run as administrator".
  pause
  exit /b 1
)

where git >nul 2>&1
if errorlevel 1 (
  echo [ERROR] git was not found in PATH. Install Git for Windows first.
  pause
  exit /b 1
)

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] node was not found in PATH. Install Node.js LTS first.
  pause
  exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found in PATH. Install Node.js LTS first.
  pause
  exit /b 1
)

if not exist "%TARGET%\.git" (
  if exist "%TARGET%" (
    dir /b "%TARGET%" | findstr "^" >nul
    if not errorlevel 1 (
      echo [ERROR] "%TARGET%" exists and is not a git clone of the project.
      echo Delete it, or pass another folder, for example: setup.bat D:\erp
      pause
      exit /b 1
    )
  )
  echo Cloning %REPO_URL% into %TARGET% ...
  git clone "%REPO_URL%" "%TARGET%"
  if errorlevel 1 (
    echo [ERROR] git clone failed. Check the network and your GitHub login or token.
    pause
    exit /b 1
  )
)

cd /d "%TARGET%"
if errorlevel 1 (
  echo [ERROR] Cannot open folder "%TARGET%".
  pause
  exit /b 1
)

if not exist ".env" (
  copy /y ".env.example" ".env" >nul
  echo.
  echo No .env file. Created one from .env.example.
  echo Edit the values in Notepad, save the file, then close Notepad to continue.
  start /wait notepad ".env"
)

echo.
echo [1/5] npm install ...
call npm install --no-audit --no-fund
if errorlevel 1 goto fail

echo.
echo [2/5] Database migrations ...
call npm run db:migrate
if errorlevel 1 goto fail

echo.
echo [3/5] Seed first admin user, skipped if users already exist ...
call npm run db:seed
if errorlevel 1 goto fail

echo.
echo [4/5] Build ...
call npm run build
if errorlevel 1 goto fail

echo.
echo [5/5] Register scheduled task, every 5 hours ...
set "UPDATE_BAT=%TARGET%\scripts\windows\update.bat"
schtasks /Create /TN "%TASK_NAME%" /SC HOURLY /MO 5 /TR "\"%UPDATE_BAT%\"" /RU "SYSTEM" /RL HIGHEST /F
if errorlevel 1 (
  echo [WARN] Could not register the scheduled task. Create it manually in Task Scheduler.
)

echo.
echo Starting server on port 3000 ...
if not exist ".data\logs" mkdir ".data\logs"
powershell -NoProfile -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c npm run start >> .data\logs\server.log 2>&1' -WorkingDirectory '%TARGET%' -WindowStyle Hidden"
timeout /t 5 /nobreak >nul

echo.
echo === Setup finished ===
echo App:        http://localhost:3000
echo Update log: %TARGET%\.data\logs\auto-update.log
echo Server log: %TARGET%\.data\logs\server.log
echo The server is updated automatically every 5 hours.
pause
exit /b 0

:fail
echo.
echo [ERROR] Setup failed. Read the error above, fix it, then run setup.bat again.
pause
exit /b 1
