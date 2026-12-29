# به‌روزرسانی خودکار روی Windows Server

اسکریپت `auto-update.ps1` هر بار اجرا شود این کارها را انجام می‌دهد:

1. `git fetch origin main` و اگر کامیت جدید بود `git pull --ff-only`
2. اگر `package.json` یا `package-lock.json` عوض شده بود `npm install`
3. `npm run db:migrate`
4. `npm run build`
5. سرور را روی پورت 3000 ری‌استارت می‌کند (پروسه شنونده پورت را می‌بندد و `npm run start` را پنهان اجرا می‌کند)

اگر در هر مرحله خطایی رخ دهد، همان‌جا می‌ایستد و سرور فعلی را نمی‌بندد. لاگ در `.data\logs\auto-update.log` و لاگ سرور در `.data\logs\server.log` نوشته می‌شود.

## راه‌اندازی (یک بار)

1. روی سرور، در پوشه پروژه، این را اجرا کن تا اسکریپت و آخرین تغییرات برسد:
   ```powershell
   git pull
   ```
2. اگر پوشه پروژه جای دیگری است، مسیرش را یادداشت کن (مثلاً `C:\erp`).
3. یک بار دستی تست کن (پروسه فعلی سرور را می‌بندد و دوباره بالا می‌آورد):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\erp\scripts\windows\auto-update.ps1
   ```
4. زمان‌بند بساز. در PowerShell با دسترسی Administrator (مسیر را با پوشه خودت عوض کن):
   ```powershell
   schtasks /Create /TN "ChapKhane ERP Auto Update" /SC MINUTE /MO 5 /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\erp\scripts\windows\auto-update.ps1" /RU "SYSTEM" /RL HIGHEST /F
   ```
   این تسک هر ۵ دقیقه اجرا می‌شود.

## نکته‌ها

- **SYSTEM یا اکانت کاربر؟** اگر `git`، `node` و `npm` برای همه کاربران نصب شده‌اند (در PATH سیستم)، اجرا با SYSTEM خوب است. اگر با `nvm-windows` در پروفایل کاربر نصب شده‌اند، SYSTEM آن‌ها را پیدا نمی‌کند. در این حالت در Task Scheduler تسک را با اکانت خودت بساز و گزینه «Run whether user is logged on or not» را بزن.
- **سرور را جای دیگری مدیریت می‌کنی؟** مثلاً با PM2، NSSM یا یک سرویس ویندوز. در این حالت ری‌استارت خودکار پورت را نکن. به جای آن با دستور زیر تسک را بساز:
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File C:\erp\scripts\windows\auto-update.ps1 -NoRestart
  ```
  و ری‌استارت را به سرویس/PM2 بسپار، یا دستور ری‌استارت خودت را با `-RestartCommand "..."` بده.
- **تغییرات محلی:** اگر روی سرور فایل کد را دستی عوض کرده باشی، `git pull` انجام نمی‌شود و در لاگ می‌نویسد کدام فایل‌ها تغییر کرده‌اند. یا کامیت کن یا `git stash` بزن. فایل `.env` و دیتابیس `.data` پوش نمی‌شوند و مشکل ایجاد نمی‌کنند.
- **توقف تسک:**
  ```powershell
  schtasks /Delete /TN "ChapKhane ERP Auto Update" /F
  ```
