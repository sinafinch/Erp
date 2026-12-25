import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Storage layer for uploaded print files.
 *
 * Only this interface is used by the rest of the app. The default driver keeps
 * files on the local disk (UPLOAD_DIR, default .data/uploads, outside git).
 * To add a cloud driver later (S3 and similar), implement StorageDriver and add
 * one case to getStorage(); no service or page code needs to change.
 */
export interface StorageDriver {
  /** Driver name, for logs and diagnostics. */
  readonly name: string;
  /** Writes the object under a storage key. An existing object is replaced. */
  put(key: string, data: Uint8Array, contentType?: string): Promise<void>;
  /** Reads the object. Throws StorageObjectNotFoundError when it does not exist. */
  get(key: string): Promise<Uint8Array>;
  /** Deletes the object. A missing object is not an error. */
  delete(key: string): Promise<void>;
}

export class StorageObjectNotFoundError extends Error {
  constructor(key: string) {
    super(`Storage object not found: ${key}`);
    this.name = "StorageObjectNotFoundError";
  }
}

/** Storage keys are random ids, so they never contain user input. */
const KEY_RE = /^[A-Za-z0-9_-]{1,80}$/;

function assertKey(key: string): void {
  if (!KEY_RE.test(key)) {
    throw new Error("Invalid storage key.");
  }
}

/** Generates a new unique storage key (never the original file name). */
export function generateStorageKey(): string {
  return randomUUID();
}

/** Local disk driver: one flat folder, one file per key. */
export function createLocalStorage(rootDir: string): StorageDriver {
  const root = path.resolve(rootDir);

  const filePath = (key: string) => {
    assertKey(key);
    return path.join(root, key);
  };

  return {
    name: "local",
    async put(key, data) {
      const target = filePath(key);
      await mkdir(root, { recursive: true });
      await writeFile(target, data);
    },
    async get(key) {
      try {
        const buffer = await readFile(filePath(key));
        return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new StorageObjectNotFoundError(key);
        }
        throw error;
      }
    },
    async delete(key) {
      try {
        await unlink(filePath(key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    },
  };
}

/** Default upload folder when UPLOAD_DIR is not set. */
export function defaultUploadDir(): string {
  return path.join(process.cwd(), ".data", "uploads");
}

/**
 * Returns the configured storage driver. STORAGE_DRIVER defaults to "local".
 * Add new drivers here, for example: case "s3": return createS3Storage(...).
 */
export function getStorage(): StorageDriver {
  const driver = (process.env.STORAGE_DRIVER ?? "local").trim().toLowerCase();
  switch (driver) {
    case "local":
      return createLocalStorage(process.env.UPLOAD_DIR?.trim() || defaultUploadDir());
    default:
      throw new Error(`Storage driver "${driver}" is not supported.`);
  }
}
