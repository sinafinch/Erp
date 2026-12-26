import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  ne,
  or,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import { AppError } from "../auth/errors";
import { users } from "../auth/schema";
import {
  customerContacts,
  customerHistory,
  customerTagLinks,
  customers,
  customerTags,
} from "./schema";
import {
  customerTypeLabel,
  toLatinDigits,
  validateContactInput,
  validateCustomerInput,
  validateTagName,
  type ContactData,
  type ContactInputRaw,
  type CustomerData,
  type CustomerInputRaw,
  type CustomerType,
} from "./validation";

export const DEFAULT_CUSTOMER_TAGS = ["مشتری معمولی", "مشتری عمده", "مشتری دولتی", "مدیر دفتر"];

export type Actor = { id: string; fullName: string };

export type TagSummary = { id: string; name: string; customerCount: number };

export type ContactSummary = {
  id: string;
  customerId: string;
  name: string;
  position: string | null;
  phone: string | null;
  email: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type HistoryEntry = {
  id: string;
  action: string;
  summary: string;
  changedByName: string | null;
  createdAt: Date;
};

export type CustomerListItem = {
  id: string;
  type: CustomerType;
  name: string;
  city: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  isActive: boolean;
  tags: string[];
  createdAt: Date;
};

export type CustomerDetail = CustomerData & {
  id: string;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  tags: { id: string; name: string }[];
  contacts: ContactSummary[];
  history: HistoryEntry[];
};

export type MobileDuplicate = {
  id: string;
  name: string;
  mobile: string | null;
  city: string | null;
  isActive: boolean;
};

export type CustomerListParams = {
  q?: string;
  city?: string;
  type?: string;
  status?: string;
  tagId?: string;
  page?: number;
  pageSize?: number;
};

export type CustomerListResult = {
  items: CustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type CustomerStats = {
  total: number;
  active: number;
  newLast30Days: number;
};

type CustomerRow = typeof customers.$inferSelect;

// ---------- helpers ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function rowToData(row: CustomerRow): CustomerData {
  return {
    type: row.type as CustomerType,
    name: row.name,
    economicCode: row.economicCode,
    contactPerson: row.contactPerson,
    phone: row.phone,
    mobile: row.mobile,
    email: row.email,
    city: row.city,
    address: row.address,
    postalCode: row.postalCode,
    paymentTermsDays: row.paymentTermsDays,
    notes: row.notes,
    isActive: row.isActive,
  };
}

async function addHistory(
  db: Db,
  customerId: string,
  action: string,
  summary: string,
  actor: Actor,
): Promise<void> {
  await db.insert(customerHistory).values({
    customerId,
    action,
    summary,
    changedBy: actor.id,
    changedByName: actor.fullName,
  });
}

async function assertCustomerExists(db: Db, customerId: string): Promise<void> {
  const [row] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!row) throw new AppError("مشتری پیدا نشد.");
}

// ---------- change descriptions ----------

const FIELD_LABELS: Record<keyof CustomerData, string> = {
  type: "نوع مشتری",
  name: "نام",
  economicCode: "شناسه ملی / کد اقتصادی",
  contactPerson: "شخص رابط",
  phone: "تلفن",
  mobile: "موبایل",
  email: "ایمیل",
  city: "شهر",
  address: "آدرس",
  postalCode: "کد پستی",
  paymentTermsDays: "مهلت پرداخت (روز)",
  notes: "توضیحات",
  isActive: "وضعیت",
};

function displayValue(field: keyof CustomerData, value: CustomerData[keyof CustomerData]): string {
  if (field === "type") return customerTypeLabel(String(value));
  if (field === "isActive") return value ? "فعال" : "غیرفعال";
  if (field === "paymentTermsDays") return value === null || value === undefined ? "نقدی" : `${value} روز`;
  const text = value === null || value === undefined ? "" : String(value);
  return text === "" ? "—" : text;
}

export function describeCustomerChanges(before: CustomerData, after: CustomerData): string[] {
  const lines: string[] = [];
  for (const field of Object.keys(FIELD_LABELS) as (keyof CustomerData)[]) {
    if (before[field] !== after[field]) {
      lines.push(
        `${FIELD_LABELS[field]}: از «${displayValue(field, before[field])}» به «${displayValue(field, after[field])}»`,
      );
    }
  }
  return lines;
}

const CONTACT_LABELS: Record<keyof ContactData, string> = {
  name: "نام",
  position: "سمت",
  phone: "تلفن",
  email: "ایمیل",
};

function describeContactChanges(before: ContactData, after: ContactData): string[] {
  const lines: string[] = [];
  for (const field of Object.keys(CONTACT_LABELS) as (keyof ContactData)[]) {
    if (before[field] !== after[field]) {
      const oldValue = before[field] ?? "—";
      const newValue = after[field] ?? "—";
      lines.push(`${CONTACT_LABELS[field]}: از «${oldValue}» به «${newValue}»`);
    }
  }
  return lines;
}

// ---------- tags ----------

export async function listTags(db: Db): Promise<TagSummary[]> {
  const rows = await db
    .select({
      id: customerTags.id,
      name: customerTags.name,
      customerCount: count(customerTagLinks.customerId),
    })
    .from(customerTags)
    .leftJoin(customerTagLinks, eq(customerTagLinks.tagId, customerTags.id))
    .groupBy(customerTags.id, customerTags.name)
    .orderBy(asc(customerTags.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    customerCount: Number(row.customerCount ?? 0),
  }));
}

export async function getOrCreateTag(db: Db, rawName: string): Promise<{ id: string; name: string }> {
  const name = validateTagName(rawName);
  const [existing] = await db
    .select({ id: customerTags.id, name: customerTags.name })
    .from(customerTags)
    .where(eq(customerTags.name, name))
    .limit(1);
  if (existing) return existing;
  const [created] = await db.insert(customerTags).values({ name }).returning();
  return { id: created.id, name: created.name };
}

export async function createTag(db: Db, rawName: string): Promise<{ id: string; name: string }> {
  const name = validateTagName(rawName);
  const [existing] = await db
    .select({ id: customerTags.id })
    .from(customerTags)
    .where(eq(customerTags.name, name))
    .limit(1);
  if (existing) throw new AppError("برچسبی با این نام از قبل وجود دارد.");
  const [created] = await db.insert(customerTags).values({ name }).returning();
  return { id: created.id, name: created.name };
}

export async function deleteTag(db: Db, tagId: string): Promise<void> {
  const [existing] = await db
    .select({ id: customerTags.id })
    .from(customerTags)
    .where(eq(customerTags.id, tagId))
    .limit(1);
  if (!existing) throw new AppError("برچسب پیدا نشد.");
  // Links in customer_tag_links are removed by cascade.
  await db.delete(customerTags).where(eq(customerTags.id, tagId));
}

/** Creates the default tags once, when there is no tag at all. */
export async function ensureDefaultCustomerTags(db: Db): Promise<string[]> {
  const [row] = await db.select({ n: count() }).from(customerTags);
  if (Number(row?.n ?? 0) > 0) return [];
  await db.insert(customerTags).values(DEFAULT_CUSTOMER_TAGS.map((name) => ({ name })));
  return [`${DEFAULT_CUSTOMER_TAGS.length} برچسب پیش‌فرض مشتری ساخته شد.`];
}

async function resolveTagIds(
  db: Db,
  tagIds: string[],
  newTagName: string | null,
): Promise<string[]> {
  const unique = [...new Set(tagIds.filter((id) => typeof id === "string" && id !== ""))];
  if (unique.length > 0) {
    const found = await db
      .select({ id: customerTags.id })
      .from(customerTags)
      .where(inArray(customerTags.id, unique));
    if (found.length !== unique.length) throw new AppError("برچسب انتخاب‌شده پیدا نشد.");
  }
  if (newTagName) {
    const tag = await getOrCreateTag(db, newTagName);
    if (!unique.includes(tag.id)) unique.push(tag.id);
  }
  return unique;
}

async function getCustomerTagsDetailed(
  db: Db,
  customerId: string,
): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: customerTags.id, name: customerTags.name })
    .from(customerTagLinks)
    .innerJoin(customerTags, eq(customerTagLinks.tagId, customerTags.id))
    .where(eq(customerTagLinks.customerId, customerId))
    .orderBy(asc(customerTags.name));
}

async function getTagsByCustomer(
  db: Db,
  customerIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (customerIds.length === 0) return map;
  const rows = await db
    .select({ customerId: customerTagLinks.customerId, name: customerTags.name })
    .from(customerTagLinks)
    .innerJoin(customerTags, eq(customerTagLinks.tagId, customerTags.id))
    .where(inArray(customerTagLinks.customerId, customerIds))
    .orderBy(asc(customerTags.name));
  for (const row of rows) {
    const list = map.get(row.customerId) ?? [];
    list.push(row.name);
    map.set(row.customerId, list);
  }
  return map;
}

// ---------- customers: read ----------

export async function getCities(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ city: customers.city })
    .from(customers)
    .where(and(isNotNull(customers.city), ne(customers.city, "")))
    .orderBy(asc(customers.city));
  return rows.map((row) => row.city as string);
}

export async function listCustomers(
  db: Db,
  params: CustomerListParams = {},
): Promise<CustomerListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];

  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needle = `%${escapeLike(toLatinDigits(q))}%`;
    conditions.push(
      or(
        ilike(customers.name, needle),
        ilike(customers.contactPerson, needle),
        ilike(customers.phone, needle),
        ilike(customers.mobile, needle),
        ilike(customers.email, needle),
        ilike(customers.city, needle),
        ilike(customers.economicCode, needle),
      )!,
    );
  }
  if (params.city) conditions.push(eq(customers.city, params.city));
  if (params.type === "individual" || params.type === "company") {
    conditions.push(eq(customers.type, params.type));
  }
  if (params.status === "active") conditions.push(eq(customers.isActive, true));
  if (params.status === "inactive") conditions.push(eq(customers.isActive, false));
  if (params.tagId) {
    conditions.push(
      inArray(
        customers.id,
        db
          .select({ customerId: customerTagLinks.customerId })
          .from(customerTagLinks)
          .where(eq(customerTagLinks.tagId, params.tagId)),
      ),
    );
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db.select({ n: count() }).from(customers).where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: customers.id,
      type: customers.type,
      name: customers.name,
      city: customers.city,
      phone: customers.phone,
      mobile: customers.mobile,
      email: customers.email,
      isActive: customers.isActive,
      createdAt: customers.createdAt,
    })
    .from(customers)
    .where(where)
    .orderBy(desc(customers.createdAt), asc(customers.name))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const tagsByCustomer = await getTagsByCustomer(
    db,
    rows.map((row) => row.id),
  );

  return {
    items: rows.map((row) => ({
      ...row,
      type: row.type as CustomerType,
      tags: tagsByCustomer.get(row.id) ?? [],
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getCustomer(db: Db, customerId: string): Promise<CustomerDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");

  const [row] = await db
    .select({
      customer: customers,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
    })
    .from(customers)
    .leftJoin(creator, eq(customers.createdBy, creator.id))
    .leftJoin(updater, eq(customers.updatedBy, updater.id))
    .where(eq(customers.id, customerId))
    .limit(1);

  if (!row) return null;

  const c = row.customer;
  const [tags, contacts, history] = await Promise.all([
    getCustomerTagsDetailed(db, customerId),
    db
      .select()
      .from(customerContacts)
      .where(eq(customerContacts.customerId, customerId))
      .orderBy(asc(customerContacts.createdAt), asc(customerContacts.name)),
    db
      .select({
        id: customerHistory.id,
        action: customerHistory.action,
        summary: customerHistory.summary,
        changedByName: customerHistory.changedByName,
        createdAt: customerHistory.createdAt,
      })
      .from(customerHistory)
      .where(eq(customerHistory.customerId, customerId))
      .orderBy(desc(customerHistory.createdAt), desc(customerHistory.id)),
  ]);

  return {
    id: c.id,
    ...rowToData(c),
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    tags,
    contacts,
    history,
  };
}

/** Finds other customers with the same mobile number. Used for a warning, never to block saving. */
export async function findMobileDuplicates(
  db: Db,
  mobile: string | null,
  excludeCustomerId?: string,
): Promise<MobileDuplicate[]> {
  if (!mobile) return [];
  const conditions: SQL[] = [eq(customers.mobile, mobile)];
  if (excludeCustomerId) conditions.push(ne(customers.id, excludeCustomerId));

  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      mobile: customers.mobile,
      city: customers.city,
      isActive: customers.isActive,
    })
    .from(customers)
    .where(and(...conditions))
    .orderBy(asc(customers.name));
  return rows;
}

export async function getCustomerStats(db: Db): Promise<CustomerStats> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [[totalRow], [activeRow], [newRow]] = await Promise.all([
    db.select({ n: count() }).from(customers),
    db.select({ n: count() }).from(customers).where(eq(customers.isActive, true)),
    db.select({ n: count() }).from(customers).where(gte(customers.createdAt, since)),
  ]);
  return {
    total: Number(totalRow?.n ?? 0),
    active: Number(activeRow?.n ?? 0),
    newLast30Days: Number(newRow?.n ?? 0),
  };
}

// ---------- customers: write ----------

export async function createCustomer(
  db: Db,
  actor: Actor,
  raw: CustomerInputRaw,
): Promise<{ id: string; warnings: string[] }> {
  const { data, newTagName } = validateCustomerInput(raw);
  const tagIds = await resolveTagIds(db, raw.tagIds ?? [], newTagName);

  const [created] = await db
    .insert(customers)
    .values({
      ...data,
      createdBy: actor.id,
      updatedBy: actor.id,
    })
    .returning();

  if (tagIds.length > 0) {
    await db
      .insert(customerTagLinks)
      .values(tagIds.map((tagId) => ({ customerId: created.id, tagId })));
  }

  await addHistory(db, created.id, "created", `مشتری «${data.name}» ساخته شد.`, actor);

  const duplicates = await findMobileDuplicates(db, data.mobile, created.id);
  const warnings =
    duplicates.length > 0
      ? [
          `مشتری دیگری با همین شماره موبایل وجود دارد: ${duplicates
            .map((d) => `«${d.name}»`)
            .join("، ")}.`,
        ]
      : [];

  return { id: created.id, warnings };
}

export async function updateCustomer(
  db: Db,
  actor: Actor,
  customerId: string,
  raw: CustomerInputRaw,
): Promise<{ warnings: string[]; changes: string[] }> {
  const [existing] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!existing) throw new AppError("مشتری پیدا نشد.");

  const { data, newTagName } = validateCustomerInput(raw);
  const tagIds = await resolveTagIds(db, raw.tagIds ?? [], newTagName);

  const beforeLinks = await db
    .select({ tagId: customerTagLinks.tagId, name: customerTags.name })
    .from(customerTagLinks)
    .innerJoin(customerTags, eq(customerTagLinks.tagId, customerTags.id))
    .where(eq(customerTagLinks.customerId, customerId));
  const beforeNames = beforeLinks.map((link) => link.name).sort();

  const afterLinks = tagIds.length
    ? await db
        .select({ id: customerTags.id, name: customerTags.name })
        .from(customerTags)
        .where(inArray(customerTags.id, tagIds))
    : [];
  const afterNames = afterLinks.map((tag) => tag.name).sort();

  const changes = describeCustomerChanges(rowToData(existing), data);

  const addedNames = afterNames.filter((name) => !beforeNames.includes(name));
  const removedNames = beforeNames.filter((name) => !afterNames.includes(name));
  if (addedNames.length > 0) {
    changes.push(`برچسب‌ها: ${addedNames.map((name) => `«${name}»`).join("، ")} اضافه شد`);
  }
  if (removedNames.length > 0) {
    changes.push(`برچسب‌ها: ${removedNames.map((name) => `«${name}»`).join("، ")} حذف شد`);
  }

  if (changes.length > 0) {
    await db
      .update(customers)
      .set({ ...data, updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(customers.id, customerId));

    await db.delete(customerTagLinks).where(eq(customerTagLinks.customerId, customerId));
    if (tagIds.length > 0) {
      await db
        .insert(customerTagLinks)
        .values(tagIds.map((tagId) => ({ customerId, tagId })));
    }

    await addHistory(db, customerId, "updated", changes.join("؛ "), actor);
  }

  const duplicates = await findMobileDuplicates(db, data.mobile, customerId);
  const warnings =
    duplicates.length > 0
      ? [
          `مشتری دیگری با همین شماره موبایل وجود دارد: ${duplicates
            .map((d) => `«${d.name}»`)
            .join("، ")}.`,
        ]
      : [];

  return { warnings, changes };
}

// ---------- contacts ----------

export async function addContact(
  db: Db,
  actor: Actor,
  customerId: string,
  raw: ContactInputRaw,
): Promise<ContactSummary> {
  await assertCustomerExists(db, customerId);
  const data = validateContactInput(raw);

  const [created] = await db
    .insert(customerContacts)
    .values({ customerId, ...data })
    .returning();

  const suffix = data.position ? ` (${data.position})` : "";
  await addHistory(db, customerId, "contact_added", `مخاطب «${data.name}»${suffix} اضافه شد.`, actor);
  return created;
}

export async function getContact(
  db: Db,
  customerId: string,
  contactId: string,
): Promise<ContactSummary | null> {
  const [row] = await db
    .select()
    .from(customerContacts)
    .where(and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)))
    .limit(1);
  return row ?? null;
}

export async function updateContact(
  db: Db,
  actor: Actor,
  customerId: string,
  contactId: string,
  raw: ContactInputRaw,
): Promise<{ contact: ContactSummary; changes: string[] }> {
  const existing = await getContact(db, customerId, contactId);
  if (!existing) throw new AppError("مخاطب پیدا نشد.");

  const data = validateContactInput(raw);
  const before: ContactData = {
    name: existing.name,
    position: existing.position,
    phone: existing.phone,
    email: existing.email,
  };
  const changes = describeContactChanges(before, data);
  if (changes.length === 0) return { contact: existing, changes };

  const [updated] = await db
    .update(customerContacts)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(customerContacts.id, contactId))
    .returning();

  await addHistory(
    db,
    customerId,
    "contact_updated",
    `مخاطب «${data.name}» ویرایش شد: ${changes.join("؛ ")}`,
    actor,
  );
  return { contact: updated, changes };
}

export async function deleteContact(
  db: Db,
  actor: Actor,
  customerId: string,
  contactId: string,
): Promise<void> {
  const existing = await getContact(db, customerId, contactId);
  if (!existing) throw new AppError("مخاطب پیدا نشد.");

  await db.delete(customerContacts).where(eq(customerContacts.id, contactId));
  await addHistory(db, customerId, "contact_removed", `مخاطب «${existing.name}» حذف شد.`, actor);
}
