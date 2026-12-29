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
  lte,
  ne,
  notInArray,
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
import { hasPermission } from "../auth/permissions";
import { users } from "../auth/schema";
import { catalogCategories, catalogItems } from "../catalog/schema";
import { unitLabel, type UnitKey } from "../catalog/validation";
import { toLatinDigits } from "../customers/validation";
import * as inventorySvc from "../inventory/service";
import type { TransactionRow } from "../inventory/service";
import { inventoryTransactions, warehouses } from "../inventory/schema";
import { jobs, orders } from "../orders/schema";
import { estimatePaperSheets } from "../production/schedule";
import { jobStages } from "../production/schema";
import { getCurrency, getVatConfig, type Currency } from "../settings/service";
import { computePurchaseTotals, type Totals } from "./pricing";
import {
  purchaseCounters,
  purchaseInvoiceItems,
  purchaseInvoices,
  purchaseStatusHistory,
  supplierItems,
  suppliers,
  type PurchaseInvoiceItemRow,
  type PurchaseInvoiceRow,
} from "./schema";
import {
  canPurchaseTransition,
  isPurchaseStatus,
  purchaseStatusLabel,
  validateInvoiceInput,
  validateStatusNote,
  validateSupplierInput,
  type InvoiceData,
  type InvoiceFormRaw,
  type PurchaseStatus,
  type SupplierInputRaw,
} from "./validation";

export type PurchasingActor = { id: string; fullName: string; permissions: readonly string[] };

// ---------- types ----------

export type SupplierListItem = {
  id: string;
  code: string;
  name: string;
  type: "individual" | "company";
  contactPerson: string | null;
  phone: string | null;
  mobile: string | null;
  city: string | null;
  isActive: boolean;
  itemCount: number;
  createdAt: Date;
};

export type SupplierListParams = {
  q?: string;
  type?: string;
  status?: string;
  page?: number;
  pageSize?: number;
};

export type SupplierListResult = {
  items: SupplierListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type SupplierDetail = SupplierListItem & {
  economicCode: string | null;
  email: string | null;
  address: string | null;
  paymentTerms: string | null;
  notes: string | null;
  createdByName: string | null;
  updatedByName: string | null;
  updatedAt: Date;
  items: Array<{ itemId: string; code: string; name: string; unit: UnitKey }>;
};

export type SupplierOption = {
  id: string;
  code: string;
  name: string;
  paymentTerms: string | null;
  isActive: boolean;
};

export type PurchaseItemOption = {
  id: string;
  code: string;
  name: string;
  unit: UnitKey;
  basePrice: number;
  isActive: boolean;
  trackInventory: boolean;
};

export type PurchaseInvoiceListItem = {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNumber: string | null;
  invoiceDate: string;
  receivedDate: string | null;
  status: PurchaseStatus;
  total: number;
  currency: string;
  createdAt: Date;
};

export type PurchaseInvoiceListParams = {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type PurchaseInvoiceListResult = {
  items: PurchaseInvoiceListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type PurchaseLine = {
  id: string;
  position: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  trackInventory: boolean;
  description: string;
  unit: string;
  warehouseId: string;
  warehouseName: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  amount: number;
};

export type PurchaseHistoryEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  changedByName: string | null;
  changedAt: Date;
};

export type PurchaseInvoiceDetail = {
  id: string;
  number: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierType: string;
  supplierPhone: string | null;
  supplierMobile: string | null;
  supplierCity: string | null;
  supplierAddress: string | null;
  supplierInvoiceNumber: string | null;
  invoiceDate: string;
  receivedDate: string | null;
  warehouseId: string;
  warehouseName: string;
  notes: string | null;
  status: PurchaseStatus;
  currency: string;
  subtotal: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines: PurchaseLine[];
  history: PurchaseHistoryEntry[];
  transactions: TransactionRow[];
};

export type PurchaseStats = {
  awaitingGoods: number;
  monthCount: number;
  monthTotal: number;
  currency: Currency;
};

export type SupplierPurchaseRow = {
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  invoiceCount: number;
  totalAmount: number;
};

export type SupplierPurchaseReport = {
  from: string;
  to: string;
  rows: SupplierPurchaseRow[];
  totalInvoices: number;
  totalAmount: number;
};

export type ItemToBuyRow = {
  itemId: string;
  code: string;
  name: string;
  unit: UnitKey;
  stock: number;
  minStock: number;
  shortfall: number;
  onOrder: number;
  basePrice: number;
};

// ---------- helpers ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function has(
  actor: PurchasingActor,
  permission: "purchasing.view" | "purchasing.manage" | "purchasing.receive",
): boolean {
  return hasPermission(actor.permissions, permission);
}

function assertManage(actor: PurchasingActor): void {
  if (!has(actor, "purchasing.manage")) throw new AppError("شما به این کار دسترسی ندارید.");
}

type InvoiceRow = PurchaseInvoiceRow;
type LineRow = PurchaseInvoiceItemRow;

async function getInvoiceRow(db: Db, invoiceId: string): Promise<InvoiceRow | null> {
  const [row] = await db
    .select()
    .from(purchaseInvoices)
    .where(eq(purchaseInvoices.id, invoiceId))
    .limit(1);
  return row ?? null;
}

async function getLineRows(db: Db, invoiceId: string): Promise<LineRow[]> {
  return db
    .select()
    .from(purchaseInvoiceItems)
    .where(eq(purchaseInvoiceItems.invoiceId, invoiceId))
    .orderBy(asc(purchaseInvoiceItems.position));
}

/** Active receipt rows of an invoice: Map<lineId, transactionId>. */
async function activeReceipts(db: Db, invoiceId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({
      id: inventoryTransactions.id,
      lineId: inventoryTransactions.purchaseInvoiceItemId,
      reversalOfId: inventoryTransactions.reversalOfId,
    })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.purchaseInvoiceId, invoiceId));
  const reversedIds = new Set(rows.map((row) => row.reversalOfId).filter((id): id is string => Boolean(id)));
  const map = new Map<string, string>();
  for (const row of rows) {
    if (!row.lineId || row.reversalOfId || reversedIds.has(row.id)) continue;
    map.set(row.lineId, row.id);
  }
  return map;
}

// ---------- suppliers ----------

async function nextSupplierCode(db: Db): Promise<string> {
  const rows = await db
    .select({ code: suppliers.code })
    .from(suppliers)
    .where(ilike(suppliers.code, "SUP-%"));
  let max = 0;
  for (const row of rows) {
    const match = /^SUP-(\d+)$/i.exec(row.code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  const existing = new Set(rows.map((row) => row.code.toUpperCase()));
  let next = max + 1;
  let code = `SUP-${String(next).padStart(4, "0")}`;
  while (existing.has(code)) {
    next += 1;
    code = `SUP-${String(next).padStart(4, "0")}`;
  }
  return code;
}

async function assertItemsExist(db: Db, itemIds: string[]): Promise<void> {
  if (itemIds.length === 0) return;
  const rows = await db
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(inArray(catalogItems.id, itemIds));
  if (rows.length !== itemIds.length) throw new AppError("کالای انتخاب‌شده پیدا نشد.");
}

export async function listSuppliers(
  db: Db,
  params: SupplierListParams = {},
): Promise<SupplierListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];
  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needles = [...new Set([q, toLatinDigits(q)])].map((text) => `%${escapeLike(text)}%`);
    const parts = needles.flatMap((needle) => [
      ilike(suppliers.name, needle),
      ilike(suppliers.code, needle),
      ilike(suppliers.contactPerson, needle),
      ilike(suppliers.phone, needle),
      ilike(suppliers.mobile, needle),
      ilike(suppliers.email, needle),
      ilike(suppliers.city, needle),
      ilike(suppliers.economicCode, needle),
    ]);
    conditions.push(or(...parts)!);
  }
  if (params.type === "individual" || params.type === "company") {
    conditions.push(eq(suppliers.type, params.type));
  }
  if (params.status === "active") conditions.push(eq(suppliers.isActive, true));
  if (params.status === "inactive") conditions.push(eq(suppliers.isActive, false));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db.select({ n: count() }).from(suppliers).where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: suppliers.id,
      code: suppliers.code,
      name: suppliers.name,
      type: suppliers.type,
      contactPerson: suppliers.contactPerson,
      phone: suppliers.phone,
      mobile: suppliers.mobile,
      city: suppliers.city,
      isActive: suppliers.isActive,
      createdAt: suppliers.createdAt,
    })
    .from(suppliers)
    .where(where)
    .orderBy(asc(suppliers.name), asc(suppliers.code))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const itemCounts = await db
    .select({ supplierId: supplierItems.supplierId, n: count() })
    .from(supplierItems)
    .groupBy(supplierItems.supplierId);

  return {
    items: rows.map((row) => ({
      ...row,
      type: row.type as "individual" | "company",
      itemCount: Number(itemCounts.find((c) => c.supplierId === row.id)?.n ?? 0),
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getSupplier(db: Db, supplierId: string): Promise<SupplierDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");
  const [row] = await db
    .select({
      supplier: suppliers,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
    })
    .from(suppliers)
    .leftJoin(creator, eq(suppliers.createdBy, creator.id))
    .leftJoin(updater, eq(suppliers.updatedBy, updater.id))
    .where(eq(suppliers.id, supplierId))
    .limit(1);
  if (!row) return null;

  const items = await db
    .select({
      itemId: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
    })
    .from(supplierItems)
    .innerJoin(catalogItems, eq(supplierItems.itemId, catalogItems.id))
    .where(eq(supplierItems.supplierId, supplierId))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));

  const supplier = row.supplier;
  return {
    id: supplier.id,
    code: supplier.code,
    name: supplier.name,
    type: supplier.type as "individual" | "company",
    economicCode: supplier.economicCode,
    contactPerson: supplier.contactPerson,
    phone: supplier.phone,
    mobile: supplier.mobile,
    email: supplier.email,
    city: supplier.city,
    address: supplier.address,
    paymentTerms: supplier.paymentTerms,
    notes: supplier.notes,
    isActive: supplier.isActive,
    itemCount: items.length,
    createdAt: supplier.createdAt,
    updatedAt: supplier.updatedAt,
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    items: items.map((item) => ({ ...item, unit: item.unit as UnitKey })),
  };
}

export async function listSupplierOptions(db: Db): Promise<SupplierOption[]> {
  const rows = await db
    .select({
      id: suppliers.id,
      code: suppliers.code,
      name: suppliers.name,
      paymentTerms: suppliers.paymentTerms,
      isActive: suppliers.isActive,
    })
    .from(suppliers)
    .orderBy(asc(suppliers.name), asc(suppliers.code));
  return rows;
}

export async function createSupplier(
  db: Db,
  actor: PurchasingActor,
  raw: SupplierInputRaw,
): Promise<{ id: string; code: string }> {
  assertManage(actor);
  const data = validateSupplierInput(raw);
  await assertItemsExist(db, data.itemIds);

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const code = await nextSupplierCode(t);
    const [created] = await tx
      .insert(suppliers)
      .values({
        code,
        name: data.name,
        type: data.type,
        economicCode: data.economicCode,
        contactPerson: data.contactPerson,
        phone: data.phone,
        mobile: data.mobile,
        email: data.email,
        city: data.city,
        address: data.address,
        paymentTerms: data.paymentTerms,
        notes: data.notes,
        isActive: data.isActive,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();
    if (data.itemIds.length > 0) {
      await tx
        .insert(supplierItems)
        .values(data.itemIds.map((itemId) => ({ supplierId: created.id, itemId })));
    }
    return { id: created.id, code: created.code };
  });
}

export async function updateSupplier(
  db: Db,
  actor: PurchasingActor,
  supplierId: string,
  raw: SupplierInputRaw,
): Promise<{ id: string; code: string }> {
  assertManage(actor);
  const [existing] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
  if (!existing) throw new AppError("تأمین‌کننده پیدا نشد.");

  const data = validateSupplierInput(raw);
  await assertItemsExist(db, data.itemIds);

  await db.transaction(async (tx) => {
    await tx
      .update(suppliers)
      .set({
        name: data.name,
        type: data.type,
        economicCode: data.economicCode,
        contactPerson: data.contactPerson,
        phone: data.phone,
        mobile: data.mobile,
        email: data.email,
        city: data.city,
        address: data.address,
        paymentTerms: data.paymentTerms,
        notes: data.notes,
        isActive: data.isActive,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(suppliers.id, supplierId));
    await tx.delete(supplierItems).where(eq(supplierItems.supplierId, supplierId));
    if (data.itemIds.length > 0) {
      await tx
        .insert(supplierItems)
        .values(data.itemIds.map((itemId) => ({ supplierId, itemId })));
    }
  });

  return { id: supplierId, code: existing.code };
}

// ---------- purchase invoice: options & pricing ----------

export async function listPurchaseItemOptions(
  db: Db,
  options: { includeInactive?: boolean } = {},
): Promise<PurchaseItemOption[]> {
  const rows = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      isActive: catalogItems.isActive,
      trackInventory: catalogItems.trackInventory,
    })
    .from(catalogItems)
    .where(options.includeInactive ? undefined : eq(catalogItems.isActive, true))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));
  return rows.map((row) => ({ ...row, unit: row.unit as UnitKey }));
}

async function allocatePurchaseNumber(db: Db, invoiceDate: string): Promise<string> {
  const year = jalaliYear(invoiceDate);
  const [row] = await db
    .insert(purchaseCounters)
    .values({ year, lastNumber: 1 })
    .onConflictDoUpdate({
      target: purchaseCounters.year,
      set: { lastNumber: sql`${purchaseCounters.lastNumber} + 1` },
    })
    .returning();
  return `PO-${year}-${String(row.lastNumber).padStart(4, "0")}`;
}

type PricedLine = {
  position: number;
  /** Id of the existing line when this line comes from an edited invoice. */
  existingId: string | null;
  itemId: string;
  description: string;
  unit: string;
  warehouseId: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  amount: number;
  trackInventory: boolean;
};

type PricedInvoice = {
  lines: PricedLine[];
  totals: Totals;
};

/**
 * Resolves the catalog item and the warehouse of every line, computes the line
 * amounts and the invoice totals. All money math happens here on the server.
 */
async function priceInvoiceLines(
  db: Db,
  data: InvoiceData,
  options: { allowInactive: boolean; inactiveWarehouseIds?: Set<string> },
): Promise<PricedInvoice> {
  const itemIds = [...new Set(data.lines.map((line) => line.itemId))];
  const items = await db
    .select({
      id: catalogItems.id,
      name: catalogItems.name,
      unit: catalogItems.unit,
      isActive: catalogItems.isActive,
      trackInventory: catalogItems.trackInventory,
    })
    .from(catalogItems)
    .where(inArray(catalogItems.id, itemIds));
  const itemMap = new Map(items.map((item) => [item.id, item]));

  const warehouseIds = [
    ...new Set([data.warehouseId, ...data.lines.map((line) => line.warehouseId ?? data.warehouseId)]),
  ];
  const warehouseRows = await db
    .select({ id: warehouses.id, name: warehouses.name, isActive: warehouses.isActive })
    .from(warehouses)
    .where(inArray(warehouses.id, warehouseIds));
  const warehouseMap = new Map(warehouseRows.map((row) => [row.id, row]));

  const invoiceWarehouse = warehouseMap.get(data.warehouseId);
  if (!invoiceWarehouse) throw new AppError("انبار پیش‌فرض فاکتور پیدا نشد.");
  const inactiveAllowed = options.inactiveWarehouseIds ?? new Set<string>();
  if (!invoiceWarehouse.isActive && !inactiveAllowed.has(invoiceWarehouse.id)) {
    throw new AppError("انبار پیش‌فرض فاکتور غیرفعال است.");
  }

  const prepared = data.lines.map((line, index) => {
    const prefix = `سطر ${index + 1}: `;
    const item = itemMap.get(line.itemId);
    if (!item) throw new AppError(`${prefix}کالای انتخاب‌شده پیدا نشد.`);
    if (!options.allowInactive && !item.isActive) {
      throw new AppError(`${prefix}«${item.name}» غیرفعال است و در فاکتور جدید استفاده نمی‌شود.`);
    }

    const warehouseId = line.warehouseId ?? data.warehouseId;
    const warehouse = warehouseMap.get(warehouseId);
    if (!warehouse) throw new AppError(`${prefix}انبار انتخاب‌شده پیدا نشد.`);
    if (!warehouse.isActive && !inactiveAllowed.has(warehouse.id)) {
      throw new AppError(`${prefix}«${warehouse.name}» غیرفعال است و برای سطر جدید استفاده نمی‌شود.`);
    }

    return {
      position: index,
      existingId: line.id,
      itemId: item.id,
      description: line.description || item.name,
      unit: item.unit,
      warehouseId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      trackInventory: item.trackInventory,
    };
  });

  const vat = await getVatConfig(db);
  const taxRate = data.taxRate ?? (vat.enabled ? vat.rate : 0);
  const totals = computePurchaseTotals({
    lines: prepared.map((line) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
    })),
    discountAmount: data.discountAmount,
    taxRate,
  });

  if (data.discountAmount > totals.subtotal) {
    throw new AppError("تخفیف کل بیشتر از جمع سطرهاست.");
  }

  return {
    lines: prepared.map((line, index) => ({ ...line, amount: totals.lineAmounts[index] })),
    totals,
  };
}

async function assertSupplierExists(db: Db, supplierId: string): Promise<void> {
  const [row] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(eq(suppliers.id, supplierId))
    .limit(1);
  if (!row) throw new AppError("تأمین‌کننده انتخاب‌شده پیدا نشد.");
}

// ---------- purchase invoice: write ----------

export async function createPurchaseInvoice(
  db: Db,
  actor: PurchasingActor,
  raw: InvoiceFormRaw,
): Promise<{ id: string; number: string }> {
  assertManage(actor);
  const data = validateInvoiceInput(raw);
  await assertSupplierExists(db, data.supplierId);

  const priced = await priceInvoiceLines(db, data, { allowInactive: false });
  const { totals } = priced;
  const currency = await getCurrency(db);

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const number = await allocatePurchaseNumber(t, data.invoiceDate);
    const [created] = await tx
      .insert(purchaseInvoices)
      .values({
        number,
        supplierId: data.supplierId,
        supplierInvoiceNumber: data.supplierInvoiceNumber,
        invoiceDate: data.invoiceDate,
        warehouseId: data.warehouseId,
        notes: data.notes,
        status: "draft",
        currency,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();

    await tx.insert(purchaseInvoiceItems).values(
      priced.lines.map((line) => ({
        invoiceId: created.id,
        position: line.position,
        itemId: line.itemId,
        description: line.description,
        unit: line.unit,
        warehouseId: line.warehouseId,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent,
        amount: line.amount,
      })),
    );

    await tx.insert(purchaseStatusHistory).values({
      invoiceId: created.id,
      fromStatus: null,
      toStatus: "draft",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    return { id: created.id, number: created.number };
  });
}

/**
 * Updates a purchase invoice. Draft and ordered invoices just get new lines.
 * A received invoice keeps its stock rows and corrects them like the warehouse
 * does: the old receipt of a changed or removed line is reversed, and a new
 * «in» row is recorded for every changed or new tracked line.
 */
export async function updatePurchaseInvoice(
  db: Db,
  actor: PurchasingActor,
  invoiceId: string,
  raw: InvoiceFormRaw,
): Promise<{ id: string; number: string }> {
  assertManage(actor);
  const existing = await getInvoiceRow(db, invoiceId);
  if (!existing) throw new AppError("فاکتور خرید پیدا نشد.");
  if (existing.status === "cancelled") {
    throw new AppError("فاکتور لغو‌شده قابل تغییر نیست.");
  }

  const data = validateInvoiceInput(raw);
  await assertSupplierExists(db, data.supplierId);

  const existingLines = await getLineRows(db, invoiceId);
  const existingMap = new Map(existingLines.map((line) => [line.id, line]));
  for (const line of data.lines) {
    if (line.id && !existingMap.has(line.id)) {
      throw new AppError("سطر انتخاب‌شده به این فاکتور تعلق ندارد.");
    }
  }

  const inactiveWarehouseIds = new Set<string>([
    existing.warehouseId,
    ...existingLines.map((line) => line.warehouseId),
  ]);
  const priced = await priceInvoiceLines(db, data, {
    allowInactive: true,
    inactiveWarehouseIds,
  });
  const { totals } = priced;

  const header = {
    supplierId: data.supplierId,
    supplierInvoiceNumber: data.supplierInvoiceNumber,
    invoiceDate: data.invoiceDate,
    warehouseId: data.warehouseId,
    notes: data.notes,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxRate: totals.taxRate,
    taxAmount: totals.taxAmount,
    total: totals.total,
    updatedBy: actor.id,
    updatedAt: new Date(),
  };

  if (existing.status === "received") {
    const receivedOn = existing.receivedDate ?? todayIsoDate();
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const receipts = await activeReceipts(t, invoiceId);
      const keptIds = new Set(
        data.lines.map((line) => line.id).filter((id): id is string => Boolean(id)),
      );

      // Removed lines: reverse their receipt and delete the line.
      for (const old of existingLines) {
        if (keptIds.has(old.id)) continue;
        const receiptId = receipts.get(old.id);
        if (receiptId) {
          await inventorySvc.reverseLinkedTransaction(
            t,
            actor,
            receiptId,
            `اصلاح فاکتور خرید ${existing.number}: حذف سطر «${old.description}»`,
          );
        }
        await t.delete(purchaseInvoiceItems).where(eq(purchaseInvoiceItems.id, old.id));
      }

      // Kept and new lines.
      for (const line of priced.lines) {
        const old = line.existingId ? existingMap.get(line.existingId) : null;
        if (old) {
          const changed =
            old.itemId !== line.itemId ||
            old.warehouseId !== line.warehouseId ||
            Number(old.quantity) !== line.quantity;
          await t
            .update(purchaseInvoiceItems)
            .set({
              position: line.position,
              itemId: line.itemId,
              description: line.description,
              unit: line.unit,
              warehouseId: line.warehouseId,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              discountPercent: line.discountPercent,
              amount: line.amount,
            })
            .where(eq(purchaseInvoiceItems.id, old.id));

          if (!changed) continue;

          const receiptId = receipts.get(old.id);
          if (receiptId) {
            await inventorySvc.reverseLinkedTransaction(
              t,
              actor,
              receiptId,
              `اصلاح فاکتور خرید ${existing.number}: تغییر سطر «${old.description}»`,
            );
          }
          if (line.trackInventory) {
            await inventorySvc.recordPurchaseReceipt(t, actor, {
              itemId: line.itemId,
              warehouseId: line.warehouseId,
              quantity: line.quantity,
              occurredOn: receivedOn,
              purchaseInvoiceId: invoiceId,
              purchaseInvoiceItemId: old.id,
              note: `دریافت فاکتور خرید ${existing.number} (اصلاح)`,
            });
          }
        } else {
          const [createdLine] = await t
            .insert(purchaseInvoiceItems)
            .values({
              invoiceId,
              position: line.position,
              itemId: line.itemId,
              description: line.description,
              unit: line.unit,
              warehouseId: line.warehouseId,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              discountPercent: line.discountPercent,
              amount: line.amount,
            })
            .returning();
          if (line.trackInventory) {
            await inventorySvc.recordPurchaseReceipt(t, actor, {
              itemId: line.itemId,
              warehouseId: line.warehouseId,
              quantity: line.quantity,
              occurredOn: receivedOn,
              purchaseInvoiceId: invoiceId,
              purchaseInvoiceItemId: createdLine.id,
              note: `دریافت فاکتور خرید ${existing.number} (سطر جدید)`,
            });
          }
        }
      }

      await t.update(purchaseInvoices).set(header).where(eq(purchaseInvoices.id, invoiceId));
    });
  } else {
    await db.transaction(async (tx) => {
      await tx.update(purchaseInvoices).set(header).where(eq(purchaseInvoices.id, invoiceId));
      await tx.delete(purchaseInvoiceItems).where(eq(purchaseInvoiceItems.invoiceId, invoiceId));
      await tx.insert(purchaseInvoiceItems).values(
        priced.lines.map((line) => ({
          invoiceId,
          position: line.position,
          itemId: line.itemId,
          description: line.description,
          unit: line.unit,
          warehouseId: line.warehouseId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent,
          amount: line.amount,
        })),
      );
    });
  }

  return { id: invoiceId, number: existing.number };
}

/**
 * Changes the status of a purchase invoice.
 * On «received», every tracked line gets an «in» transaction in the line warehouse,
 * linked to the invoice and the line.
 * On «cancelled» after receipt, those receipt rows are reversed (never deleted).
 * A user with only purchasing.receive may change the status to «received».
 */
export async function changePurchaseStatus(
  db: Db,
  actor: PurchasingActor,
  invoiceId: string,
  rawStatus: string,
  options: { note?: string; receivedDate?: string } = {},
): Promise<PurchaseStatus> {
  const status = (rawStatus ?? "").trim();
  if (!isPurchaseStatus(status)) throw new AppError("وضعیت انتخاب‌شده معتبر نیست.");

  if (status === "received") {
    if (!has(actor, "purchasing.manage") && !has(actor, "purchasing.receive")) {
      throw new AppError("شما به این کار دسترسی ندارید.");
    }
  } else {
    assertManage(actor);
  }

  const existing = await getInvoiceRow(db, invoiceId);
  if (!existing) throw new AppError("فاکتور خرید پیدا نشد.");

  const from = existing.status as PurchaseStatus;
  if (from === status) throw new AppError("وضعیت عوض نشده است.");
  if (!canPurchaseTransition(from, status)) {
    throw new AppError(
      `تغییر وضعیت از «${purchaseStatusLabel(from)}» به «${purchaseStatusLabel(status)}» مجاز نیست.`,
    );
  }

  const note = validateStatusNote(options.note);

  if (status === "received") {
    const receivedRaw = (options.receivedDate ?? "").trim();
    let receivedOn = todayIsoDate();
    if (receivedRaw !== "") {
      if (!isIsoDate(receivedRaw)) throw new AppError("تاریخ دریافت معتبر نیست.");
      receivedOn = receivedRaw;
    }

    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const lines = await t
        .select({
          id: purchaseInvoiceItems.id,
          itemId: purchaseInvoiceItems.itemId,
          warehouseId: purchaseInvoiceItems.warehouseId,
          quantity: purchaseInvoiceItems.quantity,
          trackInventory: catalogItems.trackInventory,
        })
        .from(purchaseInvoiceItems)
        .innerJoin(catalogItems, eq(purchaseInvoiceItems.itemId, catalogItems.id))
        .where(eq(purchaseInvoiceItems.invoiceId, invoiceId))
        .orderBy(asc(purchaseInvoiceItems.position));

      for (const line of lines) {
        if (!line.trackInventory) continue;
        await inventorySvc.recordPurchaseReceipt(t, actor, {
          itemId: line.itemId,
          warehouseId: line.warehouseId,
          quantity: Number(line.quantity),
          occurredOn: receivedOn,
          purchaseInvoiceId: invoiceId,
          purchaseInvoiceItemId: line.id,
          note: `دریافت فاکتور خرید ${existing.number}`,
        });
      }

      await t
        .update(purchaseInvoices)
        .set({ status, receivedDate: receivedOn, updatedBy: actor.id, updatedAt: new Date() })
        .where(eq(purchaseInvoices.id, invoiceId));
      await t.insert(purchaseStatusHistory).values({
        invoiceId,
        fromStatus: from,
        toStatus: status,
        note,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    });
  } else if (status === "cancelled") {
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const receipts = await activeReceipts(t, invoiceId);
      for (const receiptId of receipts.values()) {
        await inventorySvc.reverseLinkedTransaction(
          t,
          actor,
          receiptId,
          `لغو فاکتور خرید ${existing.number}`,
        );
      }
      await t
        .update(purchaseInvoices)
        .set({ status, updatedBy: actor.id, updatedAt: new Date() })
        .where(eq(purchaseInvoices.id, invoiceId));
      await t.insert(purchaseStatusHistory).values({
        invoiceId,
        fromStatus: from,
        toStatus: status,
        note,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    });
  } else {
    await db.transaction(async (tx) => {
      await tx
        .update(purchaseInvoices)
        .set({ status, updatedBy: actor.id, updatedAt: new Date() })
        .where(eq(purchaseInvoices.id, invoiceId));
      await tx.insert(purchaseStatusHistory).values({
        invoiceId,
        fromStatus: from,
        toStatus: status,
        note,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    });
  }

  return status;
}

// ---------- purchase invoice: read ----------

export async function getPurchaseInvoice(
  db: Db,
  invoiceId: string,
): Promise<PurchaseInvoiceDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");
  const [row] = await db
    .select({
      invoice: purchaseInvoices,
      supplierCode: suppliers.code,
      supplierName: suppliers.name,
      supplierType: suppliers.type,
      supplierPhone: suppliers.phone,
      supplierMobile: suppliers.mobile,
      supplierCity: suppliers.city,
      supplierAddress: suppliers.address,
      warehouseName: warehouses.name,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
    })
    .from(purchaseInvoices)
    .innerJoin(suppliers, eq(purchaseInvoices.supplierId, suppliers.id))
    .innerJoin(warehouses, eq(purchaseInvoices.warehouseId, warehouses.id))
    .leftJoin(creator, eq(purchaseInvoices.createdBy, creator.id))
    .leftJoin(updater, eq(purchaseInvoices.updatedBy, updater.id))
    .where(eq(purchaseInvoices.id, invoiceId))
    .limit(1);
  if (!row) return null;

  const invoice = row.invoice;

  const lineRows = await db
    .select({
      line: purchaseInvoiceItems,
      itemCode: catalogItems.code,
      itemName: catalogItems.name,
      trackInventory: catalogItems.trackInventory,
      warehouseName: warehouses.name,
    })
    .from(purchaseInvoiceItems)
    .innerJoin(catalogItems, eq(purchaseInvoiceItems.itemId, catalogItems.id))
    .innerJoin(warehouses, eq(purchaseInvoiceItems.warehouseId, warehouses.id))
    .where(eq(purchaseInvoiceItems.invoiceId, invoiceId))
    .orderBy(asc(purchaseInvoiceItems.position));

  const history = await db
    .select({
      id: purchaseStatusHistory.id,
      fromStatus: purchaseStatusHistory.fromStatus,
      toStatus: purchaseStatusHistory.toStatus,
      note: purchaseStatusHistory.note,
      changedByName: purchaseStatusHistory.changedByName,
      changedAt: purchaseStatusHistory.changedAt,
    })
    .from(purchaseStatusHistory)
    .where(eq(purchaseStatusHistory.invoiceId, invoiceId))
    .orderBy(desc(purchaseStatusHistory.changedAt), desc(purchaseStatusHistory.id));

  const transactions = await inventorySvc.listTransactions(db, {
    purchaseInvoiceId: invoiceId,
    pageSize: 100,
  });

  return {
    id: invoice.id,
    number: invoice.number,
    supplierId: invoice.supplierId,
    supplierCode: row.supplierCode,
    supplierName: row.supplierName,
    supplierType: row.supplierType,
    supplierPhone: row.supplierPhone,
    supplierMobile: row.supplierMobile,
    supplierCity: row.supplierCity,
    supplierAddress: row.supplierAddress,
    supplierInvoiceNumber: invoice.supplierInvoiceNumber,
    invoiceDate: invoice.invoiceDate,
    receivedDate: invoice.receivedDate,
    warehouseId: invoice.warehouseId,
    warehouseName: row.warehouseName,
    notes: invoice.notes,
    status: invoice.status as PurchaseStatus,
    currency: invoice.currency,
    subtotal: invoice.subtotal,
    discountAmount: invoice.discountAmount,
    taxRate: Number(invoice.taxRate),
    taxAmount: invoice.taxAmount,
    total: invoice.total,
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    lines: lineRows.map((entry) => ({
      id: entry.line.id,
      position: entry.line.position,
      itemId: entry.line.itemId,
      itemCode: entry.itemCode,
      itemName: entry.itemName,
      trackInventory: entry.trackInventory,
      description: entry.line.description,
      unit: entry.line.unit,
      warehouseId: entry.line.warehouseId,
      warehouseName: entry.warehouseName,
      quantity: Number(entry.line.quantity),
      unitPrice: entry.line.unitPrice,
      discountPercent: Number(entry.line.discountPercent),
      amount: entry.line.amount,
    })),
    history,
    transactions: transactions.rows,
  };
}

export async function listPurchaseInvoices(
  db: Db,
  params: PurchaseInvoiceListParams = {},
): Promise<PurchaseInvoiceListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];
  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needles = [...new Set([q, toLatinDigits(q)])].map((text) => `%${escapeLike(text)}%`);
    const parts = needles.flatMap((needle) => [
      ilike(purchaseInvoices.number, needle),
      ilike(suppliers.name, needle),
      ilike(suppliers.code, needle),
      ilike(purchaseInvoices.supplierInvoiceNumber, needle),
    ]);
    conditions.push(or(...parts)!);
  }
  if (params.status && isPurchaseStatus(params.status)) {
    conditions.push(eq(purchaseInvoices.status, params.status));
  }
  if (params.from && isIsoDate(params.from)) {
    conditions.push(gte(purchaseInvoices.invoiceDate, params.from));
  }
  if (params.to && isIsoDate(params.to)) {
    conditions.push(lte(purchaseInvoices.invoiceDate, params.to));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ n: count() })
    .from(purchaseInvoices)
    .innerJoin(suppliers, eq(purchaseInvoices.supplierId, suppliers.id))
    .where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: purchaseInvoices.id,
      number: purchaseInvoices.number,
      supplierId: purchaseInvoices.supplierId,
      supplierName: suppliers.name,
      supplierInvoiceNumber: purchaseInvoices.supplierInvoiceNumber,
      invoiceDate: purchaseInvoices.invoiceDate,
      receivedDate: purchaseInvoices.receivedDate,
      status: purchaseInvoices.status,
      total: purchaseInvoices.total,
      currency: purchaseInvoices.currency,
      createdAt: purchaseInvoices.createdAt,
    })
    .from(purchaseInvoices)
    .innerJoin(suppliers, eq(purchaseInvoices.supplierId, suppliers.id))
    .where(where)
    .orderBy(desc(purchaseInvoices.invoiceDate), desc(purchaseInvoices.createdAt), desc(purchaseInvoices.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map((row) => ({ ...row, status: row.status as PurchaseStatus })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getPurchaseStats(db: Db): Promise<PurchaseStats> {
  const today = todayIsoDate();
  const monthStart = jalaliMonthStart(today);

  const [[awaitingRow], [monthRow], currency] = await Promise.all([
    db
      .select({ n: count() })
      .from(purchaseInvoices)
      .where(eq(purchaseInvoices.status, "ordered")),
    db
      .select({ n: count(), total: sql<string>`coalesce(sum(${purchaseInvoices.total}), 0)` })
      .from(purchaseInvoices)
      .where(
        and(
          ne(purchaseInvoices.status, "cancelled"),
          gte(purchaseInvoices.invoiceDate, monthStart),
          lte(purchaseInvoices.invoiceDate, today),
        ),
      ),
    getCurrency(db),
  ]);

  return {
    awaitingGoods: Number(awaitingRow?.n ?? 0),
    monthCount: Number(monthRow?.n ?? 0),
    monthTotal: Number(monthRow?.total ?? 0),
    currency,
  };
}

// ---------- reports ----------

export async function getSupplierPurchaseReport(
  db: Db,
  params: { from?: string; to?: string } = {},
): Promise<SupplierPurchaseReport> {
  const today = todayIsoDate();
  const from = params.from && isIsoDate(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && isIsoDate(params.to) ? params.to : today;
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");

  const rows = await db
    .select({
      supplierId: suppliers.id,
      supplierCode: suppliers.code,
      supplierName: suppliers.name,
      invoiceCount: count(purchaseInvoices.id),
      totalAmount: sql<string>`coalesce(sum(${purchaseInvoices.total}), 0)`,
    })
    .from(purchaseInvoices)
    .innerJoin(suppliers, eq(purchaseInvoices.supplierId, suppliers.id))
    .where(
      and(
        ne(purchaseInvoices.status, "cancelled"),
        gte(purchaseInvoices.invoiceDate, from),
        lte(purchaseInvoices.invoiceDate, to),
      ),
    )
    .groupBy(suppliers.id, suppliers.code, suppliers.name)
    .orderBy(desc(sql`coalesce(sum(${purchaseInvoices.total}), 0)`), asc(suppliers.name));

  const mapped = rows.map((row) => ({
    supplierId: row.supplierId,
    supplierCode: row.supplierCode,
    supplierName: row.supplierName,
    invoiceCount: Number(row.invoiceCount),
    totalAmount: Number(row.totalAmount ?? 0),
  }));

  return {
    from,
    to,
    rows: mapped,
    totalInvoices: mapped.reduce((sum, row) => sum + row.invoiceCount, 0),
    totalAmount: mapped.reduce((sum, row) => sum + row.totalAmount, 0),
  };
}

/** Tracked items whose total stock is below their minimum, with what is already on order. */
export async function getItemsToBuyReport(db: Db): Promise<ItemToBuyRow[]> {
  const items = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      minStock: catalogItems.minStock,
    })
    .from(catalogItems)
    .where(eq(catalogItems.trackInventory, true))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));

  const stockRows = await db
    .select({
      itemId: inventoryTransactions.itemId,
      total: sql<string>`coalesce(sum(${inventoryTransactions.quantity}), 0)`,
    })
    .from(inventoryTransactions)
    .groupBy(inventoryTransactions.itemId);

  const onOrderRows = await db
    .select({
      itemId: purchaseInvoiceItems.itemId,
      total: sql<string>`coalesce(sum(${purchaseInvoiceItems.quantity}), 0)`,
    })
    .from(purchaseInvoiceItems)
    .innerJoin(purchaseInvoices, eq(purchaseInvoiceItems.invoiceId, purchaseInvoices.id))
    .where(eq(purchaseInvoices.status, "ordered"))
    .groupBy(purchaseInvoiceItems.itemId);

  const rows: ItemToBuyRow[] = [];
  for (const item of items) {
    if (item.minStock === null) continue;
    const stock = Math.round(Number(stockRows.find((row) => row.itemId === item.id)?.total ?? 0) * 1000) / 1000;
    if (stock >= item.minStock) continue;
    const onOrder =
      Math.round(Number(onOrderRows.find((row) => row.itemId === item.id)?.total ?? 0) * 1000) / 1000;
    rows.push({
      itemId: item.id,
      code: item.code,
      name: item.name,
      unit: item.unit as UnitKey,
      stock,
      minStock: item.minStock,
      shortfall: Math.round((item.minStock - stock) * 1000) / 1000,
      onOrder,
      basePrice: item.basePrice,
    });
  }

  return rows.sort((a, b) => b.shortfall - a.shortfall || a.name.localeCompare(b.name, "fa"));
}

/** Text helper for pages: «۱۰۰ برگ». */
export function lineQuantityLabel(quantity: number, unit: string): string {
  const formatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });
  return `${formatter.format(quantity)} ${unitLabel(unit)}`;
}


// ---------- purchase suggestions ----------

export type PurchaseSuggestionRow = {
  itemId: string;
  code: string;
  name: string;
  unit: UnitKey;
  stock: number;
  minStock: number | null;
  onOrder: number;
  /** Paper these items need for open jobs (stages that still have to run). */
  plannedNeed: number;
  suggestedQuantity: number;
  basePrice: number;
  /** Supplier of the last purchase of this item, when there is one. */
  lastSupplierId: string | null;
  lastSupplierName: string | null;
  lastUnitPrice: number | null;
};

/**
 * Items that should be bought now: the suggested quantity covers the larger of
 * (minimum stock, paper needed by open jobs) after subtracting stock and what is
 * already on order. Open job need comes from the paper item of open stages.
 */
export async function getPurchaseSuggestions(db: Db): Promise<PurchaseSuggestionRow[]> {
  const items = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      minStock: catalogItems.minStock,
      paperSize: catalogItems.paperSize,
    })
    .from(catalogItems)
    .where(eq(catalogItems.trackInventory, true))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));

  const stockRows = await db
    .select({
      itemId: inventoryTransactions.itemId,
      total: sql<string>`coalesce(sum(${inventoryTransactions.quantity}), 0)`,
    })
    .from(inventoryTransactions)
    .groupBy(inventoryTransactions.itemId);

  const onOrderRows = await db
    .select({
      itemId: purchaseInvoiceItems.itemId,
      total: sql<string>`coalesce(sum(${purchaseInvoiceItems.quantity}), 0)`,
    })
    .from(purchaseInvoiceItems)
    .innerJoin(purchaseInvoices, eq(purchaseInvoiceItems.invoiceId, purchaseInvoices.id))
    .where(eq(purchaseInvoices.status, "ordered"))
    .groupBy(purchaseInvoiceItems.itemId);

  const needRows = await db
    .select({
      itemId: jobStages.paperItemId,
      quantity: jobs.quantity,
      runSize: jobs.runSize,
      printSize: jobs.printSize,
    })
    .from(jobStages)
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .where(
      and(
        isNotNull(jobStages.paperItemId),
        ne(jobStages.status, "done"),
        notInArray(jobs.status, ["delivered", "cancelled"]),
        notInArray(orders.status, ["delivered", "cancelled"]),
      ),
    );

  const purchaseRows = await db
    .select({
      itemId: purchaseInvoiceItems.itemId,
      unitPrice: purchaseInvoiceItems.unitPrice,
      supplierId: suppliers.id,
      supplierName: suppliers.name,
    })
    .from(purchaseInvoiceItems)
    .innerJoin(purchaseInvoices, eq(purchaseInvoiceItems.invoiceId, purchaseInvoices.id))
    .innerJoin(suppliers, eq(purchaseInvoices.supplierId, suppliers.id))
    .where(ne(purchaseInvoices.status, "cancelled"))
    .orderBy(desc(purchaseInvoices.invoiceDate), desc(purchaseInvoices.createdAt));

  const round3 = (value: number) => Math.round(value * 1000) / 1000;
  const rows: PurchaseSuggestionRow[] = [];

  for (const item of items) {
    const stock = round3(Number(stockRows.find((row) => row.itemId === item.id)?.total ?? 0));
    const onOrder = round3(Number(onOrderRows.find((row) => row.itemId === item.id)?.total ?? 0));
    let plannedNeed = 0;
    for (const need of needRows) {
      if (need.itemId !== item.id) continue;
      plannedNeed += estimatePaperSheets({
        quantity: need.quantity,
        runSize: need.runSize,
        printSize: need.printSize,
        paperSize: item.paperSize,
      });
    }
    plannedNeed = round3(plannedNeed);
    const target = Math.max(item.minStock ?? 0, plannedNeed);
    const suggestedQuantity = round3(target - stock - onOrder);
    if (suggestedQuantity <= 0) continue;

    const last = purchaseRows.find((row) => row.itemId === item.id);
    rows.push({
      itemId: item.id,
      code: item.code,
      name: item.name,
      unit: item.unit as UnitKey,
      stock,
      minStock: item.minStock,
      onOrder,
      plannedNeed,
      suggestedQuantity,
      basePrice: item.basePrice,
      lastSupplierId: last?.supplierId ?? null,
      lastSupplierName: last?.supplierName ?? null,
      lastUnitPrice: last?.unitPrice ?? null,
    });
  }

  return rows.sort(
    (a, b) => b.suggestedQuantity - a.suggestedQuantity || a.name.localeCompare(b.name, "fa"),
  );
}

export type SuggestedPurchaseInput = {
  itemId: string;
  supplierId: string;
  quantity: string;
  unitPrice: string;
  invoiceDate?: string;
};

/**
 * Turns one purchase suggestion into a draft purchase invoice for the chosen
 * supplier, with the default active warehouse. The user then opens the invoice
 * to check it and move it to «سفارش خرید».
 */
export async function createPurchaseFromSuggestion(
  db: Db,
  actor: PurchasingActor,
  raw: SuggestedPurchaseInput,
): Promise<{ id: string; number: string }> {
  assertManage(actor);
  const itemId = (raw.itemId ?? "").trim();
  if (!itemId) throw new AppError("کالای پیشنهادی پیدا نشد.");
  const [item] = await db
    .select({ id: catalogItems.id, name: catalogItems.name })
    .from(catalogItems)
    .where(eq(catalogItems.id, itemId))
    .limit(1);
  if (!item) throw new AppError("کالای پیشنهادی پیدا نشد.");

  const warehouses = (await inventorySvc.listWarehouseOptions(db)).filter((w) => w.isActive);
  if (warehouses.length === 0) throw new AppError("انبار فعالی وجود ندارد. اول یک انبار را فعال کنید.");

  const invoiceDate = (raw.invoiceDate ?? "").trim() || todayIsoDate();
  return createPurchaseInvoice(db, actor, {
    supplierId: raw.supplierId ?? "",
    supplierInvoiceNumber: "",
    invoiceDate,
    warehouseId: warehouses[0].id,
    notes: "پیشنهاد خرید خودکار از فهرست کالاهای لازم",
    discountAmount: "0",
    taxRate: "",
    lines: [
      {
        id: "",
        itemId: item.id,
        description: item.name,
        quantity: raw.quantity ?? "",
        unitPrice: raw.unitPrice ?? "",
        discountPercent: "0",
        warehouseId: "",
      },
    ],
  });
}
