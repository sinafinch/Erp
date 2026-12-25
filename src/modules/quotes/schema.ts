import {
  bigint,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { catalogItems, priceLists } from "../catalog/schema";
import { customers } from "../customers/schema";

/**
 * Quote numbers are «QT-<Persian year>-<sequence>», for example QT-1405-0001.
 * The counter is per Persian year and is increased inside the create transaction.
 */
export const quoteCounters = pgTable("quote_counters", {
  year: integer("year").primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});

/**
 * Quotes (پیش‌فاکتور). All amounts are whole numbers in the quote currency.
 * Discount value is an amount in currency, or a percent stored as percent * 100.
 * Tax rate and currency are snapshots taken when the quote was saved.
 */
export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 30 }).notNull().unique(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    priceListId: uuid("price_list_id")
      .notNull()
      .references(() => priceLists.id, { onDelete: "restrict" }),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    validUntil: date("valid_until", { mode: "string" }),
    notes: text("notes"),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    currency: varchar("currency", { length: 10 }).notNull().default("toman"),
    subtotal: bigint("subtotal", { mode: "number" }).notNull().default(0),
    discountType: varchar("discount_type", { length: 10 }).notNull().default("amount"),
    discountValue: bigint("discount_value", { mode: "number" }).notNull().default(0),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    taxRate: integer("tax_rate").notNull().default(0),
    taxAmount: bigint("tax_amount", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("quotes_customer_idx").on(t.customerId),
    index("quotes_status_idx").on(t.status),
    index("quotes_issue_date_idx").on(t.issueDate),
  ],
);

/**
 * Quote lines. The unit price comes from the selected price list; when it is
 * changed by hand the reason is kept in priceReason. Print specification fields
 * are optional line information; they do not change the calculation.
 */
export const quoteItems = pgTable(
  "quote_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "restrict" }),
    description: varchar("description", { length: 300 }).notNull(),
    unit: varchar("unit", { length: 20 }).notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 3, mode: "number" }).notNull(),
    listUnitPrice: bigint("list_unit_price", { mode: "number" }).notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    priceReason: varchar("price_reason", { length: 300 }),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" })
      .notNull()
      .default(0),
    wastePercent: numeric("waste_percent", { precision: 5, scale: 2, mode: "number" })
      .notNull()
      .default(0),
    amount: bigint("amount", { mode: "number" }).notNull(),
    printSize: varchar("print_size", { length: 60 }),
    paperType: varchar("paper_type", { length: 80 }),
    grammage: integer("grammage"),
    colorMode: varchar("color_mode", { length: 10 }),
    colorCount: integer("color_count"),
    postPress: varchar("post_press", { length: 200 }),
  },
  (t) => [index("quote_items_quote_idx").on(t.quoteId)],
);

/** Every status change of a quote, with the user and the date. */
export const quoteStatusHistory = pgTable(
  "quote_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("quote_status_history_quote_idx").on(t.quoteId)],
);
