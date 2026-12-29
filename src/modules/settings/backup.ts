import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "../../db/client";

/**
 * Database backup into one JSON file. Shared by `npm run db:backup` and the
 * automatic backup inside the app server (src/instrumentation.ts).
 * Works for both the local PGlite database and a cloud PostgreSQL (DATABASE_URL).
 *
 * Environment:
 *   BACKUP_DIR             folder of the backup files; default .data/backups
 *   BACKUP_KEEP            how many backup files to keep; default 14; 0 = keep all
 *   BACKUP_INTERVAL_HOURS  hours between automatic backups; default 24; 0 = off
 * Uploaded files are not inside the database: back up UPLOAD_DIR the same way,
 * or use STORAGE_DRIVER=s3 so the files already live in cloud storage.
 */

type Row = Record<string, unknown>;

export const BACKUP_FILE_PREFIX = "backup-";
export const BACKUP_FILE_SUFFIX = ".json";

function toRows(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  const withRows = result as { rows?: unknown };
  return Array.isArray(withRows?.rows) ? (withRows.rows as Row[]) : [];
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  return value;
}

function timestamp(now: Date): string {
  const parts = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return parts.replace("T", "-");
}

/** Folder of the backup files. */
export function backupDir(): string {
  return path.resolve(process.env.BACKUP_DIR?.trim() || path.join(".data", "backups"));
}

function positiveInt(raw: string | undefined, fallback: number, allowZero: boolean): number {
  const text = (raw ?? "").trim();
  if (text === "") return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return fallback;
  if (!allowZero && value === 0) return fallback;
  return Math.floor(value);
}

/** Number of backup files to keep. 0 = keep all. */
export function backupKeep(): number {
  return positiveInt(process.env.BACKUP_KEEP, 14, true);
}

/** Hours between automatic backups. 0 = automatic backup is off. */
export function backupIntervalHours(): number {
  return positiveInt(process.env.BACKUP_INTERVAL_HOURS, 24, true);
}

export type BackupResult = {
  fileName: string;
  filePath: string;
  tableCount: number;
  rowCount: number;
  createdAt: Date;
};

/** Dumps the whole database into a new JSON file in the backup folder. */
export async function createDatabaseBackup(
  db: Db,
  options: { dir?: string; now?: Date } = {},
): Promise<BackupResult> {
  const now = options.now ?? new Date();
  const tableRows = toRows(
    await db.execute(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
    ),
  );
  const tableNames = tableRows
    .map((row) => String(row.table_name ?? ""))
    .filter((name) => /^[a-z0-9_]+$/.test(name));
  if (tableNames.length === 0) {
    throw new Error("هیچ جدولی در دیتابیس پیدا نشد. اول npm run db:migrate را اجرا کنید.");
  }

  const tables: Record<string, Row[]> = {};
  let rowCount = 0;
  for (const name of tableNames) {
    const rows = toRows(await db.execute(sql.raw(`select * from "public"."${name}"`)));
    tables[name] = rows;
    rowCount += rows.length;
  }

  const dir = options.dir ? path.resolve(options.dir) : backupDir();
  await mkdir(dir, { recursive: true });
  const fileName = `${BACKUP_FILE_PREFIX}${timestamp(now)}${BACKUP_FILE_SUFFIX}`;
  const filePath = path.join(dir, fileName);
  const payload = {
    format: "chapkhane-backup",
    version: 1,
    createdAt: now.toISOString(),
    database: process.env.DATABASE_URL ? "postgres" : "pglite",
    tables,
  };
  await writeFile(filePath, JSON.stringify(payload, jsonReplacer, 2), "utf8");
  return { fileName, filePath, tableCount: tableNames.length, rowCount, createdAt: now };
}

async function backupFiles(dir: string): Promise<string[]> {
  try {
    const names = await readdir(dir);
    return names
      .filter((name) => name.startsWith(BACKUP_FILE_PREFIX) && name.endsWith(BACKUP_FILE_SUFFIX))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw error;
  }
}

/** Removes the oldest backups so that at most `keep` files remain. 0 = keep all. */
export async function pruneBackups(dir: string, keep: number): Promise<number> {
  if (!Number.isFinite(keep) || keep <= 0) return 0;
  const files = await backupFiles(dir);
  const removeCount = files.length - Math.floor(keep);
  if (removeCount <= 0) return 0;
  let removed = 0;
  for (const name of files.slice(0, removeCount)) {
    await unlink(path.join(dir, name));
    removed += 1;
  }
  return removed;
}

/** Time of the newest backup file in the folder, or null when there is none. */
export async function lastBackupTime(dir: string = backupDir()): Promise<Date | null> {
  const files = await backupFiles(dir);
  if (files.length === 0) return null;
  let newest = 0;
  for (const name of files) {
    try {
      const info = await stat(path.join(dir, name));
      if (info.mtimeMs > newest) newest = info.mtimeMs;
    } catch {
      // The file may be removed at the same time by another process; ignore it.
    }
  }
  return newest > 0 ? new Date(newest) : null;
}

export type ScheduledBackupResult = {
  ran: boolean;
  result?: BackupResult;
  removedOld: number;
  reason?: "disabled" | "not_due" | "failed";
  error?: string;
};

/**
 * Runs a backup when the last one is older than BACKUP_INTERVAL_HOURS, then
 * removes old backups beyond BACKUP_KEEP. Never throws.
 */
export async function runScheduledBackupIfDue(
  db: Db,
  now: Date = new Date(),
  options: { dir?: string } = {},
): Promise<ScheduledBackupResult> {
  const interval = backupIntervalHours();
  if (interval <= 0) return { ran: false, removedOld: 0, reason: "disabled" };
  const dir = options.dir ? path.resolve(options.dir) : backupDir();
  try {
    const last = await lastBackupTime(dir);
    if (last && now.getTime() - last.getTime() < interval * 3600_000) {
      return { ran: false, removedOld: 0, reason: "not_due" };
    }
    const result = await createDatabaseBackup(db, { dir, now });
    const removedOld = await pruneBackups(dir, backupKeep());
    return { ran: true, result, removedOld };
  } catch (error) {
    return {
      ran: false,
      removedOld: 0,
      reason: "failed",
      error: error instanceof Error ? error.message : "خطای نامشخص",
    };
  }
}
