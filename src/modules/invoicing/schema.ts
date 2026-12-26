import {
  bigint,
  date,
  index,
  integer,
  numeric,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { catalogItems } from "../catalog/schema";
import { customers } from "../customers/schema";
import { jobs, orders } from "../orders/schema";

/** Sales invoice numbers are «INV-<Persian year>-<sequence>», for example INV-1405-0001. */
export const invoiceCounters = pgTable("invoice_counters", {
  year: integer("year").primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});

/**
 * Sales invoices (صورتحساب). An invoice comes from an order (one invoice per order,
 * so orderId is unique) or is made by hand. Money is whole numbers in the currency.
 * status: draft, issued, partially_paid, paid, cancelled. The paid and partially-paid
 * statuses come from the active payments, not by hand.
 */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 30 }).notNull().unique(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .references(() => orders.id, { onDelete: "set null" })
      .unique(),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    notes: varchar("notes", { length: 1000 }),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    currency: varchar("currency", { length: 10 }).notNull().default("toman"),
    subtotal: bigint("subtotal", { mode: "number" }).notNull().default(0),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    taxAmount: bigint("tax_amount", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull().default(0),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("invoices_customer_idx").on(t.customerId),
    index("invoices_status_idx").on(t.status),
    index("invoices_issue_date_idx").on(t.issueDate),
    index("invoices_due_date_idx").on(t.dueDate),
  ],
);

/**
 * Invoice lines. itemId is optional: a manual invoice can have a free description.
 * Line amount = quantity × unit price × (1 − line discount %).
 */
export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    itemId: uuid("item_id").references(() => catalogItems.id, { onDelete: "set null" }),
    description: varchar("description", { length: 300 }).notNull(),
    unit: varchar("unit", { length: 20 }).notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 3, mode: "number" }).notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" })
      .notNull()
      .default(0),
    amount: bigint("amount", { mode: "number" }).notNull(),
  },
  (t) => [index("invoice_items_invoice_idx").on(t.invoiceId)],
);

/** Status history of an invoice, with the user, date and optional note. */
export const invoiceStatusHistory = pgTable(
  "invoice_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    note: varchar("note", { length: 300 }),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invoice_status_history_invoice_idx").on(t.invoiceId)],
);

/**
 * Payments (پرداخت). A payment is never deleted: a bounced cheque or a returned
 * payment is kept with status "returned". One payment can be split between several
 * invoices of the same customer through payment_allocations.
 */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    amount: bigint("amount", { mode: "number" }).notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    method: varchar("method", { length: 20 }).notNull(),
    /** Tracking number for card/transfer, cheque number for a cheque. */
    reference: varchar("reference", { length: 100 }),
    chequeDueDate: date("cheque_due_date", { mode: "string" }),
    notes: varchar("notes", { length: 500 }),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    returnedOn: date("returned_on", { mode: "string" }),
    returnNote: varchar("return_note", { length: 300 }),
    returnedByName: varchar("returned_by_name", { length: 120 }),
    receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),
    receivedByName: varchar("received_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payments_customer_idx").on(t.customerId),
    index("payments_status_idx").on(t.status),
    index("payments_paid_on_idx").on(t.paidOn),
  ],
);

/** How much of a payment goes to which invoice. Allocations stay when a payment is returned. */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    amount: bigint("amount", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payment_allocations_payment_idx").on(t.paymentId),
    index("payment_allocations_invoice_idx").on(t.invoiceId),
  ],
);

export type InvoiceRow = typeof invoices.$inferSelect;
export type InvoiceItemRow = typeof invoiceItems.$inferSelect;
export type PaymentRow = typeof payments.$inferSelect;
export type PaymentAllocationRow = typeof paymentAllocations.$inferSelect;
