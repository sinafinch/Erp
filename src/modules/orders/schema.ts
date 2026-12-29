import { bigint, boolean, date, index, integer, numeric, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { customers } from "../customers/schema";
import { quotes } from "../quotes/schema";

/**
 * Order numbers are «OR-<Persian year>-<sequence>», for example OR-1405-0001.
 * The counter is per Persian year and is increased inside the create transaction.
 */
export const orderCounters = pgTable("order_counters", {
  year: integer("year").primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});

/**
 * Orders (سفارش). Each order comes from an approved quote or is created manually.
 * status is the derived order status, recomputed from the job statuses whenever a job changes.
 * cancelledManually is the one manual status: an order that a manager cancels.
 */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 30 }).notNull().unique(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    quoteId: uuid("quote_id")
      .references(() => quotes.id, { onDelete: "set null" })
      .unique(),
    orderDate: date("order_date", { mode: "string" }).notNull(),
    deliveryDate: date("delivery_date", { mode: "string" }).notNull(),
    notes: text("notes"),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    cancelledManually: boolean("cancelled_manually").notNull().default(false),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("orders_customer_idx").on(t.customerId),
    index("orders_status_idx").on(t.status),
    index("orders_delivery_idx").on(t.deliveryDate),
  ],
);

/**
 * Jobs (کار): every order line is one job with its own status, print specs and assignee.
 * runSize is the number of sheets or copies of the run (تعداد برگ یا تیراژ).
 * note keeps the latest note written on the job; every note is also in job_status_history.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    description: varchar("description", { length: 300 }).notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 3, mode: "number" }).notNull().default(1),
    runSize: integer("run_size"),
    printSize: varchar("print_size", { length: 60 }),
    paperType: varchar("paper_type", { length: 80 }),
    grammage: integer("grammage"),
    colorMode: varchar("color_mode", { length: 10 }),
    colorCount: integer("color_count"),
    postPress: varchar("post_press", { length: 200 }),
    /** Price of the job (from the quote line on conversion; 0 for manual orders). Used to prefill invoices. */
    amount: bigint("amount", { mode: "number" }).notNull().default(0),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("jobs_order_idx").on(t.orderId),
    index("jobs_assignee_idx").on(t.assigneeId),
    index("jobs_status_idx").on(t.status),
  ],
);

/** Status history of a job, with the user, date and optional note of every change. */
export const jobStatusHistory = pgTable(
  "job_status_history",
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
  (t) => [index("job_status_history_job_idx").on(t.jobId)],
);

/** Status history of an order: initial status, derived changes and manual cancel. */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    note: varchar("note", { length: 300 }),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId)],
);

/**
 * Public tracking links of an order (لینک پیگیری سفارش). The customer opens
 * /track/<token> without signing in and sees the progress of the jobs and
 * stages. The token is a random secret and can be revoked.
 */
export const orderTrackingLinks = pgTable(
  "order_tracking_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: varchar("token", { length: 64 }).notNull().unique(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("order_tracking_links_order_idx").on(t.orderId)],
);

export type OrderTrackingLinkRow = typeof orderTrackingLinks.$inferSelect;
