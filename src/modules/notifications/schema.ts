import { index, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { customers } from "../customers/schema";
import { jobs, orders } from "../orders/schema";

/**
 * Messages sent to customers (پیام مشتری): automatic SMS for «proof ready» and
 * «job ready for delivery» or a message written by hand. Every attempt is kept,
 * also when no SMS provider is configured or the customer has no mobile number.
 * status: queued (no provider configured), sent, failed, skipped.
 */
export const customerMessages = pgTable(
  "customer_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    kind: varchar("kind", { length: 30 }).notNull(),
    mobile: varchar("mobile", { length: 20 }),
    body: varchar("body", { length: 500 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("queued"),
    error: varchar("error", { length: 300 }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    index("customer_messages_customer_idx").on(t.customerId),
    index("customer_messages_created_idx").on(t.createdAt),
  ],
);

export type CustomerMessageRow = typeof customerMessages.$inferSelect;
