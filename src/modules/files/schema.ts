import {
  boolean,
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { jobs } from "../orders/schema";

/**
 * One logical print file of a job (for example «طرح-نهایی.pdf»).
 * Uploading a file with the same name again adds a new version to the same row.
 * Names are matched case-insensitively by the service.
 */
export const jobFiles = pgTable(
  "job_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("job_files_job_idx").on(t.jobId),
    uniqueIndex("job_files_job_name_uq").on(t.jobId, t.name),
  ],
);

/**
 * One uploaded version of a job file. The bytes live in the storage driver
 * under storageKey (a random id, never the original name).
 * At most one version of a file is marked as approved (isApproved).
 */
export const jobFileVersions = pgTable(
  "job_file_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileId: uuid("file_id")
      .notNull()
      .references(() => jobFiles.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    storageKey: varchar("storage_key", { length: 64 }).notNull().unique(),
    originalName: varchar("original_name", { length: 255 }).notNull(),
    kind: varchar("kind", { length: 20 }).notNull().default("final"),
    description: varchar("description", { length: 500 }),
    sizeBytes: integer("size_bytes").notNull(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    extension: varchar("extension", { length: 10 }).notNull(),
    isApproved: boolean("is_approved").notNull().default(false),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    uploadedByName: varchar("uploaded_by_name", { length: 120 }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("job_file_versions_file_idx").on(t.fileId),
    uniqueIndex("job_file_versions_file_version_uq").on(t.fileId, t.version),
  ],
);

/**
 * Current sample (proof) approval status of a job. A missing row means «در انتظار».
 * note keeps the latest note (for example the reason of the last rejection).
 */
export const jobProofStatus = pgTable("job_proof_status", {
  jobId: uuid("job_id")
    .primaryKey()
    .references(() => jobs.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  note: varchar("note", { length: 500 }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedByName: varchar("updated_by_name", { length: 120 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Public review links sent to the customer for sample approval.
 * The token is a random secret; the link only works for its job and can be
 * revoked or expire. The customer opens /proof/<token> without signing in.
 */
export const proofReviewLinks = pgTable(
  "proof_review_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: varchar("token", { length: 64 }).notNull().unique(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("proof_review_links_job_idx").on(t.jobId)],
);

/** History of the sample approval cycle of a job, with user, date and note. */
export const jobProofHistory = pgTable(
  "job_proof_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    note: varchar("note", { length: 500 }),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_proof_history_job_idx").on(t.jobId)],
);
