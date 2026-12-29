import { bigint, boolean, date, index, integer, numeric, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { catalogItems } from "../catalog/schema";
import { jobs } from "../orders/schema";

/**
 * Workstations (ایستگاه کار / دستگاه): digital print, offset, lamination, cutting, ...
 * Stations are never deleted when they are in use; they are deactivated instead.
 */
export const productionStations = pgTable(
  "production_stations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 80 }).notNull(),
    kind: varchar("kind", { length: 30 }).notNull().default("other"),
    /** Machine cost per hour in the app currency (includes the operator); used in job costing. */
    hourlyRate: bigint("hourly_rate", { mode: "number" }).notNull().default(0),
    /** Days between two services of the machine; null = no periodic service. */
    serviceIntervalDays: integer("service_interval_days"),
    /** Date of the last service (ISO YYYY-MM-DD). */
    lastServiceOn: date("last_service_on", { mode: "string" }),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("production_stations_name_idx").on(t.name)],
);

/**
 * Stops of a machine (توقف دستگاه): why and for how many minutes the station
 * did not work. reason: breakdown, setup, material, operator, other.
 */
export const stationDowntimes = pgTable(
  "station_downtimes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => productionStations.id, { onDelete: "restrict" }),
    reason: varchar("reason", { length: 20 }).notNull(),
    minutes: integer("minutes").notNull(),
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    note: varchar("note", { length: 300 }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("station_downtimes_station_idx").on(t.stationId),
    index("station_downtimes_occurred_idx").on(t.occurredOn),
  ],
);

/**
 * Production route templates (الگوی مسیر تولید): an ordered list of stages.
 * Every stage stores a setup time and the minutes needed per 1000 units; the
 * estimated duration of a job stage is calculated from the job quantity.
 */
export const productionTemplates = pgTable(
  "production_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 120 }).notNull(),
    description: varchar("description", { length: 300 }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("production_templates_name_idx").on(t.name)],
);

export const productionTemplateStages = pgTable(
  "production_template_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => productionTemplates.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    name: varchar("name", { length: 120 }).notNull(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => productionStations.id, { onDelete: "restrict" }),
    setupMinutes: integer("setup_minutes").notNull().default(15),
    minutesPer1000: integer("minutes_per_1000").notNull().default(0),
  },
  (t) => [index("production_template_stages_template_idx").on(t.templateId)],
);

/**
 * Stages of the production route of one job.
 * plannedStart/plannedEnd are the schedule; actualStart/actualEnd are filled
 * when the stage starts and finishes on the floor. durationMinutes is the
 * estimate: setupMinutes + minutesPer1000 × (job quantity / 1000), editable.
 * printedQuantity, wasteQuantity, paper and inkCode are the work log that the
 * station writes for the job.
 */
export const jobStages = pgTable(
  "job_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    name: varchar("name", { length: 120 }).notNull(),
    stationId: uuid("station_id")
      .notNull()
      .references(() => productionStations.id, { onDelete: "restrict" }),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    setupMinutes: integer("setup_minutes").notNull().default(15),
    minutesPer1000: integer("minutes_per_1000").notNull().default(0),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    printedQuantity: numeric("printed_quantity", { precision: 14, scale: 3, mode: "number" }),
    wasteQuantity: numeric("waste_quantity", { precision: 14, scale: 3, mode: "number" }),
    paper: varchar("paper", { length: 200 }),
    /** Catalog item (tracked paper) issued from the warehouse when the stage starts. */
    paperItemId: uuid("paper_item_id").references(() => catalogItems.id, { onDelete: "set null" }),
    inkCode: varchar("ink_code", { length: 100 }),
    plannedStart: timestamp("planned_start", { withTimezone: true }),
    plannedEnd: timestamp("planned_end", { withTimezone: true }),
    actualStart: timestamp("actual_start", { withTimezone: true }),
    actualEnd: timestamp("actual_end", { withTimezone: true }),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    note: varchar("note", { length: 500 }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("job_stages_job_idx").on(t.jobId),
    index("job_stages_station_idx").on(t.stationId),
    index("job_stages_status_idx").on(t.status),
    index("job_stages_planned_start_idx").on(t.plannedStart),
    index("job_stages_assignee_idx").on(t.assigneeId),
  ],
);

/** History of every change on a stage, with the user and the date. */
export const jobStageHistory = pgTable(
  "job_stage_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => jobStages.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }),
    summary: varchar("summary", { length: 500 }).notNull(),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("job_stage_history_stage_idx").on(t.stageId),
    index("job_stage_history_job_idx").on(t.jobId),
  ],
);
