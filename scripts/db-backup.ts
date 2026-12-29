import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";

/**
 * Backup of the whole database into one JSON file.
 * Works for both the local PGlite database and a cloud PostgreSQL (DATABASE_URL).
 * Usage: npm run db:backup   (BACKUP_DIR changes the folder; default .data/backups)
 * Uploaded files are not inside the database: back up UPLOAD_DIR the same way,
 * or use STORAGE_DRIVER=s3 so the files already live in cloud storage.
 */

type Row = Record<string, unknown>;

function toRows(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  const withRows = result as { rows?: unknown };
  return Array.isArray(withRows?.rows) ? (withRows.rows as Row[]) : [];
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  return value;
}

function timestamp(): string {
  const now = new Date();
  const parts = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return parts.replace("T", "-");
}

const handle = await createDb();
try {
  const tableRows = toRows(
    await handle.db.execute(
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
    const rows = toRows(await handle.db.execute(sql.raw(`select * from "public"."${name}"`)));
    tables[name] = rows;
    rowCount += rows.length;
  }

  const backupDir = path.resolve(process.env.BACKUP_DIR?.trim() || path.join(".data", "backups"));
  await mkdir(backupDir, { recursive: true });
  const fileName = `backup-${timestamp()}.json`;
  const filePath = path.join(backupDir, fileName);
  const payload = {
    format: "chapkhane-backup",
    version: 1,
    createdAt: new Date().toISOString(),
    database: process.env.DATABASE_URL ? "postgres" : "pglite",
    tables,
  };
  await writeFile(filePath, JSON.stringify(payload, jsonReplacer, 2), "utf8");
  console.log(
    `پشتیبان ساخته شد: ${filePath} (${tableNames.length} جدول، ${rowCount} سطر)`,
  );
} finally {
  await handle.close();
}
