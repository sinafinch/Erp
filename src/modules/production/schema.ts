import { boolean, index, integer, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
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
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("production_stations_name_idx").on(t.name)],
);

/** Production route templates (الگوی مسیر تولید): an ordered list of stages with a station and a duration. */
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
    durationMinutes: integer("duration_minutes").notNull().default(60),
  },
  (t) => [index("production_template_stages_template_idx").on(t.templateId)],
);

/**
 * Stages of the production route of one job.
 * plannedStart/plannedEnd are the schedule; actualStart/actualEnd are filled
 * when the stage starts and finishes on the floor.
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
    durationMinutes: integer("duration_minutes").notNull().default(60),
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
