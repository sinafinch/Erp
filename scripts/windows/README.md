# نصب و به‌روزرسانی خودکار روی Windows Server

دو فایل bat هست:

- `setup.bat`: نصب اولیه (یک بار)
- `update.bat`: اجرای به‌روزرسانی (هر ۵ ساعت خودکار اجرا می‌شود)

## نصب اولیه

فایل‌های این پوشه را روی سرور کپی کن و `setup.bat` را با راست‌کلیک و «Run as administrator» اجرا کن. `setup.bat` این کارها را انجام می‌دهد:

1. اگر پوشه پیش‌فرض `C:\chapkhane-erp` کلون گیت نبود، ریپو را از گیت‌هاب کلون می‌کند (اگر ریپو خصوصی است، با اکانت یا توکن گیت‌هاب وارد شو).
2. اگر `.env` نباشد، از `.env.example` می‌سازد و Notepad را باز می‌کند تا مقادیر را پر کنی و ذخیره کنی.
3. `npm install`
4. `npm run db:migrate`
5. `npm run db:seed` (کاربر ادمین را فقط وقتی هیچ کاربری نیست می‌سازد)
6. `npm run build`
7. تسک زمان‌بند «ChapKhane ERP Auto Update» را می‌سازد که هر ۵ ساعت `update.bat` را اجرا می‌کند.
8. سرور را روی پورت 3000 پنهان اجرا می‌کند.

اگر می‌خواهی پروژه در پوشه دیگری نصب شود، در cmd این را اجرا کن:

```bat
setup.bat D:\erp
```

## به‌روزرسانی خودکار

تسک هر ۵ ساعت `update.bat` را اجرا می‌کند و `update.bat` اسکریپت `auto-update.ps1` را صدا می‌زند. این اسکریپت:

1. `git fetch origin main` و اگر کامیت جدید بود `git pull --ff-only`
2. اگر `package.json` یا `package-lock.json` عوض شده بود `npm install`
3. `npm run db:migrate`
4. `npm run build`
5. سرور را روی پورت 3000 ری‌استارت می‌کند

اگر در هر مرحله خطایی رخ دهد، همان‌جا می‌ایستد و سرور فعلی را نمی‌بندد. لاگ در `.data\logs\auto-update.log` و لاگ سرور در `.data\logs\server.log` نوشته می‌شود.

برای اجرای دستی با پنجره باز (تا نتیجه را ببینی):

```bat
update.bat -pause
```

`update.bat` هر آرگومانی را به `auto-update.ps1` پاس می‌دهد. مثلاً:

```bat
update.bat -NoRestart -pause
update.bat -RestartCommand "pm2 restart erp" -pause
```

## نکته‌ها

- **تغییرات محلی:** فقط تغییر فایل‌های تراک‌شده (فایل‌هایی که گیت دنبال می‌کند) جلوی `git pull` را می‌گیرد. فایل‌های اضافه و تراک‌نشده مثل `.env`، `.data` و فایل‌های موقت جلوی پول را نمی‌گیرند. اگر فایل کدی را دستی عوض کرده باشی، در لاگ می‌نویسد کدام فایل‌ها تغییر کرده‌اند؛ یا کامیت کن یا `git stash` بزن.
- **SYSTEM یا اکانت کاربر؟** اگر `git`، `node` و `npm` در PATH سیستم باشند (نصب برای همه کاربران)، اجرا با SYSTEM خوب است. اگر با `nvm-windows` در پروفایل کاربر نصب شده‌اند، SYSTEM آن‌ها را پیدا نمی‌کند. در این حالت در Task Scheduler تسک را با اکانت خودت بساز و گزینه «Run whether user is logged on or not» را بزن.
- **سرور را جای دیگری مدیریت می‌کنی؟** مثلاً با PM2، NSSM یا یک سرویس ویندوز. در این حالت نباید اسکریپت خودش سرور را روی پورت ری‌استارت کند. `update.bat` آرگومان‌ها را به اسکریپت پاس می‌دهد؛ در Task Scheduler تسک «ChapKhane ERP Auto Update» را باز کن، در تب Actions روی Edit بزن و در کادر Add arguments یکی از این‌ها را بنویس:
  - `-NoRestart` تا ری‌استارت را خودت یا سرویس/PM2 انجام دهد
  - `-RestartCommand "pm2 restart erp"` تا بعد از آپدیت این دستور اجرا شود (نام و دستور خودت را بگذار)

  یا تسک را با cmd دوباره بساز (مسیر را با پوشه خودت عوض کن):
  ```powershell
  schtasks /Create /TN "ChapKhane ERP Auto Update" /SC HOURLY /MO 5 /TR "\"C:\chapkhane-erp\scripts\windows\update.bat\" -NoRestart" /RU "SYSTEM" /RL HIGHEST /F
  ```

  همین آرگومان‌ها را می‌توانی به اجرای دستی هم بدهی: `update.bat -NoRestart -pause`
- **توقف تسک:**
  ```powershell
  schtasks /Delete /TN "ChapKhane ERP Auto Update" /F
  ```
