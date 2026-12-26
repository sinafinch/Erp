import {
  bigint,
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";

/**
 * Categories of items and services (کاغذ، خدمات چاپ، خدمات پس از چاپ، ...).
 * kind tells the item form which extra fields to show: "paper", "postpress" or "general".
 */
export const catalogCategories = pgTable("catalog_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  kind: varchar("kind", { length: 20 }).notNull().default("general"),
  description: text("description"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Items and services with their base price. Prices are whole numbers in the app currency. */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 30 }).notNull().unique(),
    name: varchar("name", { length: 200 }).notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => catalogCategories.id, { onDelete: "restrict" }),
    unit: varchar("unit", { length: 20 }).notNull(),
    basePrice: bigint("base_price", { mode: "number" }).notNull(),
    description: text("description"),
    // Paper fields (used when the category kind is "paper").
    paperType: varchar("paper_type", { length: 80 }),
    grammage: integer("grammage"),
    paperSize: varchar("paper_size", { length: 60 }),
    // Post-press field (used when the category kind is "postpress").
    workType: varchar("work_type", { length: 80 }),
    // Inventory fields: tracked items have a stock in the inventory module.
    trackInventory: boolean("track_inventory").notNull().default(false),
    minStock: numeric("min_stock", { precision: 14, scale: 3, mode: "number" }),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("catalog_items_category_idx").on(t.categoryId),
    index("catalog_items_name_idx").on(t.name),
  ],
);

/**
 * Price lists. Exactly one list is the default list («لیست قیمت اصلی»):
 * its prices are the base prices of the items. Other lists hold optional
 * per-item prices; when an item has no price in a list, the base price is used.
 */
export const priceLists = pgTable("price_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  isDefault: boolean("is_default").notNull().default(false),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Item price in a non-default price list (an override of the base price). */
export const priceListItems = pgTable(
  "price_list_items",
  {
    priceListId: uuid("price_list_id")
      .notNull()
      .references(() => priceLists.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    price: bigint("price", { mode: "number" }).notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.priceListId, t.itemId] }),
    index("price_list_items_item_idx").on(t.itemId),
  ],
);

/**
 * Every price change of an item: base price (priceListId and priceListName are null)
 * or a price in a price list. The list name is kept as a snapshot, so history stays
 * readable after a list is renamed or deleted. newPrice null means the list price was removed.
 */
export const priceHistory = pgTable(
  "price_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => catalogItems.id, { onDelete: "cascade" }),
    priceListId: uuid("price_list_id").references(() => priceLists.id, { onDelete: "set null" }),
    priceListName: varchar("price_list_name", { length: 100 }),
    oldPrice: bigint("old_price", { mode: "number" }),
    newPrice: bigint("new_price", { mode: "number" }),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("price_history_item_idx").on(t.itemId)],
);
