import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { todayIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { customers } from "../customers/schema";
import { sendProofReadyMessage } from "../notifications/sms";
import { jobs, jobStatusHistory, orders, orderStatusHistory } from "../orders/schema";
import { deriveOrderStatus, isOverdue } from "../orders/status";
import { jobFiles, jobFileVersions, jobProofHistory, jobProofStatus, proofReviewLinks } from "./schema";
import {
  canApproveProof,
  canRejectProof,
  canSendProof,
  type ProofStatus,
} from "./status";
import {
  StorageObjectNotFoundError,
  generateStorageKey,
  getStorage,
  type StorageDriver,
} from "./storage";
import {
  validateFileContent,
  validateFileDescription,
  validateFileKind,
  validateProofNote,
  type FileKind,
} from "./validation";

/** Actor of the files module: the signed-in user with the permission keys. */
export type FileActor = { id: string; fullName: string; permissions: readonly string[] };

export type FileVersionItem = {
  id: string;
  fileId: string;
  version: number;
  originalName: string;
  kind: string;
  description: string | null;
  sizeBytes: number;
  mimeType: string;
  extension: string;
  isApproved: boolean;
  uploadedByName: string | null;
  uploadedAt: Date;
  isLatest: boolean;
};

export type FileGroup = {
  id: string;
  name: string;
  hasApproved: boolean;
  approvedVersionId: string | null;
  approvedVersion: number | null;
  latestVersionId: string;
  /** The version the download button suggests: the approved one if it exists, else the latest. */
  defaultDownloadVersionId: string;
  defaultDownloadVersion: number;
  versions: FileVersionItem[];
};

export type ProofHistoryEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  changedByName: string | null;
  changedAt: Date;
};

export type JobProofInfo = {
  status: ProofStatus;
  note: string | null;
  updatedByName: string | null;
  updatedAt: Date | null;
  history: ProofHistoryEntry[];
};

export type JobFilesDetail = {
  jobId: string;
  description: string;
  jobStatus: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  deliveryDate: string;
  orderStatus: string;
  isOverdue: boolean;
  hasApproved: boolean;
  files: FileGroup[];
  proof: JobProofInfo;
};

export type AwaitingProofItem = {
  jobId: string;
  jobDescription: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveryDate: string;
  isOverdue: boolean;
  filesCount: number;
  sentAt: Date;
  sentByName: string | null;
};

type JobContext = {
  jobId: string;
  jobStatus: string;
  jobDescription: string;
  orderId: string;
  orderStatus: string;
  cancelledManually: boolean;
};

// ---------- helpers ----------

function assertCan(actor: FileActor, permission: "files.view" | "files.manage" | "prepress.approve"): void {
  if (!hasPermission(actor.permissions, permission)) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }
}

async function getJobContext(db: Db, jobId: string): Promise<JobContext | null> {
  const [row] = await db
    .select({
      jobId: jobs.id,
      jobStatus: jobs.status,
      jobDescription: jobs.description,
      orderId: orders.id,
      orderStatus: orders.status,
      cancelledManually: orders.cancelledManually,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  return row ?? null;
}

/** Files, versions and proofs cannot change after the job or order is closed. */
function assertJobEditable(context: JobContext): void {
  if (context.cancelledManually || context.orderStatus === "cancelled") {
    throw new AppError("این سفارش لغو شده است.");
  }
  if (context.jobStatus === "delivered" || context.jobStatus === "cancelled") {
    throw new AppError("کار تحویل‌شده یا لغو‌شده قابل تغییر نیست.");
  }
  if (context.orderStatus === "delivered") {
    throw new AppError("سفارش تحویل‌شده قابل تغییر نیست.");
  }
}

async function requireEditableJob(db: Db, jobId: string): Promise<JobContext> {
  const context = await getJobContext(db, jobId);
  if (!context) throw new AppError("کار پیدا نشد.");
  assertJobEditable(context);
  return context;
}

async function getProofRow(db: Db, jobId: string) {
  const [row] = await db
    .select()
    .from(jobProofStatus)
    .where(eq(jobProofStatus.jobId, jobId))
    .limit(1);
  return row ?? null;
}

async function jobHasAnyFile(db: Db, jobId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: jobFileVersions.id })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(eq(jobFiles.jobId, jobId))
    .limit(1);
  return Boolean(row);
}

type ProofActor = { id: string | null; fullName: string };

/** Name recorded in the proof history when the customer answers through the public link. */
const CUSTOMER_LINK_ACTOR: ProofActor = { id: null, fullName: "مشتری (لینک تأیید آنلاین)" };

/** How long a public proof review link stays valid. */
export const PROOF_LINK_TTL_DAYS = 14;

async function saveProofStatus(
  tx: Db,
  actor: ProofActor,
  jobId: string,
  status: ProofStatus,
  note: string | null,
  now: Date,
): Promise<void> {
  await tx
    .insert(jobProofStatus)
    .values({
      jobId,
      status,
      note,
      updatedBy: actor.id,
      updatedByName: actor.fullName,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: jobProofStatus.jobId,
      set: { status, note, updatedBy: actor.id, updatedByName: actor.fullName, updatedAt: now },
    });
}

// ---------- link with the job status ----------

/** True when at least one version of any file of the job is marked as approved. */
export async function hasApprovedVersionForJob(db: Db, jobId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: jobFileVersions.id })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(and(eq(jobFiles.jobId, jobId), eq(jobFileVersions.isApproved, true)))
    .limit(1);
  return Boolean(row);
}

/** Ids of the jobs (among the given ones) that have an approved file version. */
export async function listApprovedFileJobIds(db: Db, jobIds: string[]): Promise<Set<string>> {
  if (jobIds.length === 0) return new Set();
  const rows = await db
    .select({ jobId: jobFiles.jobId })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(and(inArray(jobFiles.jobId, jobIds), eq(jobFileVersions.isApproved, true)));
  return new Set(rows.map((row) => row.jobId));
}

// ---------- upload and versioning ----------

export type AddFileVersionInput = {
  fileName: string;
  size: number;
  buffer: Uint8Array;
  kind: string;
  description: string;
};

export type AddFileVersionResult = {
  fileId: string;
  version: number;
  isNewFile: boolean;
  name: string;
};

/**
 * Stores a new version of a job file. Uploading a file with the same name as
 * an existing file of the same job (case-insensitive) adds the next version to
 * that file; any other name creates a new file with version 1.
 * The bytes are saved under a random storage key, never under the original name.
 */
export async function addFileVersion(
  db: Db,
  actor: FileActor,
  jobId: string,
  input: AddFileVersionInput,
  storage: StorageDriver = getStorage(),
): Promise<AddFileVersionResult> {
  assertCan(actor, "files.manage");

  const kind: FileKind = validateFileKind(input.kind);
  const description = validateFileDescription(input.description);
  const context = await getJobContext(db, jobId);
  if (!context) throw new AppError("کار پیدا نشد.");
  assertJobEditable(context);

  const file = validateFileContent({
    fileName: input.fileName,
    size: input.size,
    buffer: input.buffer,
  });

  const storageKey = generateStorageKey();
  await storage.put(storageKey, input.buffer, file.mimeType);

  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const [existing] = await tx
        .select()
        .from(jobFiles)
        .where(
          and(
            eq(jobFiles.jobId, jobId),
            sql`lower(${jobFiles.name}) = ${file.name.toLowerCase()}`,
          ),
        )
        .limit(1);

      let fileId: string;
      let version: number;
      let isNewFile: boolean;

      if (existing) {
        fileId = existing.id;
        const [maxRow] = await tx
          .select({ maxVersion: sql<string>`coalesce(max(${jobFileVersions.version}), 0)` })
          .from(jobFileVersions)
          .where(eq(jobFileVersions.fileId, fileId));
        version = Number(maxRow?.maxVersion ?? 0) + 1;
        isNewFile = false;
        await tx
          .update(jobFiles)
          .set({ updatedBy: actor.id, updatedAt: now })
          .where(eq(jobFiles.id, fileId));
      } else {
        const [created] = await tx
          .insert(jobFiles)
          .values({ jobId, name: file.name, createdBy: actor.id, updatedBy: actor.id })
          .returning();
        fileId = created.id;
        version = 1;
        isNewFile = true;
      }

      await tx.insert(jobFileVersions).values({
        fileId,
        version,
        storageKey,
        originalName: file.name,
        kind,
        description,
        sizeBytes: file.size,
        mimeType: file.mimeType,
        extension: file.extension,
        isApproved: false,
        uploadedBy: actor.id,
        uploadedByName: actor.fullName,
        uploadedAt: now,
      });

      return { fileId, version, isNewFile, name: existing?.name ?? file.name };
    });
  } catch (error) {
    // Do not leave an orphan object behind when the database write fails.
    await storage.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

/** Marks one version of a job file as the approved version (the previous one is cleared). */
export async function approveFileVersion(
  db: Db,
  actor: FileActor,
  versionId: string,
): Promise<{ jobId: string; fileId: string; version: number }> {
  assertCan(actor, "prepress.approve");

  const [row] = await db
    .select({
      version: jobFileVersions,
      jobId: jobFiles.jobId,
    })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(eq(jobFileVersions.id, versionId))
    .limit(1);
  if (!row) throw new AppError("نسخه فایل پیدا نشد.");

  const context = await getJobContext(db, row.jobId);
  if (!context) throw new AppError("کار پیدا نشد.");
  assertJobEditable(context);

  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(jobFileVersions)
      .set({ isApproved: false })
      .where(eq(jobFileVersions.fileId, row.version.fileId));
    await tx
      .update(jobFileVersions)
      .set({ isApproved: true })
      .where(eq(jobFileVersions.id, versionId));
    await tx
      .update(jobFiles)
      .set({ updatedBy: actor.id, updatedAt: now })
      .where(eq(jobFiles.id, row.version.fileId));
  });

  return { jobId: row.jobId, fileId: row.version.fileId, version: row.version.version };
}

// ---------- read: job files page ----------

export async function getJobFilesDetail(db: Db, jobId: string): Promise<JobFilesDetail | null> {
  const [row] = await db
    .select({
      job: jobs,
      orderId: orders.id,
      orderNumber: orders.number,
      orderStatus: orders.status,
      deliveryDate: orders.deliveryDate,
      customerId: customers.id,
      customerName: customers.name,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!row) return null;

  const [fileRows, proofRow, historyRows] = await Promise.all([
    db
      .select()
      .from(jobFiles)
      .where(eq(jobFiles.jobId, jobId))
      .orderBy(asc(jobFiles.createdAt), asc(jobFiles.name)),
    getProofRow(db, jobId),
    db
      .select()
      .from(jobProofHistory)
      .where(eq(jobProofHistory.jobId, jobId))
      .orderBy(desc(jobProofHistory.changedAt), desc(jobProofHistory.id)),
  ]);

  const fileIds = fileRows.map((file) => file.id);
  const versionRows =
    fileIds.length === 0
      ? []
      : await db
          .select()
          .from(jobFileVersions)
          .where(inArray(jobFileVersions.fileId, fileIds))
          .orderBy(asc(jobFileVersions.version));

  const versionsByFile = new Map<string, FileVersionItem[]>();
  for (const version of versionRows) {
    const list = versionsByFile.get(version.fileId) ?? [];
    list.push({
      id: version.id,
      fileId: version.fileId,
      version: version.version,
      originalName: version.originalName,
      kind: version.kind,
      description: version.description,
      sizeBytes: version.sizeBytes,
      mimeType: version.mimeType,
      extension: version.extension,
      isApproved: version.isApproved,
      uploadedByName: version.uploadedByName,
      uploadedAt: version.uploadedAt,
      isLatest: false,
    });
    versionsByFile.set(version.fileId, list);
  }

  const files: FileGroup[] = fileRows.map((file) => {
    const versions = versionsByFile.get(file.id) ?? [];
    const latest = versions[versions.length - 1];
    const approved = versions.find((version) => version.isApproved) ?? null;
    if (latest) latest.isLatest = true;
    const preferred = approved ?? latest;
    return {
      id: file.id,
      name: file.name,
      hasApproved: Boolean(approved),
      approvedVersionId: approved?.id ?? null,
      approvedVersion: approved?.version ?? null,
      latestVersionId: latest?.id ?? "",
      defaultDownloadVersionId: preferred?.id ?? "",
      defaultDownloadVersion: preferred?.version ?? 0,
      versions,
    };
  });

  const status = (proofRow?.status ?? "pending") as ProofStatus;
  return {
    jobId: row.job.id,
    description: row.job.description,
    jobStatus: row.job.status,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    customerId: row.customerId,
    customerName: row.customerName,
    deliveryDate: row.deliveryDate,
    orderStatus: row.orderStatus,
    isOverdue: isOverdue({ deliveryDate: row.deliveryDate, status: row.orderStatus }, todayIsoDate()),
    hasApproved: files.some((file) => file.hasApproved),
    files,
    proof: {
      status,
      note: proofRow?.note ?? null,
      updatedByName: proofRow?.updatedByName ?? null,
      updatedAt: proofRow?.updatedAt ?? null,
      history: historyRows.map((entry) => ({
        id: entry.id,
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        note: entry.note,
        changedByName: entry.changedByName,
        changedAt: entry.changedAt,
      })),
    },
  };
}

// ---------- proof (sample approval) cycle ----------

/** Sends the sample to the customer. Needs at least one uploaded file. */
export async function sendProof(
  db: Db,
  actor: FileActor,
  jobId: string,
  rawNote: string,
): Promise<void> {
  assertCan(actor, "prepress.approve");
  await requireEditableJob(db, jobId);
  const note = validateProofNote(rawNote, { label: "یادداشت ارسال" });

  const current = (await getProofRow(db, jobId))?.status ?? "pending";
  if (current === "sent") {
    throw new AppError("این نمونه همین حالا در انتظار پاسخ مشتری است.");
  }
  if (!canSendProof(current)) {
    throw new AppError("ارسال نمونه در وضعیت فعلی ممکن نیست.");
  }
  if (!(await jobHasAnyFile(db, jobId))) {
    throw new AppError("اول حداقل یک فایل برای این کار بارگذاری کنید.");
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    const txDb = tx as unknown as Db;
    await saveProofStatus(txDb, actor, jobId, "sent", note, now);
    await tx.insert(jobProofHistory).values({
      jobId,
      fromStatus: current,
      toStatus: "sent",
      note,
      changedBy: actor.id,
      changedByName: actor.fullName,
      changedAt: now,
    });
  });

  // Customer message (SMS) for «sample ready»; never breaks sending the proof.
  await sendProofReadyMessage(db, jobId);
}

/** Marks the sample as approved by the customer. */
export async function approveProof(
  db: Db,
  actor: FileActor,
  jobId: string,
  rawNote: string,
): Promise<void> {
  assertCan(actor, "prepress.approve");
  await approveProofCore(db, actor, jobId, rawNote);
}

async function approveProofCore(
  db: Db,
  actor: ProofActor,
  jobId: string,
  rawNote: string,
): Promise<void> {
  await requireEditableJob(db, jobId);
  const note = validateProofNote(rawNote, { label: "یادداشت تأیید" });

  const current = (await getProofRow(db, jobId))?.status ?? "pending";
  if (!canApproveProof(current)) {
    throw new AppError("فقط نمونه‌ی فرستاده‌شده برای مشتری قابل تأیید است.");
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    const txDb = tx as unknown as Db;
    await saveProofStatus(txDb, actor, jobId, "approved", note, now);
    await tx.insert(jobProofHistory).values({
      jobId,
      fromStatus: current,
      toStatus: "approved",
      note,
      changedBy: actor.id,
      changedByName: actor.fullName,
      changedAt: now,
    });
  });
}

export type RejectProofResult = {
  /** True when the production status of the job was returned to «در انتظار». */
  resetJobStatus: boolean;
};

/**
 * Rejects the sample with a required note.
 * The rejection is recorded in the proof history (user, date, note) and the
 * proof status of the job returns to «در انتظار» for a new version.
 * If the job had already moved forward in production, its status also returns
 * to «در انتظار» and the derived order status is updated again.
 */
export async function rejectProof(
  db: Db,
  actor: FileActor,
  jobId: string,
  rawNote: string,
): Promise<RejectProofResult> {
  assertCan(actor, "prepress.approve");
  return rejectProofCore(db, actor, jobId, rawNote);
}

async function rejectProofCore(
  db: Db,
  actor: ProofActor,
  jobId: string,
  rawNote: string,
): Promise<RejectProofResult> {
  const context = await requireEditableJob(db, jobId);
  const note = validateProofNote(rawNote, {
    required: true,
    label: "یادداشت رد نمونه",
  })!;

  const current = (await getProofRow(db, jobId))?.status ?? "pending";
  if (!canRejectProof(current)) {
    throw new AppError("فقط نمونه‌ی فرستاده‌شده برای مشتری قابل رد است.");
  }

  return db.transaction(async (tx) => {
    const now = new Date();
    const txDb = tx as unknown as Db;

    // 1. Record the rejection and put the sample cycle back to «در انتظار».
    await tx.insert(jobProofHistory).values({
      jobId,
      fromStatus: current,
      toStatus: "rejected",
      note,
      changedBy: actor.id,
      changedByName: actor.fullName,
      changedAt: now,
    });
    await saveProofStatus(txDb, actor, jobId, "pending", note, now);

    // 2. Return the job to «در انتظار» when production had already started.
    let resetJobStatus = false;
    const activeStatuses = ["ready_print", "printing", "postpress", "ready_delivery"];
    if (activeStatuses.includes(context.jobStatus)) {
      resetJobStatus = true;
      await tx
        .update(jobs)
        .set({ status: "pending", updatedBy: actor.id, updatedAt: now })
        .where(eq(jobs.id, jobId));
      const historyNote = `نمونه رد شد: ${note}`.slice(0, 500);
      await tx.insert(jobStatusHistory).values({
        jobId,
        fromStatus: context.jobStatus,
        toStatus: "pending",
        note: historyNote,
        changedBy: actor.id,
        changedByName: actor.fullName,
        changedAt: now,
      });

      // 3. The order status is derived again from all job statuses.
      const statusRows = await tx
        .select({ status: jobs.status })
        .from(jobs)
        .where(eq(jobs.orderId, context.orderId));
      const derived = deriveOrderStatus(
        statusRows.map((item) => item.status),
        context.cancelledManually,
      );
      if (derived !== context.orderStatus) {
        await tx
          .update(orders)
          .set({ status: derived, updatedBy: actor.id, updatedAt: now })
          .where(eq(orders.id, context.orderId));
        const shortTitle =
          context.jobDescription.length > 80
            ? `${context.jobDescription.slice(0, 80)}…`
            : context.jobDescription;
        await tx.insert(orderStatusHistory).values({
          orderId: context.orderId,
          fromStatus: context.orderStatus,
          toStatus: derived,
          note: `با رد نمونه کار «${shortTitle}»`,
          changedBy: actor.id,
          changedByName: actor.fullName,
          changedAt: now,
        });
      }
    }

    return { resetJobStatus };
  });
}

// ---------- awaiting proof list and dashboard ----------

/** Jobs whose sample was sent to the customer and waits for an answer. */
export async function listAwaitingProof(db: Db): Promise<AwaitingProofItem[]> {
  const rows = await db
    .select({
      jobId: jobs.id,
      jobDescription: jobs.description,
      orderId: orders.id,
      orderNumber: orders.number,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
      orderStatus: orders.status,
      sentAt: jobProofStatus.updatedAt,
      sentByName: jobProofStatus.updatedByName,
    })
    .from(jobProofStatus)
    .innerJoin(jobs, eq(jobProofStatus.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(jobProofStatus.status, "sent"))
    .orderBy(asc(orders.deliveryDate), asc(orders.number), asc(jobs.position));

  const jobIds = rows.map((row) => row.jobId);
  const fileCounts = new Map<string, number>();
  if (jobIds.length > 0) {
    const countRows = await db
      .select({ jobId: jobFiles.jobId, n: count() })
      .from(jobFileVersions)
      .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
      .where(inArray(jobFiles.jobId, jobIds))
      .groupBy(jobFiles.jobId);
    for (const row of countRows) fileCounts.set(row.jobId, Number(row.n));
  }

  const today = todayIsoDate();
  return rows.map((row) => ({
    jobId: row.jobId,
    jobDescription: row.jobDescription,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    customerName: row.customerName,
    deliveryDate: row.deliveryDate,
    isOverdue: isOverdue({ deliveryDate: row.deliveryDate, status: row.orderStatus }, today),
    filesCount: fileCounts.get(row.jobId) ?? 0,
    sentAt: row.sentAt,
    sentByName: row.sentByName,
  }));
}

/** Number of jobs whose sample is sent and awaits the customer's answer. */
export async function getAwaitingProofCount(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(jobProofStatus)
    .where(eq(jobProofStatus.status, "sent"));
  return Number(row?.n ?? 0);
}

// ---------- secure download ----------

export type DownloadPayload = {
  data: Uint8Array;
  fileName: string;
  mimeType: string;
  version: number;
  sizeBytes: number;
};

/**
 * Returns the bytes of one file version for download. Downloading needs the
 * files.view permission; files are never served from a public link.
 */
export async function getFileForDownload(
  db: Db,
  actor: FileActor,
  versionId: string,
  storage: StorageDriver = getStorage(),
): Promise<DownloadPayload> {
  assertCan(actor, "files.view");

  const [row] = await db
    .select({
      version: jobFileVersions,
      fileId: jobFiles.id,
    })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(eq(jobFileVersions.id, versionId))
    .limit(1);
  if (!row) throw new AppError("فایل پیدا نشد.");

  try {
    const data = await storage.get(row.version.storageKey);
    return {
      data,
      fileName: row.version.originalName,
      mimeType: row.version.mimeType,
      version: row.version.version,
      sizeBytes: row.version.sizeBytes,
    };
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw new AppError("فایل روی ذخیره‌ساز پیدا نشد.");
    }
    throw error;
  }
}


// ---------- public proof review link (customer, no sign-in) ----------

export type ProofReviewLinkInfo = {
  token: string;
  jobId: string;
  createdAt: Date;
  expiresAt: Date | null;
};

/**
 * Creates a public link for the customer to approve or reject the sample.
 * The link only works while the sample is sent to the customer; old links of
 * the same job are revoked. The token is random and never derived from ids.
 */
export async function createProofReviewLink(
  db: Db,
  actor: FileActor,
  jobId: string,
  now: Date = new Date(),
): Promise<ProofReviewLinkInfo> {
  assertCan(actor, "prepress.approve");
  await requireEditableJob(db, jobId);

  const status = (await getProofRow(db, jobId))?.status ?? "pending";
  if (status !== "sent") {
    throw new AppError("اول نمونه را برای مشتری بفرستید، بعد لینک تأیید بسازید.");
  }

  const token = randomBytes(24).toString("hex");
  const expiresAt = new Date(now.getTime() + PROOF_LINK_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.transaction(async (tx) => {
    await tx
      .update(proofReviewLinks)
      .set({ revokedAt: now })
      .where(and(eq(proofReviewLinks.jobId, jobId), sql`${proofReviewLinks.revokedAt} is null`));
    await tx.insert(proofReviewLinks).values({
      token,
      jobId,
      createdBy: actor.id,
      createdByName: actor.fullName,
      createdAt: now,
      expiresAt,
    });
  });
  return { token, jobId, createdAt: now, expiresAt };
}

/** The current usable link of a job, or null. */
export async function getActiveProofReviewLink(
  db: Db,
  jobId: string,
  now: Date = new Date(),
): Promise<ProofReviewLinkInfo | null> {
  const [row] = await db
    .select()
    .from(proofReviewLinks)
    .where(
      and(
        eq(proofReviewLinks.jobId, jobId),
        sql`${proofReviewLinks.revokedAt} is null`,
        sql`(${proofReviewLinks.expiresAt} is null or ${proofReviewLinks.expiresAt} > ${now})`,
      ),
    )
    .orderBy(desc(proofReviewLinks.createdAt))
    .limit(1);
  if (!row) return null;
  return { token: row.token, jobId: row.jobId, createdAt: row.createdAt, expiresAt: row.expiresAt };
}

type ActiveLink = { id: string; jobId: string };

async function findActiveLink(db: Db, token: string, now: Date): Promise<ActiveLink | null> {
  const clean = (token ?? "").trim();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return null;
  const [row] = await db
    .select({ id: proofReviewLinks.id, jobId: proofReviewLinks.jobId })
    .from(proofReviewLinks)
    .where(
      and(
        eq(proofReviewLinks.token, clean),
        sql`${proofReviewLinks.revokedAt} is null`,
        sql`(${proofReviewLinks.expiresAt} is null or ${proofReviewLinks.expiresAt} > ${now})`,
      ),
    )
    .limit(1);
  return row ?? null;
}

const INVALID_LINK_MESSAGE = "این لینک تأیید معتبر نیست یا منقضی شده است. از چاپخانه لینک تازه بگیرید.";

export type PublicProofFile = {
  versionId: string;
  fileName: string;
  version: number;
  mimeType: string;
  sizeBytes: number;
  kind: string;
  description: string | null;
  isImage: boolean;
};

export type PublicProofView = {
  jobDescription: string;
  orderNumber: string;
  customerName: string;
  deliveryDate: string;
  status: ProofStatus;
  note: string | null;
  updatedAt: Date | null;
  files: PublicProofFile[];
  /** True while the sample waits for the customer's answer. */
  canRespond: boolean;
};

/** What the customer sees on the public link. Null when the link is not usable. */
export async function getPublicProof(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<PublicProofView | null> {
  const link = await findActiveLink(db, token, now);
  if (!link) return null;
  const context = await getJobContext(db, link.jobId);
  if (!context) return null;
  const closed =
    context.cancelledManually ||
    context.orderStatus === "cancelled" ||
    context.orderStatus === "delivered" ||
    context.jobStatus === "delivered" ||
    context.jobStatus === "cancelled";
  if (closed) return null;

  const [detailRow] = await db
    .select({
      jobDescription: jobs.description,
      orderNumber: orders.number,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(jobs.id, link.jobId))
    .limit(1);
  if (!detailRow) return null;

  const versionRows = await db
    .select({
      versionId: jobFileVersions.id,
      fileName: jobFiles.name,
      version: jobFileVersions.version,
      mimeType: jobFileVersions.mimeType,
      sizeBytes: jobFileVersions.sizeBytes,
      kind: jobFileVersions.kind,
      description: jobFileVersions.description,
    })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(eq(jobFiles.jobId, link.jobId))
    .orderBy(asc(jobFiles.name), asc(jobFileVersions.version));

  // Only the latest version of each file is shown to the customer.
  const latestByName = new Map<string, (typeof versionRows)[number]>();
  for (const row of versionRows) latestByName.set(row.fileName, row);

  const proofRow = await getProofRow(db, link.jobId);
  const status = (proofRow?.status ?? "pending") as ProofStatus;

  return {
    jobDescription: detailRow.jobDescription,
    orderNumber: detailRow.orderNumber,
    customerName: detailRow.customerName,
    deliveryDate: detailRow.deliveryDate,
    status,
    note: proofRow?.note ?? null,
    updatedAt: proofRow?.updatedAt ?? null,
    files: [...latestByName.values()].map((row) => ({
      ...row,
      isImage: row.mimeType.startsWith("image/"),
    })),
    canRespond: status === "sent",
  };
}

/** Bytes of one file version of the job behind a valid public link. */
export async function getPublicProofFile(
  db: Db,
  token: string,
  versionId: string,
  storage: StorageDriver = getStorage(),
  now: Date = new Date(),
): Promise<DownloadPayload> {
  const link = await findActiveLink(db, token, now);
  if (!link) throw new AppError(INVALID_LINK_MESSAGE);

  const [row] = await db
    .select({ version: jobFileVersions })
    .from(jobFileVersions)
    .innerJoin(jobFiles, eq(jobFileVersions.fileId, jobFiles.id))
    .where(and(eq(jobFileVersions.id, versionId), eq(jobFiles.jobId, link.jobId)))
    .limit(1);
  if (!row) throw new AppError("فایل پیدا نشد.");

  try {
    const data = await storage.get(row.version.storageKey);
    return {
      data,
      fileName: row.version.originalName,
      mimeType: row.version.mimeType,
      version: row.version.version,
      sizeBytes: row.version.sizeBytes,
    };
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw new AppError("فایل روی ذخیره‌ساز پیدا نشد.");
    }
    throw error;
  }
}

/** Customer approves the sample through the public link. */
export async function publicApproveProof(
  db: Db,
  token: string,
  rawNote: string,
  now: Date = new Date(),
): Promise<void> {
  const link = await findActiveLink(db, token, now);
  if (!link) throw new AppError(INVALID_LINK_MESSAGE);
  const status = (await getProofRow(db, link.jobId))?.status ?? "pending";
  if (status !== "sent") {
    throw new AppError("این نمونه در حال حاضر منتظر پاسخ نیست.");
  }
  await approveProofCore(db, CUSTOMER_LINK_ACTOR, link.jobId, rawNote);
}

export type PublicRejectResult = RejectProofResult;

/** Customer rejects the sample through the public link with a required note. */
export async function publicRejectProof(
  db: Db,
  token: string,
  rawNote: string,
  now: Date = new Date(),
): Promise<PublicRejectResult> {
  const link = await findActiveLink(db, token, now);
  if (!link) throw new AppError(INVALID_LINK_MESSAGE);
  const status = (await getProofRow(db, link.jobId))?.status ?? "pending";
  if (status !== "sent") {
    throw new AppError("این نمونه در حال حاضر منتظر پاسخ نیست.");
  }
  return rejectProofCore(db, CUSTOMER_LINK_ACTOR, link.jobId, rawNote);
}
