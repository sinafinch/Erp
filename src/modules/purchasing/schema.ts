import {
  bigint,
  boolean,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { catalogItems } from "../catalog/schema";
import { warehouses } from "../inventory/schema";

/** Purchase invoice numbers are «PO-<Persian year>-<sequence>», for example PO-1405-0001. */
export const purchaseCounters = pgTable("purchase_counters", {
  year: integer("year").primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});

/**
 * Suppliers (تأمین‌کننده). code is «SUP-0001» and is unique.
 * type is "individual" (حقیقی) or "company" (حقوقی); economicCode (شناسه ملی / کد اقتصادی)
 * is kept only for companies, like customers.
 */
export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 20 }).notNull().unique(),
    name: varchar("name", { length: 200 }).notNull(),
    type: varchar("type", { length: 10 }).notNull().default("individual"),
    economicCode: varchar("economic_code", { length: 20 }),
    contactPerson: varchar("contact_person", { length: 120 }),
    phone: varchar("phone", { length: 30 }),
    mobile: varchar("mobile", { length: 20 }),
    email: varchar("email", { length: 200 }),
    city: varchar("city", { length: 100 }),
    address: varchar("address", { length: 1000 }),
    paymentTerms: varchar("payment_terms", { length: 500 }),
    notes: varchar("notes", { length: 2000 }),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("suppliers_name_idx").on(t.name),
    index("suppliers_type_idx").on(t.type),
    index("suppliers_active_idx").on(t.isActive),
  ],
);

/** Items bought from a supplier (optional list chosen from the catalog). */
export const supplierItems = pgTable(
  "supplier_items",
  {
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.supplierId, t.itemId] })],
);

/**
 * Purchase invoices (فاکتور خرید). The same document serves as the purchase order:
 * draft (پیش‌نویس) → ordered (سفارش خرید) → received (دریافت‌شده), or cancelled (لغوشده).
 * Money is whole numbers in the invoice currency. taxRate is a percent (two decimals).
 */
export const purchaseInvoices = pgTable(
  "purchase_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 30 }).notNull().unique(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "restrict" }),
    supplierInvoiceNumber: varchar("supplier_invoice_number", { length: 60 }),
    invoiceDate: date("invoice_date", { mode: "string" }).notNull(),
    receivedDate: date("received_date", { mode: "string" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    notes: varchar("notes", { length: 1000 }),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    currency: varchar("currency", { length: 10 }).notNull().default("toman"),
    subtotal: bigint("subtotal", { mode: "number" }).notNull().default(0),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    taxAmount: bigint("tax_amount", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("purchase_invoices_supplier_idx").on(t.supplierId),
    index("purchase_invoices_status_idx").on(t.status),
    index("purchase_invoices_date_idx").on(t.invoiceDate),
  ],
);

/**
 * Invoice lines. Every line has its own warehouse (default: the invoice warehouse);
 * the warehouse of a line is copied to the inventory «in» transaction on receipt.
 */
export const purchaseInvoiceItems = pgTable(
  "purchase_invoice_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => purchaseInvoices.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "restrict" }),
    description: varchar("description", { length: 300 }).notNull(),
    unit: varchar("unit", { length: 20 }).notNull(),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    quantity: numeric("quantity", { precision: 14, scale: 3, mode: "number" }).notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" })
      .notNull()
      .default(0),
    amount: bigint("amount", { mode: "number" }).notNull(),
  },
  (t) => [index("purchase_invoice_items_invoice_idx").on(t.invoiceId)],
);

/** Status history of a purchase invoice, with the user, date and optional note. */
export const purchaseStatusHistory = pgTable(
  "purchase_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => purchaseInvoices.id, { onDelete: "cascade" }),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    note: varchar("note", { length: 300 }),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("purchase_status_history_invoice_idx").on(t.invoiceId)],
);

export type SupplierRow = typeof suppliers.$inferSelect;
export type PurchaseInvoiceRow = typeof purchaseInvoices.$inferSelect;
export type PurchaseInvoiceItemRow = typeof purchaseInvoiceItems.$inferSelect;
