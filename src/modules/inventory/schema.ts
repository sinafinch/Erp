import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  boolean,
  date,
  index,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { catalogItems } from "../catalog/schema";
import { jobs, orders } from "../orders/schema";

/**
 * Warehouses (انبار). Stock is kept per item and warehouse. The default
 * warehouse «انبار اصلی» is created by the migration.
 */
export const warehouses = pgTable(
  "warehouses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 100 }).notNull(),
    description: varchar("description", { length: 300 }),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("warehouses_name_idx").on(t.name)],
);

/**
 * Inventory transactions (گردش انبار). This table is the single source of stock:
 * the stock of an item in a warehouse is the sum of quantity over its rows.
 * quantity is signed (the effect on stock): in/return positive, out negative,
 * adjust is the difference between the counted amount and the stock before it.
 * countedQuantity keeps the counted amount of an adjustment.
 * Rows are never deleted or updated; a mistake is fixed by a reversal row
 * (type «reversal», quantity = -original quantity, reversalOfId = original id).
 */
export const inventoryTransactions = pgTable(
  "inventory_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "restrict" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    type: varchar("type", { length: 20 }).notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 3, mode: "number" }).notNull(),
    countedQuantity: numeric("counted_quantity", { precision: 14, scale: 3, mode: "number" }),
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    note: varchar("note", { length: 500 }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    // Link to the production stage when the row was made automatically (paper use on start).
    // Plain id to keep the inventory schema free of production imports.
    jobStageId: uuid("job_stage_id"),
    reversalOfId: uuid("reversal_of_id")
      .unique()
      .references((): AnyPgColumn => inventoryTransactions.id, { onDelete: "set null" }),
    // Link to the purchase invoice and its line when the row came from receiving goods.
    // Plain ids (no foreign key) to keep the inventory schema free of purchasing imports.
    purchaseInvoiceId: uuid("purchase_invoice_id"),
    purchaseInvoiceItemId: uuid("purchase_invoice_item_id"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("inventory_transactions_item_idx").on(t.itemId),
    index("inventory_transactions_warehouse_idx").on(t.warehouseId),
    index("inventory_transactions_occurred_idx").on(t.occurredOn),
    index("inventory_transactions_order_idx").on(t.orderId),
    index("inventory_transactions_job_idx").on(t.jobId),
    index("inventory_transactions_job_stage_idx").on(t.jobStageId),
    index("inventory_transactions_purchase_invoice_idx").on(t.purchaseInvoiceId),
  ],
);

export type WarehouseRow = typeof warehouses.$inferSelect;
export type InventoryTransactionRow = typeof inventoryTransactions.$inferSelect;

/**
 * Stock count sessions (انبارگردانی). A draft holds the snapshot of the system
 * stock of every tracked item in one warehouse; the counted amounts are typed
 * in (or opened by scanning the QR label of an item). «Apply» writes one
 * adjustment row for every item whose counted amount differs from the stock
 * at that moment, then locks the session.
 */
export const stockCounts = pgTable(
  "stock_counts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    countedOn: date("counted_on", { mode: "string" }).notNull(),
    note: varchar("note", { length: 300 }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (t) => [
    index("stock_counts_warehouse_idx").on(t.warehouseId),
    index("stock_counts_status_idx").on(t.status),
  ],
);

export const stockCountItems = pgTable(
  "stock_count_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countId: uuid("count_id")
      .notNull()
      .references(() => stockCounts.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "restrict" }),
    systemQuantity: numeric("system_quantity", { precision: 14, scale: 3, mode: "number" })
      .notNull()
      .default(0),
    countedQuantity: numeric("counted_quantity", { precision: 14, scale: 3, mode: "number" }),
  },
  (t) => [uniqueIndex("stock_count_items_count_item_idx").on(t.countId, t.itemId)],
);

export type StockCountRow = typeof stockCounts.$inferSelect;
export type StockCountItemRow = typeof stockCountItems.$inferSelect;
