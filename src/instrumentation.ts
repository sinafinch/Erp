/**
 * Runs once when the Node.js server of the app starts. It starts the automatic
 * database backup: 20 seconds after start, then every 30 minutes it checks
 * whether a backup is due (BACKUP_INTERVAL_HOURS, default 24 hours). Old
 * backups are removed after each new one (BACKUP_KEEP, default 14).
 *
 * Set DISABLE_BACKUP_SCHEDULER=1 to turn the automatic backup off.
 * `npm run db:backup` still works in every case.
 */

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const FIRST_DELAY_MS = 20 * 1000;

type BackupGlobals = typeof globalThis & { __chapkhaneBackupStarted?: boolean };

async function runBackupCheck(): Promise<void> {
  try {
    const [{ getDb }, backup] = await Promise.all([
      import("./db/client"),
      import("./modules/settings/backup"),
    ]);
    const db = await getDb();
    const outcome = await backup.runScheduledBackupIfDue(db);
    if (outcome.ran && outcome.result) {
      console.log(
        `[backup] پشتیبان خودکار ساخته شد: ${outcome.result.filePath} (${outcome.result.tableCount} جدول، ${outcome.result.rowCount} سطر)` +
          (outcome.removedOld > 0 ? ` — ${outcome.removedOld} پشتیبان قدیمی حذف شد` : ""),
      );
    } else if (outcome.reason === "failed") {
      console.error(`[backup] پشتیبان خودکار ساخته نشد: ${outcome.error ?? "خطای نامشخص"}`);
    }
  } catch (error) {
    console.error("[backup] خطا در بررسی پشتیبان خودکار:", error);
  }
}

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.DISABLE_BACKUP_SCHEDULER?.trim() === "1") return;

  const globals = globalThis as BackupGlobals;
  if (globals.__chapkhaneBackupStarted) return;
  globals.__chapkhaneBackupStarted = true;

  const first = setTimeout(() => {
    void runBackupCheck();
  }, FIRST_DELAY_MS);
  first.unref?.();

  const timer = setInterval(() => {
    void runBackupCheck();
  }, CHECK_INTERVAL_MS);
  timer.unref?.();
}
