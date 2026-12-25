import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import {
  isIsoDate,
  jalaliMonthStart,
  jalaliYear,
  todayIsoDate,
} from "../../lib/format";
import { AppError } from "../auth/errors";
import { users } from "../auth/schema";
import {
  listPriceLists,
  resolveEffectivePrice,
  type PriceListSummary,
} from "../catalog/service";
import { catalogCategories, catalogItems, priceListItems, priceLists } from "../catalog/schema";
import type { CategoryKind, UnitKey } from "../catalog/validation";
import { customers } from "../customers/schema";
import { toLatinDigits } from "../customers/validation";
import { getCurrency, getVatConfig, type Currency, type VatConfig } from "../settings/service";
import {
  computeTotals,
  type DiscountType,
  type Totals,
} from "./pricing";
import { quoteCounters, quoteItems, quotes, quoteStatusHistory } from "./schema";
import {
  canTransition,
  isQuoteStatus,
  quoteStatusLabel,
  validateQuoteInput,
  type QuoteData,
  type QuoteFormRaw,
  type QuoteLineData,
  type QuoteStatus,
} from "./validation";

export type Actor = { id: string; fullName: string };

export type QuoteCustomerOption = {
  id: string;
  name: string;
  city: string | null;
  mobile: string | null;
  phone: string | null;
  isActive: boolean;
};

export type QuoteItemOption = {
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
  isActive: boolean;
  /** Effective price of this item in every price list, keyed by price list id. */
  prices: Record<string, number>;
};

export type QuoteListParams = {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type QuoteListItem = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  issueDate: string;
  validUntil: string | null;
  priceListName: string;
  status: QuoteStatus;
  currency: string;
  total: number;
  createdAt: Date;
};

export type QuoteListResult = {
  items: QuoteListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type QuoteLine = {
  id: string;
  position: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  description: string;
  unit: string;
  quantity: number;
  listUnitPrice: number;
  unitPrice: number;
  priceReason: string | null;
  discountPercent: number;
  wastePercent: number;
  amount: number;
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: string | null;
  colorCount: number | null;
  postPress: string | null;
};

export type QuoteStatusEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  changedByName: string | null;
  changedAt: Date;
};

export type QuoteDetail = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  customerType: string;
  customerPhone: string | null;
  customerMobile: string | null;
  customerAddress: string | null;
  customerCity: string | null;
  customerEconomicCode: string | null;
  priceListId: string;
  priceListName: string;
  issueDate: string;
  validUntil: string | null;
  notes: string | null;
  status: QuoteStatus;
  currency: string;
  subtotal: number;
  discountType: DiscountType;
  /** Currency amount, or percent * 100 when discountType is "percent". */
  discountValue: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines: QuoteLine[];
  history: QuoteStatusEntry[];
};

export type QuoteStats = {
  openCount: number;
  openAmount: number;
  monthCount: number;
  monthTotal: number;
  currency: Currency;
};

/** Statuses that still count as open (not closed yet). */
const OPEN_STATUSES = ["draft", "sent", "approved"];

type QuoteRow = typeof quotes.$inferSelect;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// ---------- options for the form ----------

export async function listCustomerOptions(db: Db): Promise<QuoteCustomerOption[]> {
  return db
    .select({
      id: customers.id,
      name: customers.name,
      city: customers.city,
      mobile: customers.mobile,
      phone: customers.phone,
      isActive: customers.isActive,
    })
    .from(customers)
    .orderBy(asc(customers.name));
}

/**
 * Items with their effective price in every price list. Active items only,
 * unless includeInactive is set (the edit form needs items that later became inactive).
 */
export async function listQuoteItemOptions(
  db: Db,
  options: { includeInactive?: boolean } = {},
): Promise<QuoteItemOption[]> {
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
      isActive: catalogItems.isActive,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .where(options.includeInactive ? undefined : eq(catalogItems.isActive, true))
    .orderBy(
      asc(catalogCategories.sortOrder),
      asc(catalogCategories.name),
      asc(catalogItems.name),
      asc(catalogItems.code),
    );

  const [lists, overrides] = await Promise.all([
    listPriceLists(db),
    db
      .select({
        priceListId: priceListItems.priceListId,
        itemId: priceListItems.itemId,
        price: priceListItems.price,
      })
      .from(priceListItems),
  ]);
  const overrideMap = new Map(
    overrides.map((row) => [`${row.priceListId}:${row.itemId}`, row.price]),
  );

  return rows.map((row) => {
    const prices: Record<string, number> = {};
    for (const list of lists) {
      const override = list.isDefault ? null : (overrideMap.get(`${list.id}:${row.id}`) ?? null);
      prices[list.id] = resolveEffectivePrice(row.basePrice, override);
    }
    return {
      ...row,
      categoryKind: row.categoryKind as CategoryKind,
      unit: row.unit as UnitKey,
      prices,
    };
  });
}

export async function listQuotePriceLists(db: Db): Promise<PriceListSummary[]> {
  return listPriceLists(db);
}

// ---------- helpers ----------

async function getQuoteRow(db: Db, quoteId: string): Promise<QuoteRow | null> {
  const [row] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);
  return row ?? null;
}

async function assertCustomerExists(db: Db, customerId: string): Promise<void> {
  const [row] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!row) throw new AppError("مشتری انتخاب‌شده پیدا نشد.");
}

async function allocateQuoteNumber(db: Db, issueDate: string): Promise<string> {
  const year = jalaliYear(issueDate);
  const [row] = await db
    .insert(quoteCounters)
    .values({ year, lastNumber: 1 })
    .onConflictDoUpdate({
      target: quoteCounters.year,
      set: { lastNumber: sql`${quoteCounters.lastNumber} + 1` },
    })
    .returning();
  return `QT-${year}-${String(row.lastNumber).padStart(4, "0")}`;
}

type PricedLine = {
  position: number;
  itemId: string;
  description: string;
  unit: string;
  quantity: number;
  listUnitPrice: number;
  unitPrice: number;
  priceReason: string | null;
  discountPercent: number;
  wastePercent: number;
  amount: number;
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: string | null;
  colorCount: number | null;
  postPress: string | null;
};

type PricedQuote = {
  lines: PricedLine[];
  totals: Totals;
};

/**
 * Resolves the catalog item, the list price and the line amount of every line,
 * then computes the quote totals. All money math happens here on the server.
 */
async function priceQuoteLines(
  db: Db,
  data: QuoteData,
  options: { allowInactive: boolean; vat: VatConfig },
): Promise<PricedQuote> {
  const [list] = await db
    .select()
    .from(priceLists)
    .where(eq(priceLists.id, data.priceListId))
    .limit(1);
  if (!list) throw new AppError("لیست قیمت انتخاب‌شده پیدا نشد.");

  const itemIds = [...new Set(data.lines.map((line) => line.itemId))];
  const items = await db
    .select({
      id: catalogItems.id,
      name: catalogItems.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      isActive: catalogItems.isActive,
    })
    .from(catalogItems)
    .where(inArray(catalogItems.id, itemIds));
  const itemMap = new Map(items.map((item) => [item.id, item]));

  const overrideMap = new Map<string, number>();
  if (!list.isDefault) {
    const overrides = await db
      .select({ itemId: priceListItems.itemId, price: priceListItems.price })
      .from(priceListItems)
      .where(
        and(
          eq(priceListItems.priceListId, data.priceListId),
          inArray(priceListItems.itemId, itemIds),
        ),
      );
    for (const row of overrides) overrideMap.set(row.itemId, row.price);
  }

  const prepared = data.lines.map((line: QuoteLineData, index) => {
    const prefix = `سطر ${index + 1}: `;
    const item = itemMap.get(line.itemId);
    if (!item) throw new AppError(`${prefix}کالای انتخاب‌شده پیدا نشد.`);
    if (!options.allowInactive && !item.isActive) {
      throw new AppError(`${prefix}«${item.name}» غیرفعال است و در پیش‌فاکتور جدید استفاده نمی‌شود.`);
    }

    const listUnitPrice = resolveEffectivePrice(item.basePrice, overrideMap.get(item.id) ?? null);
    const manual = line.unitPrice !== listUnitPrice;
    if (manual && line.priceReason === "") {
      throw new AppError(
        `${prefix}قیمت واحد با قیمت لیست (${listUnitPrice}) فرق دارد. دلیل تغییر قیمت را بنویسید.`,
      );
    }

    return {
      position: index,
      itemId: item.id,
      description: line.description || item.name,
      unit: item.unit,
      quantity: line.quantity,
      listUnitPrice,
      unitPrice: line.unitPrice,
      priceReason: manual ? line.priceReason : null,
      discountPercent: line.discountPercent,
      wastePercent: line.wastePercent,
      printSize: line.printSize,
      paperType: line.paperType,
      grammage: line.grammage,
      colorMode: line.colorMode,
      colorCount: line.colorCount,
      postPress: line.postPress,
    };
  });

  const totals = computeTotals({
    lines: prepared.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      wastePercent: line.wastePercent,
    })),
    discountType: data.discountType,
    discountValue: data.discountType === "percent" ? data.discountValue / 100 : data.discountValue,
    vat: options.vat,
  });

  if (data.discountType === "amount" && data.discountValue > totals.subtotal) {
    throw new AppError("تخفیف کل بیشتر از جمع سطرهاست.");
  }

  return {
    lines: prepared.map((line, index) => ({ ...line, amount: totals.lineAmounts[index] })),
    totals,
  };
}

// ---------- write ----------

export async function createQuote(
  db: Db,
  actor: Actor,
  raw: QuoteFormRaw,
): Promise<{ id: string; number: string }> {
  const data = validateQuoteInput(raw);
  await assertCustomerExists(db, data.customerId);

  const [vat, currency] = await Promise.all([getVatConfig(db), getCurrency(db)]);
  const priced = await priceQuoteLines(db, data, { allowInactive: false, vat });
  const { totals } = priced;

  return db.transaction(async (tx) => {
    const number = await allocateQuoteNumber(tx as unknown as Db, data.issueDate);
    const [created] = await tx
      .insert(quotes)
      .values({
        number,
        customerId: data.customerId,
        priceListId: data.priceListId,
        issueDate: data.issueDate,
        validUntil: data.validUntil,
        notes: data.notes,
        status: "draft",
        currency,
        subtotal: totals.subtotal,
        discountType: data.discountType,
        discountValue: data.discountValue,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();

    await tx
      .insert(quoteItems)
      .values(priced.lines.map((line) => ({ quoteId: created.id, ...line })));

    await tx.insert(quoteStatusHistory).values({
      quoteId: created.id,
      fromStatus: null,
      toStatus: "draft",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    return { id: created.id, number: created.number };
  });
}

export async function updateQuote(
  db: Db,
  actor: Actor,
  quoteId: string,
  raw: QuoteFormRaw,
): Promise<{ id: string; number: string }> {
  const existing = await getQuoteRow(db, quoteId);
  if (!existing) throw new AppError("پیش‌فاکتور پیدا نشد.");
  if (existing.status !== "draft") {
    throw new AppError("فقط پیش‌فاکتور پیش‌نویس قابل ویرایش است. اول آن را به پیش‌نویس برگردانید.");
  }

  const data = validateQuoteInput(raw);
  await assertCustomerExists(db, data.customerId);

  const vat = await getVatConfig(db);
  const priced = await priceQuoteLines(db, data, { allowInactive: true, vat });
  const { totals } = priced;

  await db.transaction(async (tx) => {
    await tx
      .update(quotes)
      .set({
        customerId: data.customerId,
        priceListId: data.priceListId,
        issueDate: data.issueDate,
        validUntil: data.validUntil,
        notes: data.notes,
        subtotal: totals.subtotal,
        discountType: data.discountType,
        discountValue: data.discountValue,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(quotes.id, quoteId));

    await tx.delete(quoteItems).where(eq(quoteItems.quoteId, quoteId));
    await tx
      .insert(quoteItems)
      .values(priced.lines.map((line) => ({ quoteId, ...line })));
  });

  return { id: quoteId, number: existing.number };
}

export async function changeQuoteStatus(
  db: Db,
  actor: Actor,
  quoteId: string,
  rawStatus: string,
): Promise<QuoteStatus> {
  const status = (rawStatus ?? "").trim();
  if (!isQuoteStatus(status)) throw new AppError("وضعیت انتخاب‌شده معتبر نیست.");

  const existing = await getQuoteRow(db, quoteId);
  if (!existing) throw new AppError("پیش‌فاکتور پیدا نشد.");

  const from = existing.status as QuoteStatus;
  if (from === status) throw new AppError("وضعیت عوض نشده است.");
  if (status === "converted") {
    throw new AppError("وضعیت «تبدیل‌شده به سفارش» فقط با تبدیل پیش‌فاکتور به سفارش ثبت می‌شود.");
  }
  if (!canTransition(from, status)) {
    throw new AppError(
      `تغییر وضعیت از «${quoteStatusLabel(from)}» به «${quoteStatusLabel(status)}» مجاز نیست.`,
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(quotes)
      .set({ status, updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(quotes.id, quoteId));
    await tx.insert(quoteStatusHistory).values({
      quoteId,
      fromStatus: from,
      toStatus: status,
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
  });

  return status;
}

/** Makes a new draft copy of a quote with a new number and today's issue date. */
export async function duplicateQuote(
  db: Db,
  actor: Actor,
  quoteId: string,
): Promise<{ id: string; number: string }> {
  const source = await getQuote(db, quoteId);
  if (!source) throw new AppError("پیش‌فاکتور پیدا نشد.");

  const issueDate = todayIsoDate();
  const [vat, currency] = await Promise.all([getVatConfig(db), getCurrency(db)]);
  const totals = computeTotals({
    lines: source.lines.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      wastePercent: line.wastePercent,
    })),
    discountType: source.discountType,
    discountValue: source.discountType === "percent" ? source.discountValue / 100 : source.discountValue,
    vat,
  });

  return db.transaction(async (tx) => {
    const number = await allocateQuoteNumber(tx as unknown as Db, issueDate);
    const [created] = await tx
      .insert(quotes)
      .values({
        number,
        customerId: source.customerId,
        priceListId: source.priceListId,
        issueDate,
        validUntil: null,
        notes: source.notes,
        status: "draft",
        currency,
        subtotal: totals.subtotal,
        discountType: source.discountType,
        discountValue: source.discountValue,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();

    await tx.insert(quoteItems).values(
      source.lines.map((line, index) => ({
        quoteId: created.id,
        position: index,
        itemId: line.itemId,
        description: line.description,
        unit: line.unit,
        quantity: line.quantity,
        listUnitPrice: line.listUnitPrice,
        unitPrice: line.unitPrice,
        priceReason: line.priceReason,
        discountPercent: line.discountPercent,
        wastePercent: line.wastePercent,
        amount: totals.lineAmounts[index],
        printSize: line.printSize,
        paperType: line.paperType,
        grammage: line.grammage,
        colorMode: line.colorMode,
        colorCount: line.colorCount,
        postPress: line.postPress,
      })),
    );

    await tx.insert(quoteStatusHistory).values({
      quoteId: created.id,
      fromStatus: null,
      toStatus: "draft",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    return { id: created.id, number: created.number };
  });
}

// ---------- read ----------

export async function getQuote(db: Db, quoteId: string): Promise<QuoteDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");

  const [row] = await db
    .select({
      quote: quotes,
      customerName: customers.name,
      customerType: customers.type,
      customerPhone: customers.phone,
      customerMobile: customers.mobile,
      customerAddress: customers.address,
      customerCity: customers.city,
      customerEconomicCode: customers.economicCode,
      priceListName: priceLists.name,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
    })
    .from(quotes)
    .innerJoin(customers, eq(quotes.customerId, customers.id))
    .innerJoin(priceLists, eq(quotes.priceListId, priceLists.id))
    .leftJoin(creator, eq(quotes.createdBy, creator.id))
    .leftJoin(updater, eq(quotes.updatedBy, updater.id))
    .where(eq(quotes.id, quoteId))
    .limit(1);
  if (!row) return null;

  const [lineRows, historyRows] = await Promise.all([
    db
      .select({
        line: quoteItems,
        itemCode: catalogItems.code,
        itemName: catalogItems.name,
      })
      .from(quoteItems)
      .innerJoin(catalogItems, eq(quoteItems.itemId, catalogItems.id))
      .where(eq(quoteItems.quoteId, quoteId))
      .orderBy(asc(quoteItems.position), asc(quoteItems.id)),
    db
      .select()
      .from(quoteStatusHistory)
      .where(eq(quoteStatusHistory.quoteId, quoteId))
      .orderBy(desc(quoteStatusHistory.changedAt), desc(quoteStatusHistory.id)),
  ]);

  const q = row.quote;
  return {
    id: q.id,
    number: q.number,
    customerId: q.customerId,
    customerName: row.customerName,
    customerType: row.customerType,
    customerPhone: row.customerPhone,
    customerMobile: row.customerMobile,
    customerAddress: row.customerAddress,
    customerCity: row.customerCity,
    customerEconomicCode: row.customerEconomicCode,
    priceListId: q.priceListId,
    priceListName: row.priceListName,
    issueDate: q.issueDate,
    validUntil: q.validUntil,
    notes: q.notes,
    status: q.status as QuoteStatus,
    currency: q.currency,
    subtotal: q.subtotal,
    discountType: q.discountType as DiscountType,
    discountValue: q.discountValue,
    discountAmount: q.discountAmount,
    taxRate: q.taxRate,
    taxAmount: q.taxAmount,
    total: q.total,
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
    lines: lineRows.map(({ line, itemCode, itemName }) => ({
      id: line.id,
      position: line.position,
      itemId: line.itemId,
      itemCode,
      itemName,
      description: line.description,
      unit: line.unit,
      quantity: line.quantity,
      listUnitPrice: line.listUnitPrice,
      unitPrice: line.unitPrice,
      priceReason: line.priceReason,
      discountPercent: line.discountPercent,
      wastePercent: line.wastePercent,
      amount: line.amount,
      printSize: line.printSize,
      paperType: line.paperType,
      grammage: line.grammage,
      colorMode: line.colorMode,
      colorCount: line.colorCount,
      postPress: line.postPress,
    })),
    history: historyRows.map((entry) => ({
      id: entry.id,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      changedByName: entry.changedByName,
      changedAt: entry.changedAt,
    })),
  };
}

export async function listQuotes(
  db: Db,
  params: QuoteListParams = {},
): Promise<QuoteListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];

  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needle = `%${escapeLike(toLatinDigits(q))}%`;
    conditions.push(
      or(
        ilike(quotes.number, needle),
        ilike(customers.name, needle),
        ilike(customers.mobile, needle),
        ilike(customers.phone, needle),
      )!,
    );
  }
  const status = (params.status ?? "").trim();
  if (isQuoteStatus(status)) conditions.push(eq(quotes.status, status));

  const from = (params.from ?? "").trim();
  if (isIsoDate(from)) conditions.push(gte(quotes.issueDate, from));
  const to = (params.to ?? "").trim();
  if (isIsoDate(to)) conditions.push(lte(quotes.issueDate, to));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ n: count() })
    .from(quotes)
    .innerJoin(customers, eq(quotes.customerId, customers.id))
    .where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: quotes.id,
      number: quotes.number,
      customerId: quotes.customerId,
      customerName: customers.name,
      issueDate: quotes.issueDate,
      validUntil: quotes.validUntil,
      priceListName: priceLists.name,
      status: quotes.status,
      currency: quotes.currency,
      total: quotes.total,
      createdAt: quotes.createdAt,
    })
    .from(quotes)
    .innerJoin(customers, eq(quotes.customerId, customers.id))
    .innerJoin(priceLists, eq(quotes.priceListId, priceLists.id))
    .where(where)
    .orderBy(desc(quotes.issueDate), desc(quotes.createdAt), desc(quotes.number))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map((row) => ({ ...row, status: row.status as QuoteStatus })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getQuoteStats(db: Db): Promise<QuoteStats> {
  const today = todayIsoDate();
  const monthStart = jalaliMonthStart(today);

  const [[openRow], [monthRow], currency] = await Promise.all([
    db
      .select({ n: count(), amount: sql<string>`coalesce(sum(${quotes.total}), 0)` })
      .from(quotes)
      .where(inArray(quotes.status, OPEN_STATUSES)),
    db
      .select({ n: count(), amount: sql<string>`coalesce(sum(${quotes.total}), 0)` })
      .from(quotes)
      .where(and(gte(quotes.issueDate, monthStart), lte(quotes.issueDate, today))),
    getCurrency(db),
  ]);

  return {
    openCount: Number(openRow?.n ?? 0),
    openAmount: Number(openRow?.amount ?? 0),
    monthCount: Number(monthRow?.n ?? 0),
    monthTotal: Number(monthRow?.amount ?? 0),
    currency,
  };
}
