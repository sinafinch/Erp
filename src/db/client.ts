import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PgliteDatabase<typeof schema> | PostgresJsDatabase<typeof schema>;

export type DbHandle = {
  db: Db;
  migrate: (migrationsFolder: string) => Promise<void>;
  close: () => Promise<void>;
};

const LOCAL_DATA_DIR = ".data/pglite";

/**
 * Opens a database connection.
 * - When DATABASE_URL is set, it connects to that PostgreSQL server (cloud).
 * - Otherwise it uses the embedded PostgreSQL (PGlite) stored in .data/pglite.
 * Pass dataDir: "memory://" for an empty in-memory database (tests).
 */
export async function createDb(
  options: { url?: string; dataDir?: string } = {},
): Promise<DbHandle> {
  const url = options.url ?? process.env.DATABASE_URL;

  if (url) {
    const client = postgres(url, { max: 5, onnotice: () => {} });
    const db = drizzlePg(client, { schema });
    return {
      db,
      migrate: async (migrationsFolder) => {
        await migratePg(db, { migrationsFolder });
      },
      close: async () => {
        await client.end({ timeout: 5 });
      },
    };
  }

  const dataDir = options.dataDir ?? LOCAL_DATA_DIR;
  if (dataDir !== "memory://") {
    mkdirSync(dirname(dataDir), { recursive: true });
  }
  const client = new PGlite(dataDir);
  await client.waitReady;
  const db = drizzlePglite(client, { schema });
  return {
    db,
    migrate: async (migrationsFolder) => {
      await migratePglite(db, { migrationsFolder });
    },
    close: async () => {
      await client.close();
    },
  };
}

// One shared connection per server process (kept on globalThis so dev hot reload reuses it).
const globalForDb = globalThis as unknown as { __chapkhaneDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!globalForDb.__chapkhaneDb) {
    globalForDb.__chapkhaneDb = createDb().then((handle) => handle.db);
  }
  return globalForDb.__chapkhaneDb;
}
