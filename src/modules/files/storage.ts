import { createHash, createHmac, randomUUID } from "node:crypto";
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
export type S3StorageConfig = {
  /** S3-compatible endpoint, for example https://<account>.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Region for signing. Cloudflare R2 accepts "auto". */
  region?: string;
  /** For tests: replace the global fetch. */
  fetchImpl?: typeof fetch;
};

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/**
 * S3-compatible driver (AWS S3, Cloudflare R2, MinIO, ...). It signs requests
 * with AWS Signature Version 4 and uses path-style URLs, so only fetch is needed.
 */
export function createS3Storage(config: S3StorageConfig): StorageDriver {
  const endpoint = config.endpoint.replace(/\/+$/, "");
  const bucket = config.bucket;
  const region = config.region?.trim() || "auto";
  const doFetch = config.fetchImpl ?? fetch;

  async function request(
    method: "GET" | "PUT" | "DELETE",
    key: string,
    body?: Uint8Array,
    contentType?: string,
  ): Promise<Response> {
    assertKey(key);
    const url = new URL(`${endpoint}/${encodeURIComponent(bucket)}/${key}`);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body ?? new Uint8Array());
    const headers: Record<string, string> = {
      host: url.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (contentType) headers["content-type"] = contentType;
    const names = Object.keys(headers).sort();
    const canonicalHeaders = names.map((name) => `${name}:${headers[name].trim()}\n`).join("");
    const signedHeaders = names.join(";");
    const canonicalRequest = [
      method,
      url.pathname,
      url.searchParams.toString(),
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = `${dateStamp}/${region}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      sha256Hex(canonicalRequest),
    ].join("\n");
    const dateKey = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
    const regionKey = hmacSha256(dateKey, region);
    const serviceKey = hmacSha256(regionKey, "s3");
    const signingKey = hmacSha256(serviceKey, "aws4_request");
    const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
    const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return doFetch(url.toString(), {
      method,
      headers: { ...headers, authorization },
      body: body ? (body as unknown as BodyInit) : undefined,
    });
  }

  return {
    name: "s3",
    async put(key, data, contentType) {
      const response = await request("PUT", key, data, contentType ?? "application/octet-stream");
      if (!response.ok) {
        throw new Error(`Storage PUT failed with status ${response.status}.`);
      }
    },
    async get(key) {
      const response = await request("GET", key);
      if (response.status === 404) throw new StorageObjectNotFoundError(key);
      if (!response.ok) {
        throw new Error(`Storage GET failed with status ${response.status}.`);
      }
      return new Uint8Array(await response.arrayBuffer());
    },
    async delete(key) {
      const response = await request("DELETE", key);
      if (!response.ok && response.status !== 404) {
        throw new Error(`Storage DELETE failed with status ${response.status}.`);
      }
    },
  };
}

/**
 * Returns the configured storage driver. STORAGE_DRIVER defaults to "local".
 * "s3" works with AWS S3 and S3-compatible services (for example Cloudflare R2):
 * S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION (default "auto").
 */
export function getStorage(): StorageDriver {
  const driver = (process.env.STORAGE_DRIVER ?? "local").trim().toLowerCase();
  switch (driver) {
    case "local":
      return createLocalStorage(process.env.UPLOAD_DIR?.trim() || defaultUploadDir());
    case "s3": {
      const endpoint = process.env.S3_ENDPOINT?.trim() ?? "";
      const bucket = process.env.S3_BUCKET?.trim() ?? "";
      const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() ?? "";
      const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() ?? "";
      if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
        throw new Error(
          "STORAGE_DRIVER=s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.",
        );
      }
      return createS3Storage({
        endpoint,
        bucket,
        accessKeyId,
        secretAccessKey,
        region: process.env.S3_REGION?.trim() || "auto",
      });
    }
    default:
      throw new Error(`Storage driver "${driver}" is not supported.`);
  }
}
