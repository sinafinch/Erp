import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";

/**
 * Customers of the print shop: individuals (حقیقی) or companies (حقوقی).
 * Name holds the person's full name or the company name.
 */
export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: varchar("type", { length: 20 }).notNull().default("individual"),
    name: varchar("name", { length: 200 }).notNull(),
    economicCode: varchar("economic_code", { length: 20 }),
    contactPerson: varchar("contact_person", { length: 120 }),
    phone: varchar("phone", { length: 30 }),
    mobile: varchar("mobile", { length: 20 }),
    email: varchar("email", { length: 200 }),
    city: varchar("city", { length: 100 }),
    address: text("address"),
    postalCode: varchar("postal_code", { length: 20 }),
    /** Payment term in days; the invoice due date defaults to issue date + this. null = cash (0 days). */
    paymentTermsDays: integer("payment_terms_days"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("customers_name_idx").on(t.name),
    index("customers_mobile_idx").on(t.mobile),
    index("customers_city_idx").on(t.city),
  ],
);

/** Customer labels, for example «مشتری معمولی» or «مشتری عمده». A customer can have several. */
export const customerTags = pgTable("customer_tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 60 }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customerTagLinks = pgTable(
  "customer_tag_links",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => customerTags.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.customerId, t.tagId] }),
    index("customer_tag_links_tag_idx").on(t.tagId),
  ],
);

/** People who work with a customer (رابط‌ها). A customer can have many. */
export const customerContacts = pgTable(
  "customer_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    position: varchar("position", { length: 120 }),
    phone: varchar("phone", { length: 30 }),
    email: varchar("email", { length: 200 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_contacts_customer_idx").on(t.customerId)],
);

/**
 * Change history of a customer: who created or edited it, and what changed.
 * changedByName is a snapshot, so the record stays readable if the user is deleted.
 */
export const customerHistory = pgTable(
  "customer_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    action: varchar("action", { length: 30 }).notNull(),
    summary: text("summary").notNull(),
    changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
    changedByName: varchar("changed_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_history_customer_idx").on(t.customerId)],
);
