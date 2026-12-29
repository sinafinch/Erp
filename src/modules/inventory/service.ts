import { and, asc, count, desc, eq, ilike, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import { toCsv } from "../../lib/csv";
import { formatJalaliDate, toPersianDigits, todayIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { catalogCategories, catalogItems } from "../catalog/schema";
import { unitLabel, type UnitKey } from "../catalog/validation";
import { getCurrency, currencyLabel } from "../settings/service";
import { roundQuantity } from "./format";
import {
  inventoryTransactions,
  stockCountItems,
  stockCounts,
  warehouses,
  type WarehouseRow,
} from "./schema";
import { isTransactionType, transactionTypeLabel, type TransactionType } from "./status";
import {
  validateReversalNote,
  validateTransactionInput,
  validateWarehouseInput,
  type TransactionInputRaw,
} from "./validation";
import { orders, jobs } from "../orders/schema";
import { purchaseInvoices } from "../purchasing/schema";
import { customers } from "../customers/schema";
import { toLatinDigits } from "../customers/validation";

export type InventoryActor = { id: string; fullName: string; permissions: readonly string[] };

// ---------- types ----------

export type WarehouseSummary = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  itemCount: number;
  transactionCount: number;
  createdAt: Date;
};

export type StockRow = {
  itemId: string;
  code: string;
  name: string;
  unit: UnitKey;
  categoryName: string;
  basePrice: number;
  minStock: number | null;
  /** Stock in the filtered warehouse, or the total over all warehouses when no filter is set. */
  stock: number;
  totalStock: number;
  isLow: boolean;
  value: number;
};

export type StockListParams = {
  q?: string;
  warehouseId?: string;
  lowOnly?: boolean;
  page?: number;
  pageSize?: number;
};

export type StockListResult = {
  rows: StockRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  totalValue: number;
  lowCount: number;
  trackedCount: number;
};

export type TransactionRow = {
  id: string;
  occurredOn: string;
  createdAt: Date;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: UnitKey;
  warehouseId: string;
  warehouseName: string;
  type: TransactionType;
  quantity: number;
  countedQuantity: number | null;
  note: string | null;
  orderId: string | null;
  orderNumber: string | null;
  jobId: string | null;
  jobDescription: string | null;
  /** Purchase invoice that created this row on receipt (null for manual rows). */
  purchaseInvoiceId: string | null;
  /** Purchase invoice line that created this row on receipt (null for other rows). */
  purchaseInvoiceItemId: string | null;
  purchaseInvoiceNumber: string | null;
  createdByName: string | null;
  reversalOfId: string | null;
  /** Id of the reversal row that reverses this row, when it was reversed. */
  reversedById: string | null;
};

export type TransactionListParams = {
  itemId?: string;
  warehouseId?: string;
  type?: string;
  purchaseInvoiceId?: string;
  page?: number;
  pageSize?: number;
};

export type TransactionListResult = {
  rows: TransactionRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type WarehouseStock = {
  warehouseId: string;
  warehouseName: string;
  isActive: boolean;
  quantity: number;
};

export type ItemStockDetail = {
  itemId: string;
  code: string;
  name: string;
  unit: UnitKey;
  categoryName: string;
  basePrice: number;
  trackInventory: boolean;
  minStock: number | null;
  totalStock: number;
  isLow: boolean;
  value: number;
  warehouses: WarehouseStock[];
  transactions: TransactionRow[];
};

export type TrackedItemOption = {
  id: string;
  code: string;
  name: string;
  unit: UnitKey;
};

export type OrderOption = { id: string; label: string };
export type JobOption = { id: string; orderId: string; label: string };

export type InventoryStats = {
  trackedItems: number;
  lowStockCount: number;
  activeWarehouses: number;
  totalValue: number;
};

// ---------- helpers ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function has(actor: InventoryActor, permission: "inventory.view" | "inventory.manage" | "inventory.issue"): boolean {
  return hasPermission(actor.permissions, permission);
}

function assertManage(actor: InventoryActor): void {
  if (!has(actor, "inventory.manage")) throw new AppError("شما به این کار دسترسی ندارید.");
}

function round3(value: number): number {
  return roundQuantity(value);
}

async function getWarehouseRow(db: Db, id: string): Promise<WarehouseRow | null> {
  const [row] = await db.select().from(warehouses).where(eq(warehouses.id, id)).limit(1);
  return row ?? null;
}

/** Stock of one item in one warehouse: the sum of all its transactions there. */
export async function getStock(db: Db, itemId: string, warehouseId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${inventoryTransactions.quantity}), 0)` })
    .from(inventoryTransactions)
    .where(
      and(
        eq(inventoryTransactions.itemId, itemId),
        eq(inventoryTransactions.warehouseId, warehouseId),
      ),
    );
  return round3(Number(row?.total ?? 0));
}

/** Total stock of an item over all warehouses. */
export async function getTotalStock(db: Db, itemId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${inventoryTransactions.quantity}), 0)` })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.itemId, itemId));
  return round3(Number(row?.total ?? 0));
}

async function isLowStock(db: Db, item: { id: string; minStock: number | null }): Promise<boolean> {
  if (item.minStock === null) return false;
  return (await getTotalStock(db, item.id)) < item.minStock;
}

// ---------- warehouses ----------

export async function listWarehouses(
  db: Db,
  options: { includeInactive?: boolean } = {},
): Promise<WarehouseSummary[]> {
  const rows = await db
    .select()
    .from(warehouses)
    .where(options.includeInactive ? undefined : eq(warehouses.isActive, true))
    .orderBy(desc(warehouses.isActive), asc(warehouses.name));

  const counts = await db
    .select({
      warehouseId: inventoryTransactions.warehouseId,
      transactionCount: count(),
      itemCount: sql<string>`count(distinct ${inventoryTransactions.itemId})`,
    })
    .from(inventoryTransactions)
    .groupBy(inventoryTransactions.warehouseId);

  return rows.map((row) => {
    const stat = counts.find((c) => c.warehouseId === row.id);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isActive: row.isActive,
      itemCount: Number(stat?.itemCount ?? 0),
      transactionCount: Number(stat?.transactionCount ?? 0),
      createdAt: row.createdAt,
    };
  });
}

export async function getWarehouse(db: Db, warehouseId: string): Promise<WarehouseSummary | null> {
  const row = await getWarehouseRow(db, warehouseId);
  if (!row) return null;
  const all = await listWarehouses(db, { includeInactive: true });
  return all.find((warehouse) => warehouse.id === row.id) ?? null;
}

export async function createWarehouse(
  db: Db,
  actor: InventoryActor,
  raw: { name?: string; description?: string },
): Promise<WarehouseSummary> {
  assertManage(actor);
  const data = validateWarehouseInput(raw);

  const duplicate = await db
    .select({ id: warehouses.id })
    .from(warehouses)
    .where(eq(warehouses.name, data.name))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("انباری با این نام از قبل وجود دارد.");

  const [created] = await db
    .insert(warehouses)
    .values({ ...data, createdBy: actor.id, updatedBy: actor.id })
    .returning();

  return (await getWarehouse(db, created.id))!;
}

export async function updateWarehouse(
  db: Db,
  actor: InventoryActor,
  warehouseId: string,
  raw: { name?: string; description?: string },
): Promise<WarehouseSummary> {
  assertManage(actor);
  const existing = await getWarehouseRow(db, warehouseId);
  if (!existing) throw new AppError("انبار پیدا نشد.");

  const data = validateWarehouseInput(raw);
  const duplicate = await db
    .select({ id: warehouses.id })
    .from(warehouses)
    .where(and(eq(warehouses.name, data.name), ne(warehouses.id, warehouseId)))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("انباری با این نام از قبل وجود دارد.");

  await db
    .update(warehouses)
    .set({ ...data, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(warehouses.id, warehouseId));

  return (await getWarehouse(db, warehouseId))!;
}

export async function setWarehouseActive(
  db: Db,
  actor: InventoryActor,
  warehouseId: string,
  active: boolean,
): Promise<void> {
  assertManage(actor);
  const existing = await getWarehouseRow(db, warehouseId);
  if (!existing) throw new AppError("انبار پیدا نشد.");
  if (existing.isActive === active) {
    throw new AppError(active ? "این انبار از قبل فعال است." : "این انبار از قبل غیرفعال است.");
  }

  if (!active) {
    const activeWarehouses = await db
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(eq(warehouses.isActive, true));
    if (activeWarehouses.filter((warehouse) => warehouse.id !== warehouseId).length === 0) {
      throw new AppError("حداقل یک انبار فعال باید بماند. اول انبار دیگری را فعال کنید.");
    }
  }

  await db
    .update(warehouses)
    .set({ isActive: active, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(warehouses.id, warehouseId));
}

// ---------- stock list ----------

async function computeStockRows(db: Db, warehouseId?: string): Promise<StockRow[]> {
  const items = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      categoryName: catalogCategories.name,
      basePrice: catalogItems.basePrice,
      minStock: catalogItems.minStock,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .where(eq(catalogItems.trackInventory, true))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));

  const sums = await db
    .select({
      itemId: inventoryTransactions.itemId,
      warehouseId: inventoryTransactions.warehouseId,
      total: sql<string>`sum(${inventoryTransactions.quantity})`,
    })
    .from(inventoryTransactions)
    .groupBy(inventoryTransactions.itemId, inventoryTransactions.warehouseId);

  return items.map((item) => {
    let totalStock = 0;
    let filteredStock = 0;
    for (const sum of sums) {
      if (sum.itemId !== item.id) continue;
      const amount = Number(sum.total ?? 0);
      totalStock += amount;
      if (warehouseId && sum.warehouseId === warehouseId) filteredStock += amount;
    }
    totalStock = round3(totalStock);
    const stock = warehouseId ? round3(filteredStock) : totalStock;
    const minStock = item.minStock ?? null;
    return {
      itemId: item.id,
      code: item.code,
      name: item.name,
      unit: item.unit as UnitKey,
      categoryName: item.categoryName,
      basePrice: item.basePrice,
      minStock,
      stock,
      totalStock,
      isLow: minStock !== null && totalStock < minStock,
      value: Math.round(stock * item.basePrice),
    };
  });
}

export async function listStock(db: Db, params: StockListParams = {}): Promise<StockListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const all = await computeStockRows(db, params.warehouseId || undefined);
  const trackedCount = all.length;
  const lowCount = all.filter((row) => row.isLow).length;
  let rows = all;

  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needle = q.toLowerCase();
    rows = rows.filter(
      (row) => row.name.toLowerCase().includes(needle) || row.code.toLowerCase().includes(needle),
    );
  }

  if (params.lowOnly) rows = rows.filter((row) => row.isLow);

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const totalValue = rows.reduce((sum, row) => sum + row.value, 0);

  return {
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    total,
    page,
    pageSize,
    totalPages,
    totalValue,
    lowCount,
    trackedCount,
  };
}

export async function listTrackedItems(db: Db): Promise<TrackedItemOption[]> {
  const rows = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
    })
    .from(catalogItems)
    .where(eq(catalogItems.trackInventory, true))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));
  return rows.map((row) => ({ ...row, unit: row.unit as UnitKey }));
}

export async function getItemStockDetail(db: Db, itemId: string): Promise<ItemStockDetail | null> {
  const [item] = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      trackInventory: catalogItems.trackInventory,
      minStock: catalogItems.minStock,
      categoryName: catalogCategories.name,
    })
    .from(catalogItems)
    .innerJoin(catalogCategories, eq(catalogItems.categoryId, catalogCategories.id))
    .where(eq(catalogItems.id, itemId))
    .limit(1);
  if (!item) return null;

  const warehouseRows = await db
    .select()
    .from(warehouses)
    .orderBy(desc(warehouses.isActive), asc(warehouses.name));

  const sums = await db
    .select({
      warehouseId: inventoryTransactions.warehouseId,
      total: sql<string>`coalesce(sum(${inventoryTransactions.quantity}), 0)`,
    })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.itemId, itemId))
    .groupBy(inventoryTransactions.warehouseId);

  const stockByWarehouse: WarehouseStock[] = warehouseRows.map((warehouse) => ({
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    isActive: warehouse.isActive,
    quantity: round3(Number(sums.find((s) => s.warehouseId === warehouse.id)?.total ?? 0)),
  }));

  const totalStock = round3(stockByWarehouse.reduce((sum, row) => sum + row.quantity, 0));
  const minStock = item.minStock ?? null;
  const transactions = await listTransactions(db, { itemId, pageSize: 100 });

  return {
    itemId: item.id,
    code: item.code,
    name: item.name,
    unit: item.unit as UnitKey,
    categoryName: item.categoryName,
    basePrice: item.basePrice,
    trackInventory: item.trackInventory,
    minStock,
    totalStock,
    isLow: minStock !== null && totalStock < minStock,
    value: Math.round(totalStock * item.basePrice),
    warehouses: stockByWarehouse,
    transactions: transactions.rows,
  };
}

// ---------- transactions ----------

function transactionQuery(db: Db) {
  const reversal = alias(inventoryTransactions, "reversal");
  return db
    .select({
      id: inventoryTransactions.id,
      occurredOn: inventoryTransactions.occurredOn,
      createdAt: inventoryTransactions.createdAt,
      itemId: inventoryTransactions.itemId,
      itemCode: catalogItems.code,
      itemName: catalogItems.name,
      unit: catalogItems.unit,
      warehouseId: inventoryTransactions.warehouseId,
      warehouseName: warehouses.name,
      type: inventoryTransactions.type,
      quantity: inventoryTransactions.quantity,
      countedQuantity: inventoryTransactions.countedQuantity,
      note: inventoryTransactions.note,
      orderId: inventoryTransactions.orderId,
      orderNumber: orders.number,
      jobId: inventoryTransactions.jobId,
      jobDescription: jobs.description,
      purchaseInvoiceId: inventoryTransactions.purchaseInvoiceId,
      purchaseInvoiceItemId: inventoryTransactions.purchaseInvoiceItemId,
      purchaseInvoiceNumber: purchaseInvoices.number,
      createdByName: inventoryTransactions.createdByName,
      reversalOfId: inventoryTransactions.reversalOfId,
      reversedById: reversal.id,
    })
    .from(inventoryTransactions)
    .innerJoin(catalogItems, eq(inventoryTransactions.itemId, catalogItems.id))
    .innerJoin(warehouses, eq(inventoryTransactions.warehouseId, warehouses.id))
    .leftJoin(orders, eq(inventoryTransactions.orderId, orders.id))
    .leftJoin(jobs, eq(inventoryTransactions.jobId, jobs.id))
    .leftJoin(reversal, eq(reversal.reversalOfId, inventoryTransactions.id))
    .leftJoin(purchaseInvoices, eq(inventoryTransactions.purchaseInvoiceId, purchaseInvoices.id))
    .$dynamic();
}

type TransactionSelectRow = {
  id: string;
  occurredOn: string;
  createdAt: Date;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  warehouseId: string;
  warehouseName: string;
  type: string;
  quantity: number;
  countedQuantity: number | null;
  note: string | null;
  orderId: string | null;
  orderNumber: string | null;
  jobId: string | null;
  jobDescription: string | null;
  purchaseInvoiceId: string | null;
  purchaseInvoiceItemId: string | null;
  purchaseInvoiceNumber: string | null;
  createdByName: string | null;
  reversalOfId: string | null;
  reversedById: string | null;
};

function mapTransactionRow(row: TransactionSelectRow): TransactionRow {
  return {
    ...row,
    unit: row.unit as UnitKey,
    type: row.type as TransactionType,
    quantity: round3(Number(row.quantity)),
    countedQuantity: row.countedQuantity === null ? null : round3(Number(row.countedQuantity)),
  };
}

function transactionFilters(params: TransactionListParams): SQL | undefined {
  const conditions: SQL[] = [];
  if (params.itemId) conditions.push(eq(inventoryTransactions.itemId, params.itemId));
  if (params.warehouseId) conditions.push(eq(inventoryTransactions.warehouseId, params.warehouseId));
  if (params.type && isTransactionType(params.type)) {
    conditions.push(eq(inventoryTransactions.type, params.type));
  }
  if (params.purchaseInvoiceId) {
    conditions.push(eq(inventoryTransactions.purchaseInvoiceId, params.purchaseInvoiceId));
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

export async function listTransactions(
  db: Db,
  params: TransactionListParams = {},
): Promise<TransactionListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 20), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);
  const where = transactionFilters(params);

  const [countRow] = await db
    .select({ n: count() })
    .from(inventoryTransactions)
    .where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await transactionQuery(db)
    .where(where)
    .orderBy(desc(inventoryTransactions.occurredOn), desc(inventoryTransactions.createdAt), desc(inventoryTransactions.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    rows: (rows as TransactionSelectRow[]).map(mapTransactionRow),
    total,
    page,
    pageSize,
    totalPages,
  };
}

/** Active warehouses an issue can be recorded from (for the transaction form). */
export async function listWarehouseOptions(db: Db): Promise<Array<{ id: string; name: string; isActive: boolean }>> {
  const rows = await listWarehouses(db, { includeInactive: true });
  return rows.map((row) => ({ id: row.id, name: row.name, isActive: row.isActive }));
}

export async function listOrderOptions(db: Db): Promise<OrderOption[]> {
  const rows = await db
    .select({ id: orders.id, number: orders.number, customerName: customers.name })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .orderBy(desc(orders.createdAt));
  return rows.map((row) => ({ id: row.id, label: `${row.number} — ${row.customerName}` }));
}

export async function listJobOptions(db: Db): Promise<JobOption[]> {
  const rows = await db
    .select({
      id: jobs.id,
      orderId: jobs.orderId,
      description: jobs.description,
      orderNumber: orders.number,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .orderBy(desc(orders.createdAt), asc(jobs.position));
  return rows.map((row) => ({
    id: row.id,
    orderId: row.orderId,
    label: `${row.orderNumber} · ${row.description}`,
  }));
}

/**
 * Records one transaction. Stock of an item in a warehouse is always the sum of
 * the rows, so an «out» cannot take more than what is there; an «adjust» stores
 * the counted amount and the difference.
 */
export async function createTransaction(
  db: Db,
  actor: InventoryActor,
  raw: TransactionInputRaw,
): Promise<{ id: string; itemId: string; type: TransactionType; quantity: number }> {
  const data = validateTransactionInput(raw);

  const canManage = has(actor, "inventory.manage");
  const canIssue = has(actor, "inventory.issue");
  if (data.type === "out") {
    if (!canManage && !canIssue) throw new AppError("شما به این کار دسترسی ندارید.");
  } else if (!canManage) {
    throw new AppError(
      canIssue
        ? "شما فقط می‌توانید خروج مواد را ثبت کنید."
        : "شما به این کار دسترسی ندارید.",
    );
  }

  const [item] = await db
    .select({
      id: catalogItems.id,
      name: catalogItems.name,
      unit: catalogItems.unit,
      trackInventory: catalogItems.trackInventory,
    })
    .from(catalogItems)
    .where(eq(catalogItems.id, data.itemId))
    .limit(1);
  if (!item) throw new AppError("کالا پیدا نشد.");
  if (!item.trackInventory) {
    throw new AppError(
      "این کالا انبارداری ندارد. اول در کالا گزینه «انبارداری» را فعال کنید.",
    );
  }

  const warehouse = await getWarehouseRow(db, data.warehouseId);
  if (!warehouse) throw new AppError("انبار انتخاب‌شده پیدا نشد.");
  if (!warehouse.isActive) throw new AppError("انبار انتخاب‌شده غیرفعال است.");

  // Optional link to an order and/or a job.
  let orderId = data.orderId;
  let jobId = data.jobId;
  if (jobId) {
    const [job] = await db
      .select({ id: jobs.id, orderId: jobs.orderId })
      .from(jobs)
      .where(eq(jobs.id, jobId))
      .limit(1);
    if (!job) throw new AppError("کار انتخاب‌شده پیدا نشد.");
    if (orderId && job.orderId !== orderId) {
      throw new AppError("کار انتخاب‌شده به این سفارش تعلق ندارد.");
    }
    orderId = job.orderId;
  }
  if (orderId) {
    const [order] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!order) throw new AppError("سفارش انتخاب‌شده پیدا نشد.");
  }

  const current = await getStock(db, item.id, warehouse.id);
  let quantity: number;
  let countedQuantity: number | null = null;

  if (data.type === "adjust") {
    const counted = data.countedQuantity!;
    const difference = round3(counted - current);
    if (Math.abs(difference) < 0.0005) {
      throw new AppError(
        "موجودی شمارش‌شده با موجودی فعلی برابر است؛ گردش اصلاح ثبت نشد.",
      );
    }
    quantity = difference;
    countedQuantity = counted;
  } else if (data.type === "out") {
    const amount = data.quantity!;
    if (amount > current) {
      throw new AppError(
        `موجودی کافی نیست. موجودی فعلی «${item.name}» در «${warehouse.name}» ${current} ${unitLabel(item.unit)} است.`,
      );
    }
    quantity = -amount;
  } else {
    // «in» and «return» both add stock.
    quantity = data.quantity!;
  }

  const [created] = await db
    .insert(inventoryTransactions)
    .values({
      itemId: item.id,
      warehouseId: warehouse.id,
      type: data.type,
      quantity,
      countedQuantity,
      occurredOn: data.occurredOn,
      note: data.note,
      orderId: orderId ?? null,
      jobId: jobId ?? null,
      createdBy: actor.id,
      createdByName: actor.fullName,
    })
    .returning();

  return { id: created.id, itemId: item.id, type: data.type, quantity };
}

/**
 * Reverses a transaction: adds a new row with the opposite effect. Rows are
 * never deleted or edited; each row can be reversed only once.
 */
async function reverseCore(
  db: Db,
  actor: { id: string; fullName: string },
  transactionId: string,
  note: string | null,
): Promise<{ id: string; itemId: string; quantity: number }> {
  const [original] = await db
    .select()
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.id, transactionId))
    .limit(1);
  if (!original) throw new AppError("گردش پیدا نشد.");
  if (original.type === "reversal") {
    throw new AppError("گردش معکوس را نمی‌توان دوباره معکوس کرد؛ اگر لازم است گردش جدید ثبت کنید.");
  }

  const [existingReversal] = await db
    .select({ id: inventoryTransactions.id })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.reversalOfId, transactionId))
    .limit(1);
  if (existingReversal) throw new AppError("این گردش قبلاً معکوس شده است.");

  const [item] = await db
    .select({ name: catalogItems.name, unit: catalogItems.unit })
    .from(catalogItems)
    .where(eq(catalogItems.id, original.itemId))
    .limit(1);
  const warehouse = await getWarehouseRow(db, original.warehouseId);

  const effect = round3(-Number(original.quantity));
  const current = await getStock(db, original.itemId, original.warehouseId);
  if (effect < 0 && current + effect < 0) {
    throw new AppError(
      `موجودی کافی نیست؛ برگشت این گردش موجودی «${item?.name ?? "کالا"}» در «${warehouse?.name ?? "انبار"}» را منفی می‌کند.`,
    );
  }

  const summary = `معکوس گردش «${transactionTypeLabel(original.type)}» تاریخ ${formatJalaliDate(original.occurredOn)}`;
  const fullNote = note ? `${summary} — ${note}` : summary;
  const today = todayIsoDate();

  const [created] = await db
    .insert(inventoryTransactions)
    .values({
      itemId: original.itemId,
      warehouseId: original.warehouseId,
      type: "reversal",
      quantity: effect,
      countedQuantity: null,
      occurredOn: today,
      note: fullNote,
      orderId: original.orderId,
      jobId: original.jobId,
      reversalOfId: original.id,
      // A reversal of a purchase receipt stays linked to the same invoice and line,
      // so the invoice page shows the whole story of that row.
      purchaseInvoiceId: original.purchaseInvoiceId,
      purchaseInvoiceItemId: original.purchaseInvoiceItemId,
      createdBy: actor.id,
      createdByName: actor.fullName,
    })
    .returning();

  return { id: created.id, itemId: original.itemId, quantity: effect };
}

/**
 * Reverses a transaction as a warehouse user: needs inventory.manage.
 * Rows are never deleted or edited; each row can be reversed only once.
 */
export async function reverseTransaction(
  db: Db,
  actor: InventoryActor,
  transactionId: string,
  rawNote = "",
): Promise<{ id: string; itemId: string; quantity: number }> {
  assertManage(actor);
  return reverseCore(db, actor, transactionId, validateReversalNote(rawNote));
}

/**
 * Reverses a transaction on behalf of another module (for example cancelling or
 * correcting a received purchase invoice). The caller checks its own permission;
 * the same rules as reverseTransaction apply (once per row, never negative).
 */
export async function reverseLinkedTransaction(
  db: Db,
  actor: { id: string; fullName: string },
  transactionId: string,
  note = "",
): Promise<{ id: string; itemId: string; quantity: number }> {
  return reverseCore(db, actor, transactionId, validateReversalNote(note));
}

/**
 * Records an «in» (purchase) row for a tracked item on behalf of the purchasing
 * module, linked to the purchase invoice and its line. The caller checks permission.
 */
export async function recordPurchaseReceipt(
  db: Db,
  actor: { id: string; fullName: string },
  input: {
    itemId: string;
    warehouseId: string;
    quantity: number;
    occurredOn: string;
    purchaseInvoiceId: string;
    purchaseInvoiceItemId: string;
    note?: string;
  },
): Promise<{ id: string }> {
  if (!(input.quantity > 0)) throw new AppError("تعداد گردش ورود باید مثبت باشد.");
  const [item] = await db
    .select({ id: catalogItems.id, trackInventory: catalogItems.trackInventory })
    .from(catalogItems)
    .where(eq(catalogItems.id, input.itemId))
    .limit(1);
  if (!item) throw new AppError("کالا پیدا نشد.");
  if (!item.trackInventory) throw new AppError("این کالا انبارداری ندارد.");
  const warehouse = await getWarehouseRow(db, input.warehouseId);
  if (!warehouse) throw new AppError("انبار انتخاب‌شده پیدا نشد.");

  const [created] = await db
    .insert(inventoryTransactions)
    .values({
      itemId: input.itemId,
      warehouseId: input.warehouseId,
      type: "in",
      quantity: round3(input.quantity),
      countedQuantity: null,
      occurredOn: input.occurredOn,
      note: input.note ?? null,
      purchaseInvoiceId: input.purchaseInvoiceId,
      purchaseInvoiceItemId: input.purchaseInvoiceItemId,
      createdBy: actor.id,
      createdByName: actor.fullName,
    })
    .returning();
  return { id: created.id };
}

// ---------- stats ----------

export async function getInventoryStats(db: Db): Promise<InventoryStats> {
  const rows = await computeStockRows(db);
  const [warehouseRow] = await db
    .select({ n: count() })
    .from(warehouses)
    .where(eq(warehouses.isActive, true));
  return {
    trackedItems: rows.length,
    lowStockCount: rows.filter((row) => row.isLow).length,
    activeWarehouses: Number(warehouseRow?.n ?? 0),
    totalValue: rows.reduce((sum, row) => sum + row.value, 0),
  };
}

// ---------- CSV export ----------

export async function exportStockCsv(
  db: Db,
  options: { warehouseId?: string } = {},
): Promise<string> {
  const currency = currencyLabel(await getCurrency(db));
  const rows = await computeStockRows(db, options.warehouseId || undefined);
  const warehouseName = options.warehouseId
    ? ((await getWarehouseRow(db, options.warehouseId))?.name ?? "")
    : "همه انبارها";

  return toCsv([
    [
      "کد",
      "نام کالا",
      "دسته‌بندی",
      "واحد",
      "انبار",
      "موجودی",
      "حداقل موجودی",
      "وضعیت",
      "قیمت پایه",
      "ارزش موجودی",
      "واحد پول",
    ],
    ...rows.map((row) => [
      row.code,
      row.name,
      row.categoryName,
      unitLabel(row.unit),
      warehouseName,
      row.stock,
      row.minStock ?? "",
      row.isLow ? "کمبود" : "عادی",
      row.basePrice,
      row.value,
      currency,
    ]),
  ]);
}

export async function exportTransactionsCsv(
  db: Db,
  params: { warehouseId?: string; type?: string } = {},
): Promise<string> {
  const where = transactionFilters({ warehouseId: params.warehouseId, type: params.type });
  const rows = await transactionQuery(db)
    .where(where)
    .orderBy(desc(inventoryTransactions.occurredOn), desc(inventoryTransactions.createdAt), desc(inventoryTransactions.id));

  return toCsv([
    [
      "تاریخ",
      "کد کالا",
      "نام کالا",
      "انبار",
      "نوع گردش",
      "تعداد",
      "مقدار شمارش‌شده",
      "سفارش",
      "کار",
      "فاکتور خرید",
      "کاربر",
      "توضیح",
    ],
    ...(rows as TransactionSelectRow[]).map((row) => [
      row.occurredOn,
      row.itemCode,
      row.itemName,
      row.warehouseName,
      transactionTypeLabel(row.type),
      round3(Number(row.quantity)),
      row.countedQuantity === null ? "" : round3(Number(row.countedQuantity)),
      row.orderNumber ?? "",
      row.jobDescription ?? "",
      row.purchaseInvoiceNumber ?? "",
      row.createdByName ?? "",
      row.note ?? "",
    ]),
  ]);
}

// Keep a reference to `isLowStock` for callers that check a single item outside the list.
export { isLowStock };


// ---------- batch entry (several rows in one page, all or nothing) ----------

/**
 * Records several transactions at once in one database transaction.
 * Every row follows the same rules as createTransaction (stock check, permissions);
 * if one row fails, nothing is saved and the error names the row.
 */
export async function createTransactionsBatch(
  db: Db,
  actor: InventoryActor,
  rows: TransactionInputRaw[],
): Promise<{ count: number; itemIds: string[] }> {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppError("حداقل یک سطر برای ثبت وارد کنید.");
  }
  if (rows.length > 100) {
    throw new AppError("در هر صفحه حداکثر ۱۰۰ گردش می‌شود ثبت کرد.");
  }

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const itemIds: string[] = [];
    for (let index = 0; index < rows.length; index += 1) {
      try {
        const created = await createTransaction(txDb, actor, rows[index]);
        itemIds.push(created.itemId);
      } catch (error) {
        if (error instanceof AppError) {
          throw new AppError(`سطر ${toPersianDigits(index + 1)}: ${error.message}`);
        }
        throw error;
      }
    }
    return { count: rows.length, itemIds: [...new Set(itemIds)] };
  });
}

// ---------- stock counts (انبارگردانی) ----------

export type StockCountStatus = "draft" | "applied";

export type StockCountSummary = {
  id: string;
  warehouseId: string;
  warehouseName: string;
  status: StockCountStatus;
  countedOn: string;
  note: string | null;
  createdByName: string | null;
  createdAt: Date;
  appliedAt: Date | null;
  itemCount: number;
  countedCount: number;
};

export type StockCountLine = {
  itemId: string;
  code: string;
  name: string;
  unit: UnitKey;
  /** Stock of the warehouse when the count was created. */
  systemQuantity: number;
  countedQuantity: number | null;
};

export type StockCountDetail = StockCountSummary & { lines: StockCountLine[] };

export function stockCountStatusLabel(status: string): string {
  return status === "applied" ? "اعمال‌شده" : "پیش‌نویس";
}

/** Counted amount typed by the user: empty = not counted yet; Persian digits are accepted. */
export function parseCountedQuantity(raw: string, label: string): number | null {
  const latin = toLatinDigits(String(raw ?? "").trim())
    .replace(/[,\s٬،]/g, "")
    .replace(/[٫\u066B]/g, ".");
  if (latin === "") return null;
  if (!/^\d+(\.\d{1,3})?$/.test(latin)) {
    throw new AppError(`${label}: مقدار شمارش‌شده باید عدد مثبت یا صفر باشد (حداکثر ۳ رقم اعشار).`);
  }
  const value = Number(latin);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000_000) {
    throw new AppError(`${label}: مقدار شمارش‌شده باید عدد مثبت یا صفر باشد (حداکثر ۳ رقم اعشار).`);
  }
  return round3(value);
}

/** All stock counts with the number of items and counted items. */
export async function listStockCounts(db: Db): Promise<StockCountSummary[]> {
  const rows = await db
    .select({
      id: stockCounts.id,
      warehouseId: stockCounts.warehouseId,
      warehouseName: warehouses.name,
      status: stockCounts.status,
      countedOn: stockCounts.countedOn,
      note: stockCounts.note,
      createdByName: stockCounts.createdByName,
      createdAt: stockCounts.createdAt,
      appliedAt: stockCounts.appliedAt,
    })
    .from(stockCounts)
    .innerJoin(warehouses, eq(stockCounts.warehouseId, warehouses.id))
    .orderBy(desc(stockCounts.createdAt))
    .limit(100);

  const stats = await db
    .select({
      countId: stockCountItems.countId,
      total: count(),
      counted: sql<string>`count(${stockCountItems.countedQuantity})`,
    })
    .from(stockCountItems)
    .groupBy(stockCountItems.countId);
  const statsByCount = new Map(stats.map((row) => [row.countId, row]));

  return rows.map((row) => {
    const stat = statsByCount.get(row.id);
    return {
      ...row,
      status: (row.status === "applied" ? "applied" : "draft") as StockCountStatus,
      itemCount: Number(stat?.total ?? 0),
      countedCount: Number(stat?.counted ?? 0),
    };
  });
}

/** One stock count with all its lines (system snapshot and counted amounts). */
export async function getStockCount(db: Db, countId: string): Promise<StockCountDetail | null> {
  const [row] = await db
    .select({
      id: stockCounts.id,
      warehouseId: stockCounts.warehouseId,
      warehouseName: warehouses.name,
      status: stockCounts.status,
      countedOn: stockCounts.countedOn,
      note: stockCounts.note,
      createdByName: stockCounts.createdByName,
      createdAt: stockCounts.createdAt,
      appliedAt: stockCounts.appliedAt,
    })
    .from(stockCounts)
    .innerJoin(warehouses, eq(stockCounts.warehouseId, warehouses.id))
    .where(eq(stockCounts.id, countId))
    .limit(1);
  if (!row) return null;

  const lineRows = await db
    .select({
      itemId: stockCountItems.itemId,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      systemQuantity: stockCountItems.systemQuantity,
      countedQuantity: stockCountItems.countedQuantity,
    })
    .from(stockCountItems)
    .innerJoin(catalogItems, eq(stockCountItems.itemId, catalogItems.id))
    .where(eq(stockCountItems.countId, countId))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));

  const lines: StockCountLine[] = lineRows.map((line) => ({
    itemId: line.itemId,
    code: line.code,
    name: line.name,
    unit: line.unit as UnitKey,
    systemQuantity: round3(Number(line.systemQuantity)),
    countedQuantity: line.countedQuantity === null ? null : round3(Number(line.countedQuantity)),
  }));

  return {
    ...row,
    status: row.status === "applied" ? "applied" : "draft",
    itemCount: lines.length,
    countedCount: lines.filter((line) => line.countedQuantity !== null).length,
    lines,
  };
}

/**
 * Starts a stock count for one warehouse: snapshots the system stock of every
 * active tracked item. Only one draft per warehouse is allowed at a time.
 */
export async function createStockCount(
  db: Db,
  actor: InventoryActor,
  raw: { warehouseId?: string; countedOn?: string; note?: string },
): Promise<{ id: string }> {
  assertManage(actor);
  const warehouseId = (raw.warehouseId ?? "").trim();
  if (!warehouseId) throw new AppError("انبار را انتخاب کنید.");
  const warehouse = await getWarehouseRow(db, warehouseId);
  if (!warehouse) throw new AppError("انبار انتخاب‌شده پیدا نشد.");
  if (!warehouse.isActive) throw new AppError("انبار انتخاب‌شده غیرفعال است.");

  const countedOnRaw = (raw.countedOn ?? "").trim();
  const countedOn = countedOnRaw === "" ? todayIsoDate() : countedOnRaw;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(countedOn)) throw new AppError("تاریخ انبارگردانی معتبر نیست.");
  const dateCheck = new Date(`${countedOn}T12:00:00Z`);
  if (Number.isNaN(dateCheck.getTime()) || dateCheck.toISOString().slice(0, 10) !== countedOn) {
    throw new AppError("تاریخ انبارگردانی معتبر نیست.");
  }
  const note = (raw.note ?? "").trim() || null;
  if (note && note.length > 300) throw new AppError("یادداشت انبارگردانی حداکثر ۳۰۰ نویسه است.");

  const [draft] = await db
    .select({ id: stockCounts.id })
    .from(stockCounts)
    .where(and(eq(stockCounts.warehouseId, warehouseId), eq(stockCounts.status, "draft")))
    .limit(1);
  if (draft) {
    throw new AppError("برای این انبار یک انبارگردانی پیش‌نویس وجود دارد؛ اول آن را اعمال کنید.");
  }

  const items = await db
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(and(eq(catalogItems.trackInventory, true), eq(catalogItems.isActive, true)))
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));
  if (items.length === 0) throw new AppError("کالای انبارداری‌شده‌ی فعالی وجود ندارد.");

  const snapshots: Array<{ itemId: string; quantity: number }> = [];
  for (const item of items) {
    snapshots.push({ itemId: item.id, quantity: await getStock(db, item.id, warehouseId) });
  }

  const id = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [created] = await txDb
      .insert(stockCounts)
      .values({
        warehouseId,
        countedOn,
        note,
        status: "draft",
        createdBy: actor.id,
        createdByName: actor.fullName,
      })
      .returning();
    if (snapshots.length > 0) {
      await txDb.insert(stockCountItems).values(
        snapshots.map((snapshot) => ({
          countId: created.id,
          itemId: snapshot.itemId,
          systemQuantity: snapshot.quantity,
          countedQuantity: null,
        })),
      );
    }
    return created.id;
  });

  return { id };
}

/** Saves the counted amounts of a draft count. Empty text keeps an item uncounted. */
export async function saveStockCount(
  db: Db,
  actor: InventoryActor,
  countId: string,
  entries: Array<{ itemId: string; counted: string }>,
): Promise<{ updated: number }> {
  assertManage(actor);
  const count = await getStockCount(db, countId);
  if (!count) throw new AppError("انبارگردانی پیدا نشد.");
  if (count.status !== "draft") throw new AppError("این انبارگردانی اعمال شده و قابل تغییر نیست.");

  const byItem = new Map(count.lines.map((line) => [line.itemId, line]));
  const updates: Array<{ itemId: string; counted: number | null }> = [];
  for (const entry of entries) {
    const line = byItem.get(entry.itemId);
    if (!line) continue;
    const value = parseCountedQuantity(entry.counted, `کالای «${line.name}»`);
    updates.push({ itemId: entry.itemId, counted: value });
  }

  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    for (const update of updates) {
      await txDb
        .update(stockCountItems)
        .set({ countedQuantity: update.counted })
        .where(and(eq(stockCountItems.countId, countId), eq(stockCountItems.itemId, update.itemId)));
    }
    await txDb
      .update(stockCounts)
      .set({ updatedAt: new Date() })
      .where(eq(stockCounts.id, countId));
  });

  return { updated: updates.length };
}

/**
 * Applies a draft count: for every item with a counted amount that differs from
 * the stock right now, one «adjust» transaction is written (linked to the count
 * in its note). The count is locked after that.
 */
export async function applyStockCount(
  db: Db,
  actor: InventoryActor,
  countId: string,
): Promise<{ adjusted: number; unchanged: number }> {
  assertManage(actor);
  const count = await getStockCount(db, countId);
  if (!count) throw new AppError("انبارگردانی پیدا نشد.");
  if (count.status !== "draft") throw new AppError("این انبارگردانی قبلاً اعمال شده است.");
  const countedLines = count.lines.filter((line) => line.countedQuantity !== null);
  if (countedLines.length === 0) {
    throw new AppError("هیچ کالایی شمارش نشده است؛ اول مقدار شمارش‌شده را ذخیره کنید.");
  }

  const warehouse = await getWarehouseRow(db, count.warehouseId);
  if (!warehouse) throw new AppError("انبار انبارگردانی پیدا نشد.");

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    let adjusted = 0;
    let unchanged = 0;
    for (const line of countedLines) {
      const current = await getStock(txDb, line.itemId, count.warehouseId);
      const difference = round3((line.countedQuantity as number) - current);
      if (Math.abs(difference) < 0.0005) {
        unchanged += 1;
        continue;
      }
      await createTransaction(txDb, actor, {
        itemId: line.itemId,
        warehouseId: count.warehouseId,
        type: "adjust",
        countedQuantity: String(line.countedQuantity),
        occurredOn: count.countedOn,
        note: `انبارگردانی ${formatJalaliDate(count.countedOn)}`,
      });
      adjusted += 1;
    }
    await txDb
      .update(stockCounts)
      .set({ status: "applied", appliedAt: new Date(), updatedAt: new Date() })
      .where(eq(stockCounts.id, countId));
    return { adjusted, unchanged };
  });
}
