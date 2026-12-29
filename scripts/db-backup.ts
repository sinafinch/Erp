import "dotenv/config";
import { createDb } from "../src/db/client";
import { createDatabaseBackup } from "../src/modules/settings/backup";

/**
 * Backup of the whole database into one JSON file.
 * Works for both the local PGlite database and a cloud PostgreSQL (DATABASE_URL).
 * Usage: npm run db:backup   (BACKUP_DIR changes the folder; default .data/backups)
 * Uploaded files are not inside the database: back up UPLOAD_DIR the same way,
 * or use STORAGE_DRIVER=s3 so the files already live in cloud storage.
 * The app server also runs this backup automatically (see src/instrumentation.ts).
 */

const handle = await createDb();
try {
  const result = await createDatabaseBackup(handle.db);
  console.log(
    `پشتیبان ساخته شد: ${result.filePath} (${result.tableCount} جدول، ${result.rowCount} سطر)`,
  );
} finally {
  await handle.close();
}
