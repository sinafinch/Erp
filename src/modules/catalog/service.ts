import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  isNull,
  ne,
  or,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import { toCsv } from "../../lib/csv";
import { AppError } from "../auth/errors";
import { users } from "../auth/schema";
import {
  CURRENCY_KEY,
  currencyLabel,
  getCurrency,
  getSetting,
  isCurrency,
  setSetting,
} from "../settings/service";
import { catalogCategories, catalogItems, priceHistory, priceListItems, priceLists } from "./schema";
import {
  categoryKindLabel,
  toLatinDigits,
  unitLabel,
  validateCategoryInput,
  validateItemInput,
  validatePrice,
  validatePriceListInput,
  type CategoryInputRaw,
  type CategoryKind,
  type ItemData,
  type ItemInputRaw,
  type PriceListInputRaw,
  type UnitKey,
} from "./validation";

export type Actor = { id: string; fullName: string };

export type CategorySummary = {
  id: string;
  name: string;
  kind: CategoryKind;
  description: string | null;
  sortOrder: number;
  itemCount: number;
  activeItemCount: number;
  createdAt: Date;
};

export type CatalogItemSummary = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  categoryKind: CategoryKind;
  unit: UnitKey;
  basePrice: number;
  paperType: string | null;
  grammage: number | null;
  paperSize: string | null;
  workType: string | null;
  trackInventory: boolean;
  minStock: number | null;
  isActive: boolean;
  createdAt: Date;
};

export type ListPriceEntry = {
  priceListId: string;
  priceListName: string;
  isDefault: boolean;
  overridePrice: number | null;
  effectivePrice: number;
};

export type PriceHistoryEntry = {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  priceListId: string | null;
  priceListName: string | null;
  oldPrice: number | null;
  newPrice: number | null;
  changedByName: string | null;
  createdAt: Date;
};

export type CatalogItemDetail = CatalogItemSummary & {
  description: string | null;
  createdByName: string | null;
  updatedByName: string | null;
  updatedAt: Date;
  listPrices: ListPriceEntry[];
  history: PriceHistoryEntry[];
};

export type PriceListSummary = {
  id: string;
  name: string;
  isDefault: boolean;
  description: string | null;
  overrideCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PriceListEntry = {
  itemId: string;
  code: string;
  name: string;
  categoryName: string;
  unit: UnitKey;
  basePrice: number;
  overridePrice: number | null;
  effectivePrice: number;
};

export type PriceListPage = {
  items: PriceListEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type ItemListParams = {
  q?: string;
  categoryId?: string;
  status?: string;
  page?: number;
  pageSize?: number;
};

export type ItemListResult = {
  items: CatalogItemSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type CatalogStats = {
  totalItems: number;
  activeItems: number;
  categories: number;
  priceLists: number;
};

export type PriceHistoryFilter = {
  itemId?: string;
  priceListId?: string;
  baseOnly?: boolean;
  limit?: number;
};

type CategoryRow = typeof catalogCategories.$inferSelect;
type ItemRow = typeof catalogItems.$inferSelect;
type PriceListRow = typeof priceLists.$inferSelect;

export const DEFAULT_CATEGORIES: ReadonlyArray<{
  name: string;
  kind: CategoryKind;
  description: string;
  sortOrder: number;
}> = [
  { name: "کاغذ", kind: "paper", description: "انواع کاغذ و مقوا", sortOrder: 1 },
  { name: "خدمات چاپ", kind: "general", description: "چاپ، کپی و خدمات چاپی", sortOrder: 2 },
  {
    name: "خدمات پس از چاپ",
    kind: "postpress",
    description: "سلفون، یووی، برش، صحافی، دایکات و ...",
    sortOrder: 3,
  },
  { name: "مواد مصرفی", kind: "general", description: "مرکب، زینک و سایر مواد", sortOrder: 4 },
];

export const DEFAULT_PRICE_LIST_NAME = "لیست قیمت اصلی";

// ---------- helpers ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** The price used for an item in a list: the list price when set, otherwise the base price. */
export function resolveEffectivePrice(
  basePrice: number,
  overridePrice: number | null | undefined,
): number {
  return overridePrice === null || overridePrice === undefined ? basePrice : overridePrice;
}

async function addPriceHistory(
  db: Db,
  input: {
    itemId: string;
    priceListId: string | null;
    priceListName: string | null;
    oldPrice: number | null;
    newPrice: number | null;
    actor: Actor;
  },
): Promise<void> {
  await db.insert(priceHistory).values({
    itemId: input.itemId,
    priceListId: input.priceListId,
    priceListName: input.priceListName,
    oldPrice: input.oldPrice,
    newPrice: input.newPrice,
    changedBy: input.actor.id,
    changedByName: input.actor.fullName,
  });
}

async function getCategoryRow(db: Db, id: string): Promise<CategoryRow | null> {
  const [row] = await db
    .select()
    .from(catalogCategories)
    .where(eq(catalogCategories.id, id))
    .limit(1);
  return row ?? null;
}

async function getPriceListRow(db: Db, id: string): Promise<PriceListRow | null> {
  const [row] = await db.select().from(priceLists).where(eq(priceLists.id, id)).limit(1);
  return row ?? null;
}

async function getDefaultPriceListRow(db: Db): Promise<PriceListRow | null> {
  const [row] = await db
    .select()
    .from(priceLists)
    .where(eq(priceLists.isDefault, true))
    .limit(1);
  return row ?? null;
}

// ---------- seed ----------

/** Creates the default categories, the default price list and the currency once. */
export async function ensureDefaultCatalog(db: Db): Promise<string[]> {
  const messages: string[] = [];

  const [categoryCount] = await db.select({ n: count() }).from(catalogCategories);
  if (Number(categoryCount?.n ?? 0) === 0) {
    await db.insert(catalogCategories).values(DEFAULT_CATEGORIES.map((category) => ({ ...category })));
    messages.push(`${DEFAULT_CATEGORIES.length} دسته‌بندی پیش‌فرض کالا ساخته شد.`);
  }

  const [listCount] = await db.select({ n: count() }).from(priceLists);
  if (Number(listCount?.n ?? 0) === 0) {
    await db.insert(priceLists).values({
      name: DEFAULT_PRICE_LIST_NAME,
      isDefault: true,
      description: "قیمت پایه کالاها و خدمات",
    });
    messages.push(`«${DEFAULT_PRICE_LIST_NAME}» ساخته شد.`);
  }

  if ((await getSetting(db, CURRENCY_KEY)) === null) {
    await setSetting(db, CURRENCY_KEY, "toman");
  }

  return messages;
}

// ---------- currency ----------

/** The currency can be chosen once; after the first item it is locked. */
export async function setCurrency(db: Db, actor: Actor, currency: string): Promise<void> {
  if (!isCurrency(currency)) throw new AppError("واحد پول معتبر نیست.");
  const [row] = await db.select({ n: count() }).from(catalogItems);
  if (Number(row?.n ?? 0) > 0) {
    throw new AppError("بعد از ثبت کالا، واحد پول قابل تغییر نیست.");
  }
  await setSetting(db, CURRENCY_KEY, currency, actor.id);
}

export { getCurrency };

// ---------- categories ----------

async function buildCategory(db: Db, row: CategoryRow): Promise<CategorySummary> {
  const [[totalRow], [activeRow]] = await Promise.all([
    db
      .select({ n: count() })
      .from(catalogItems)
      .where(eq(catalogItems.categoryId, row.id)),
    db
      .select({ n: count() })
      .from(catalogItems)
      .where(and(eq(catalogItems.categoryId, row.id), eq(catalogItems.isActive, true))),
  ]);
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as CategoryKind,
    description: row.description,
    sortOrder: row.sortOrder,
    itemCount: Number(totalRow?.n ?? 0),
    activeItemCount: Number(activeRow?.n ?? 0),
    createdAt: row.createdAt,
  };
}

export async function listCategories(db: Db): Promise<CategorySummary[]> {
  const rows = await db
    .select()
    .from(catalogCategories)
    .orderBy(asc(catalogCategories.sortOrder), asc(catalogCategories.name));

  const totals = await db
    .select({ categoryId: catalogItems.categoryId, n: count() })
    .from(catalogItems)
    .groupBy(catalogItems.categoryId);
  const actives = await db
    .select({ categoryId: catalogItems.categoryId, n: count() })
    .from(catalogItems)
    .where(eq(catalogItems.isActive, true))
    .groupBy(catalogItems.categoryId);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind as CategoryKind,
    description: row.description,
    sortOrder: row.sortOrder,
    itemCount: Number(totals.find((t) => t.categoryId === row.id)?.n ?? 0),
    activeItemCount: Number(actives.find((a) => a.categoryId === row.id)?.n ?? 0),
    createdAt: row.createdAt,
  }));
}

export async function getCategory(db: Db, categoryId: string): Promise<CategorySummary | null> {
  const row = await getCategoryRow(db, categoryId);
  return row ? buildCategory(db, row) : null;
}

export async function createCategory(
  db: Db,
  raw: CategoryInputRaw,
): Promise<CategorySummary> {
  const data = validateCategoryInput(raw);

  const duplicate = await db
    .select({ id: catalogCategories.id })
    .from(catalogCategories)
    .where(eq(catalogCategories.name, data.name))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("دسته‌بندی‌ای با این نام از قبل وجود دارد.");

  const [last] = await db
    .select({ sortOrder: catalogCategories.sortOrder })
    .from(catalogCategories)
    .orderBy(desc(catalogCategories.sortOrder))
    .limit(1);

  const [created] = await db
    .insert(catalogCategories)
    .values({ ...data, sortOrder: (last?.sortOrder ?? 0) + 1 })
    .returning();

  return buildCategory(db, created);
}

export async function updateCategory(
  db: Db,
  categoryId: string,
  raw: CategoryInputRaw,
): Promise<CategorySummary> {
  const existing = await getCategoryRow(db, categoryId);
  if (!existing) throw new AppError("دسته‌بندی پیدا نشد.");

  const data = validateCategoryInput(raw);

  const duplicate = await db
    .select({ id: catalogCategories.id })
    .from(catalogCategories)
    .where(and(eq(catalogCategories.name, data.name), ne(catalogCategories.id, categoryId)))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("دسته‌بندی‌ای با این نام از قبل وجود دارد.");

  await db
    .update(catalogCategories)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(catalogCategories.id, categoryId));

  return (await getCategory(db, categoryId))!;
}

export async function deleteCategory(db: Db, categoryId: string): Promise<void> {
  const existing = await getCategoryRow(db, categoryId);
  if (!existing) throw new AppError("دسته‌بندی پیدا نشد.");

  const [{ n }] = await db
    .select({ n: count() })
    .from(catalogItems)
    .where(eq(catalogItems.categoryId, categoryId));
  if (Number(n) > 0) {
    throw new AppError("این دسته‌بندی کالا دارد. اول کالاها را به دسته دیگری منتقل کنید.");
  }

  await db.delete(catalogCategories).where(eq(catalogCategories.id, categoryId));
}

// ---------- items: read ----------

export async function nextItemCode(db: Db): Promise<string> {
  const rows = await db
    .select({ code: catalogItems.code })
    .from(catalogItems)
    .where(ilike(catalogItems.code, "ITM-%"));

  let max = 0;
  for (const row of rows) {
    const match = /^ITM-(\d+)$/i.exec(row.code);
    if (match) max = Math.max(max, Number(match[1]));
  }

  const existing = new Set(rows.map((row) => row.code.toUpperCase()));
  let next = max + 1;
  let code = `ITM-${String(next).padStart(4, "0")}`;
  while (existing.has(code)) {
    next += 1;
    code = `ITM-${String(next).padStart(4, "0")}`;
  }
  return code;
}

async function assertCodeAvailable(db: Db, code: string, excludeItemId?: string): Promise<void> {
  const conditions: SQL[] = [eq(catalogItems.code, code)];
  if (excludeItemId) conditions.push(ne(catalogItems.id, excludeItemId));
  const [row] = await db
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(and(...conditions))
    .limit(1);
  if (row) throw new AppError(`کد «${code}» قبلاً برای کالای دیگری ثبت شده است.`);
}

export async function listItems(
  db: Db,
  params: ItemListParams = {},
): Promise<ItemListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];

  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needle = `%${escapeLike(toLatinDigits(q))}%`;
    conditions.push(
      or(
        ilike(catalogItems.name, needle),
        ilike(catalogItems.code, needle),
        ilike(catalogItems.paperType, needle),
        ilike(catalogItems.workType, needle),
        ilike(catalogItems.description, needle),
      )!,
    );
  }
  if (params.categoryId) conditions.push(eq(catalogItems.categoryId, params.categoryId));
  if (params.status === "active") conditions.push(eq(catalogItems.isActive, true));
  if (params.status === "inactive") conditions.push(eq(catalogItems.isActive, false));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db.select({ n: count() }).from(catalogItems).where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      categoryId: catalogItems.categoryId,
      categoryName: catalogCategories.name,
      categoryKind: catalogCategories.kind,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      paperType: catalogItems.paperType,
      grammage: catalogItems.grammage,
      paperSize: catalogItems.paperSize,
      workType: catalogItems.workType,
      trackInventory: catalogItems.trackInventory,
      minStock: catalogItems.minStock,
      isActive: catalogItems.isActive,
      createdAt: catalogItems.createdAt,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .where(where)
    .orderBy(
      asc(catalogCategories.sortOrder),
      asc(catalogCategories.name),
      asc(catalogItems.name),
      asc(catalogItems.code),
    )
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map((row) => ({
      ...row,
      categoryKind: row.categoryKind as CategoryKind,
      unit: row.unit as UnitKey,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function listPriceHistory(
  db: Db,
  filter: PriceHistoryFilter = {},
): Promise<PriceHistoryEntry[]> {
  const conditions: SQL[] = [];
  if (filter.itemId) conditions.push(eq(priceHistory.itemId, filter.itemId));
  if (filter.baseOnly) {
    // Base price history has no list name. Rows from deleted lists keep their list name.
    conditions.push(isNull(priceHistory.priceListName));
  } else if (filter.priceListId) {
    conditions.push(eq(priceHistory.priceListId, filter.priceListId));
  }

  const rows = await db
    .select({
      id: priceHistory.id,
      itemId: priceHistory.itemId,
      itemCode: catalogItems.code,
      itemName: catalogItems.name,
      priceListId: priceHistory.priceListId,
      priceListName: priceHistory.priceListName,
      oldPrice: priceHistory.oldPrice,
      newPrice: priceHistory.newPrice,
      changedByName: priceHistory.changedByName,
      createdAt: priceHistory.createdAt,
    })
    .from(priceHistory)
    .innerJoin(catalogItems, eq(priceHistory.itemId, catalogItems.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(priceHistory.createdAt), desc(priceHistory.id))
    .limit(Math.min(Math.max(filter.limit ?? 50, 1), 500));

  return rows;
}

export async function getItem(db: Db, itemId: string): Promise<CatalogItemDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");

  const [row] = await db
    .select({
      item: catalogItems,
      categoryName: catalogCategories.name,
      categoryKind: catalogCategories.kind,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .leftJoin(creator, eq(catalogItems.createdBy, creator.id))
    .leftJoin(updater, eq(catalogItems.updatedBy, updater.id))
    .where(eq(catalogItems.id, itemId))
    .limit(1);

  if (!row) return null;

  const item = row.item;
  const [lists, overrides, history] = await Promise.all([
    listPriceLists(db),
    db
      .select({ priceListId: priceListItems.priceListId, price: priceListItems.price })
      .from(priceListItems)
      .where(eq(priceListItems.itemId, itemId)),
    listPriceHistory(db, { itemId, limit: 100 }),
  ]);

  const overrideMap = new Map(overrides.map((o) => [o.priceListId, o.price]));
  const listPrices: ListPriceEntry[] = lists.map((list) => {
    const overridePrice = list.isDefault ? null : (overrideMap.get(list.id) ?? null);
    return {
      priceListId: list.id,
      priceListName: list.name,
      isDefault: list.isDefault,
      overridePrice,
      effectivePrice: resolveEffectivePrice(item.basePrice, overridePrice),
    };
  });

  return {
    id: item.id,
    code: item.code,
    name: item.name,
    categoryId: item.categoryId,
    categoryName: row.categoryName,
    categoryKind: row.categoryKind as CategoryKind,
    unit: item.unit as UnitKey,
    basePrice: item.basePrice,
    paperType: item.paperType,
    grammage: item.grammage,
    paperSize: item.paperSize,
    workType: item.workType,
    trackInventory: item.trackInventory,
    minStock: item.minStock,
    isActive: item.isActive,
    description: item.description,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    listPrices,
    history,
  };
}

// ---------- items: write ----------

function describeItemChanges(
  before: ItemRow,
  after: ItemData,
  code: string,
  oldCategoryName: string,
  newCategoryName: string,
): string[] {
  const lines: string[] = [];
  if (before.code !== code) lines.push(`کد: از «${before.code}» به «${code}»`);
  if (before.name !== after.name) lines.push(`نام: از «${before.name}» به «${after.name}»`);
  if (before.categoryId !== after.categoryId) {
    lines.push(`دسته‌بندی: از «${oldCategoryName}» به «${newCategoryName}»`);
  }
  if (before.unit !== after.unit) {
    lines.push(`واحد: از «${unitLabel(before.unit)}» به «${unitLabel(after.unit)}»`);
  }
  if (before.basePrice !== after.basePrice) {
    lines.push(`قیمت پایه: از «${before.basePrice}» به «${after.basePrice}»`);
  }
  if ((before.paperType ?? null) !== after.paperType) lines.push("نوع کاغذ تغییر کرد");
  if ((before.grammage ?? null) !== after.grammage) lines.push("گراماژ تغییر کرد");
  if ((before.paperSize ?? null) !== after.paperSize) lines.push("ابعاد کاغذ تغییر کرد");
  if ((before.workType ?? null) !== after.workType) lines.push("نوع کار تغییر کرد");
  if (before.trackInventory !== after.trackInventory) {
    lines.push(
      after.trackInventory
        ? "انبارداری: فعال شد"
        : "انبارداری: غیرفعال شد (موجودی و گردش‌های قبلی در انبار می‌مانند)",
    );
  }
  if ((before.minStock ?? null) !== after.minStock) {
    lines.push(
      after.minStock === null
        ? "حداقل موجودی: حذف شد"
        : `حداقل موجودی: «${after.minStock}»`,
    );
  }
  if (before.isActive !== after.isActive) {
    lines.push(`وضعیت: از «${before.isActive ? "فعال" : "غیرفعال"}» به «${after.isActive ? "فعال" : "غیرفعال"}»`);
  }
  if ((before.description ?? null) !== after.description) lines.push("توضیحات تغییر کرد");
  return lines;
}

export async function createItem(
  db: Db,
  actor: Actor,
  raw: ItemInputRaw,
): Promise<{ id: string; code: string }> {
  const category = raw.categoryId ? await getCategoryRow(db, raw.categoryId.trim()) : null;
  if (!category) throw new AppError("دسته‌بندی انتخاب‌شده پیدا نشد.");

  const data = validateItemInput(raw, category.kind as CategoryKind);

  let code = data.code;
  if (!code) {
    code = await nextItemCode(db);
  } else {
    await assertCodeAvailable(db, code);
  }

  const [created] = await db
    .insert(catalogItems)
    .values({ ...data, code, createdBy: actor.id, updatedBy: actor.id })
    .returning();

  await addPriceHistory(db, {
    itemId: created.id,
    priceListId: null,
    priceListName: null,
    oldPrice: null,
    newPrice: data.basePrice,
    actor,
  });

  return { id: created.id, code: created.code };
}

export async function updateItem(
  db: Db,
  actor: Actor,
  itemId: string,
  raw: ItemInputRaw,
): Promise<{ code: string; priceChanged: boolean; changes: string[] }> {
  const [existing] = await db.select().from(catalogItems).where(eq(catalogItems.id, itemId)).limit(1);
  if (!existing) throw new AppError("کالا پیدا نشد.");

  const category = raw.categoryId ? await getCategoryRow(db, raw.categoryId.trim()) : null;
  if (!category) throw new AppError("دسته‌بندی انتخاب‌شده پیدا نشد.");
  const oldCategory = await getCategoryRow(db, existing.categoryId);

  const data = validateItemInput(raw, category.kind as CategoryKind);
  // An empty code field on edit keeps the current code.
  const code = data.code ?? existing.code;
  if (code !== existing.code) await assertCodeAvailable(db, code, itemId);

  const changes = describeItemChanges(
    existing,
    data,
    code,
    oldCategory?.name ?? "—",
    category.name,
  );

  if (changes.length === 0) {
    return { code, priceChanged: false, changes };
  }

  await db
    .update(catalogItems)
    .set({ ...data, code, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(catalogItems.id, itemId));

  const priceChanged = existing.basePrice !== data.basePrice;
  if (priceChanged) {
    await addPriceHistory(db, {
      itemId,
      priceListId: null,
      priceListName: null,
      oldPrice: existing.basePrice,
      newPrice: data.basePrice,
      actor,
    });
  }

  return { code, priceChanged, changes };
}

// ---------- price lists ----------

export async function listPriceLists(db: Db): Promise<PriceListSummary[]> {
  const rows = await db
    .select()
    .from(priceLists)
    .orderBy(desc(priceLists.isDefault), asc(priceLists.name));

  const counts = await db
    .select({ priceListId: priceListItems.priceListId, n: count() })
    .from(priceListItems)
    .groupBy(priceListItems.priceListId);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
    description: row.description,
    overrideCount: Number(counts.find((c) => c.priceListId === row.id)?.n ?? 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function getPriceList(db: Db, priceListId: string): Promise<PriceListSummary | null> {
  const row = await getPriceListRow(db, priceListId);
  if (!row) return null;
  const [countRow] = await db
    .select({ n: count() })
    .from(priceListItems)
    .where(eq(priceListItems.priceListId, priceListId));
  return {
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
    description: row.description,
    overrideCount: Number(countRow?.n ?? 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createPriceList(db: Db, raw: PriceListInputRaw): Promise<PriceListSummary> {
  const data = validatePriceListInput(raw);

  const duplicate = await db
    .select({ id: priceLists.id })
    .from(priceLists)
    .where(eq(priceLists.name, data.name))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("لیست قیمتی با این نام از قبل وجود دارد.");

  const [created] = await db
    .insert(priceLists)
    .values({ ...data, isDefault: false })
    .returning();

  return (await getPriceList(db, created.id))!;
}

export async function updatePriceList(
  db: Db,
  priceListId: string,
  raw: PriceListInputRaw,
): Promise<PriceListSummary> {
  const existing = await getPriceListRow(db, priceListId);
  if (!existing) throw new AppError("لیست قیمت پیدا نشد.");
  if (existing.isDefault) throw new AppError("لیست قیمت اصلی قابل تغییر نیست.");

  const data = validatePriceListInput(raw);

  const duplicate = await db
    .select({ id: priceLists.id })
    .from(priceLists)
    .where(and(eq(priceLists.name, data.name), ne(priceLists.id, priceListId)))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("لیست قیمتی با این نام از قبل وجود دارد.");

  await db
    .update(priceLists)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(priceLists.id, priceListId));

  return (await getPriceList(db, priceListId))!;
}

export async function deletePriceList(db: Db, priceListId: string): Promise<void> {
  const existing = await getPriceListRow(db, priceListId);
  if (!existing) throw new AppError("لیست قیمت پیدا نشد.");
  if (existing.isDefault) throw new AppError("لیست قیمت اصلی قابل حذف نیست.");
  // Its item prices are removed by cascade; history rows keep the list name.
  await db.delete(priceLists).where(eq(priceLists.id, priceListId));
}

/** The price of an item in a list: list price when set, otherwise the base price. */
export async function getEffectivePrice(
  db: Db,
  itemId: string,
  priceListId?: string,
): Promise<{
  basePrice: number;
  overridePrice: number | null;
  effectivePrice: number;
  source: "base" | "list";
}> {
  const [item] = await db
    .select({ basePrice: catalogItems.basePrice })
    .from(catalogItems)
    .where(eq(catalogItems.id, itemId))
    .limit(1);
  if (!item) throw new AppError("کالا پیدا نشد.");

  let overridePrice: number | null = null;
  if (priceListId) {
    const list = await getPriceListRow(db, priceListId);
    if (!list) throw new AppError("لیست قیمت پیدا نشد.");
    if (!list.isDefault) {
      const [override] = await db
        .select({ price: priceListItems.price })
        .from(priceListItems)
        .where(and(eq(priceListItems.priceListId, priceListId), eq(priceListItems.itemId, itemId)))
        .limit(1);
      overridePrice = override?.price ?? null;
    }
  }

  return {
    basePrice: item.basePrice,
    overridePrice,
    effectivePrice: resolveEffectivePrice(item.basePrice, overridePrice),
    source: overridePrice === null ? "base" : "list",
  };
}

/** Sets the price of an item in a non-default price list and records the change. */
export async function setPriceListItem(
  db: Db,
  actor: Actor,
  priceListId: string,
  itemId: string,
  rawPrice: string | number,
): Promise<{ changed: boolean; oldPrice: number | null; newPrice: number }> {
  const list = await getPriceListRow(db, priceListId);
  if (!list) throw new AppError("لیست قیمت پیدا نشد.");
  if (list.isDefault) {
    throw new AppError("لیست قیمت اصلی همان قیمت پایه کالاهاست. برای تغییر قیمت، کالا را ویرایش کنید.");
  }

  const [item] = await db
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(eq(catalogItems.id, itemId))
    .limit(1);
  if (!item) throw new AppError("کالا پیدا نشد.");

  const price = validatePrice(rawPrice, "قیمت");

  const [existing] = await db
    .select({ price: priceListItems.price })
    .from(priceListItems)
    .where(and(eq(priceListItems.priceListId, priceListId), eq(priceListItems.itemId, itemId)))
    .limit(1);

  if (existing && existing.price === price) {
    return { changed: false, oldPrice: existing.price, newPrice: price };
  }

  if (existing) {
    await db
      .update(priceListItems)
      .set({ price, updatedBy: actor.id, updatedAt: new Date() })
      .where(and(eq(priceListItems.priceListId, priceListId), eq(priceListItems.itemId, itemId)));
  } else {
    await db
      .insert(priceListItems)
      .values({ priceListId, itemId, price, updatedBy: actor.id });
  }

  const oldPrice = existing?.price ?? null;
  await addPriceHistory(db, {
    itemId,
    priceListId,
    priceListName: list.name,
    oldPrice,
    newPrice: price,
    actor,
  });

  return { changed: true, oldPrice, newPrice: price };
}

/** Removes the price of an item from a non-default list (the base price applies again). */
export async function removePriceListItem(
  db: Db,
  actor: Actor,
  priceListId: string,
  itemId: string,
): Promise<void> {
  const list = await getPriceListRow(db, priceListId);
  if (!list) throw new AppError("لیست قیمت پیدا نشد.");
  if (list.isDefault) throw new AppError("لیست قیمت اصلی قابل تغییر نیست.");

  const [existing] = await db
    .select({ price: priceListItems.price })
    .from(priceListItems)
    .where(and(eq(priceListItems.priceListId, priceListId), eq(priceListItems.itemId, itemId)))
    .limit(1);
  if (!existing) throw new AppError("برای این کالا قیمت اختصاصی در این لیست ثبت نشده است.");

  await db
    .delete(priceListItems)
    .where(and(eq(priceListItems.priceListId, priceListId), eq(priceListItems.itemId, itemId)));

  await addPriceHistory(db, {
    itemId,
    priceListId,
    priceListName: list.name,
    oldPrice: existing.price,
    newPrice: null,
    actor,
  });
}

export type PriceListEntriesParams = { q?: string; page?: number; pageSize?: number };

/** Active items with the price of a list (for the price list page and CSV export). */
export async function listPriceListEntries(
  db: Db,
  priceListId: string,
  params: PriceListEntriesParams = {},
): Promise<PriceListPage | null> {
  const list = await getPriceListRow(db, priceListId);
  if (!list) return null;

  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [eq(catalogItems.isActive, true)];

  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needle = `%${escapeLike(toLatinDigits(q))}%`;
    conditions.push(or(ilike(catalogItems.name, needle), ilike(catalogItems.code, needle))!);
  }
  const where = and(...conditions);

  const [countRow] = await db.select({ n: count() }).from(catalogItems).where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      itemId: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      categoryName: catalogCategories.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      overridePrice: priceListItems.price,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .leftJoin(
      priceListItems,
      and(eq(priceListItems.itemId, catalogItems.id), eq(priceListItems.priceListId, priceListId)),
    )
    .where(where)
    .orderBy(
      asc(catalogCategories.sortOrder),
      asc(catalogCategories.name),
      asc(catalogItems.name),
      asc(catalogItems.code),
    )
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map((row) => {
      const overridePrice = list.isDefault ? null : (row.overridePrice ?? null);
      return {
        itemId: row.itemId,
        code: row.code,
        name: row.name,
        categoryName: row.categoryName,
        unit: row.unit as UnitKey,
        basePrice: row.basePrice,
        overridePrice,
        effectivePrice: resolveEffectivePrice(row.basePrice, overridePrice),
      };
    }),
    total,
    page,
    pageSize,
    totalPages,
  };
}

// ---------- stats ----------

export async function getCatalogStats(db: Db): Promise<CatalogStats> {
  const [[totalRow], [activeRow], [categoryRow], [listRow]] = await Promise.all([
    db.select({ n: count() }).from(catalogItems),
    db.select({ n: count() }).from(catalogItems).where(eq(catalogItems.isActive, true)),
    db.select({ n: count() }).from(catalogCategories),
    db.select({ n: count() }).from(priceLists),
  ]);
  return {
    totalItems: Number(totalRow?.n ?? 0),
    activeItems: Number(activeRow?.n ?? 0),
    categories: Number(categoryRow?.n ?? 0),
    priceLists: Number(listRow?.n ?? 0),
  };
}

// ---------- CSV export ----------

export async function exportItemsCsv(db: Db): Promise<string> {
  const rows = await db
    .select({
      code: catalogItems.code,
      name: catalogItems.name,
      categoryName: catalogCategories.name,
      categoryKind: catalogCategories.kind,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      paperType: catalogItems.paperType,
      grammage: catalogItems.grammage,
      paperSize: catalogItems.paperSize,
      workType: catalogItems.workType,
      trackInventory: catalogItems.trackInventory,
      minStock: catalogItems.minStock,
      isActive: catalogItems.isActive,
      description: catalogItems.description,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .orderBy(
      asc(catalogCategories.sortOrder),
      asc(catalogCategories.name),
      asc(catalogItems.name),
      asc(catalogItems.code),
    );

  return toCsv([
    [
      "کد",
      "نام",
      "دسته‌بندی",
      "نوع دسته",
      "واحد",
      "قیمت پایه",
      "نوع کاغذ",
      "گراماژ",
      "ابعاد",
      "نوع کار",
      "انبارداری",
      "حداقل موجودی",
      "وضعیت",
      "توضیحات",
    ],
    ...rows.map((row) => [
      row.code,
      row.name,
      row.categoryName,
      categoryKindLabel(row.categoryKind),
      unitLabel(row.unit),
      row.basePrice,
      row.paperType ?? "",
      row.grammage ?? "",
      row.paperSize ?? "",
      row.workType ?? "",
      row.trackInventory ? "دارد" : "ندارد",
      row.trackInventory && row.minStock !== null ? row.minStock : "",
      row.isActive ? "فعال" : "غیرفعال",
      row.description ?? "",
    ]),
  ]);
}

export async function exportPricesCsv(db: Db, priceListId?: string): Promise<string> {
  const list = priceListId ? await getPriceListRow(db, priceListId) : await getDefaultPriceListRow(db);
  if (!list) throw new AppError("لیست قیمت پیدا نشد.");

  const currency = currencyLabel(await getCurrency(db));

  const rows = await db
    .select({
      code: catalogItems.code,
      name: catalogItems.name,
      categoryName: catalogCategories.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      overridePrice: priceListItems.price,
      isActive: catalogItems.isActive,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .leftJoin(
      priceListItems,
      and(eq(priceListItems.itemId, catalogItems.id), eq(priceListItems.priceListId, list.id)),
    )
    .orderBy(
      asc(catalogCategories.sortOrder),
      asc(catalogCategories.name),
      asc(catalogItems.name),
      asc(catalogItems.code),
    );

  return toCsv([
    [
      "کد",
      "نام",
      "دسته‌بندی",
      "واحد",
      "لیست قیمت",
      "قیمت پایه",
      "قیمت این لیست",
      "قیمت نهایی",
      "واحد پول",
      "وضعیت",
    ],
    ...rows.map((row) => {
      const overridePrice = list.isDefault ? null : (row.overridePrice ?? null);
      return [
        row.code,
        row.name,
        row.categoryName,
        unitLabel(row.unit),
        list.name,
        row.basePrice,
        overridePrice ?? "",
        resolveEffectivePrice(row.basePrice, overridePrice),
        currency,
        row.isActive ? "فعال" : "غیرفعال",
      ];
    }),
  ]);
}
