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
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import {
  addDaysIso,
  isIsoDate,
  jalaliMonthStart,
  jalaliYear,
  todayIsoDate,
} from "../../lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { users } from "../auth/schema";
import { catalogItems } from "../catalog/schema";
import { unitLabel, type UnitKey } from "../catalog/validation";
import { customers } from "../customers/schema";
import { toLatinDigits } from "../customers/validation";
import { jobs, orders } from "../orders/schema";
import { getCurrency, getVatConfig, type Currency } from "../settings/service";
import { daysBetweenIso } from "./format";
import { computeInvoiceTotals, type InvoiceTotals } from "./pricing";
import {
  invoiceCounters,
  invoiceItems,
  invoiceStatusHistory,
  invoices,
  paymentAllocations,
  payments,
  type InvoiceItemRow,
  type InvoiceRow,
  type PaymentRow,
} from "./schema";
import {
  canChangeInvoiceStatus,
  deriveInvoiceStatus,
  isDerivedInvoiceStatus,
  isInvoiceStatus,
  isPaymentMethod,
  invoiceStatusLabel,
  paymentMethodLabel,
  paymentStatusLabel,
  validateInvoiceInput,
  validateInvoiceStatusNote,
  validatePaymentInput,
  validateReturnPaymentInput,
  type InvoiceFormRaw,
  type InvoiceStatus,
  type PaymentFormRaw,
  type PaymentMethod,
  type ReturnPaymentRaw,
} from "./validation";

export type InvoicingActor = { id: string; fullName: string; permissions: readonly string[] };

const ISSUED_STATUSES: InvoiceStatus[] = ["issued", "partially_paid", "paid"];

// ---------- types ----------

export type CustomerOption = {
  id: string;
  name: string;
  isActive: boolean;
  paymentTermsDays: number | null;
};

export type OrderOption = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
};

export type JobOption = {
  id: string;
  orderId: string;
  description: string;
  status: string;
  amount: number;
  quantity: number;
};

export type InvoiceLineOption = {
  id: string;
  code: string;
  name: string;
  unit: UnitKey;
  basePrice: number;
  isActive: boolean;
};

export type InvoiceListItem = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  total: number;
  paid: number;
  remaining: number;
  isOverdue: boolean;
  daysOverdue: number;
  currency: string;
};

export type InvoiceListParams = {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type InvoiceListResult = {
  items: InvoiceListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type InvoiceLine = {
  id: string;
  position: number;
  itemId: string | null;
  itemCode: string | null;
  itemName: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  amount: number;
};

export type InvoiceHistoryEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  changedByName: string | null;
  changedAt: Date;
};

export type PaymentAllocationInfo = {
  invoiceId: string;
  invoiceNumber: string;
  amount: number;
};

export type PaymentListItem = {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  paidOn: string;
  method: PaymentMethod;
  reference: string | null;
  chequeDueDate: string | null;
  notes: string | null;
  status: "active" | "returned";
  returnedOn: string | null;
  returnNote: string | null;
  returnedByName: string | null;
  receivedByName: string | null;
  createdAt: Date;
  allocations: PaymentAllocationInfo[];
};

export type InvoiceDetail = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  customerCode: string | null;
  customerType: string;
  customerEconomicCode: string | null;
  customerPhone: string | null;
  customerMobile: string | null;
  customerCity: string | null;
  customerAddress: string | null;
  orderId: string | null;
  orderNumber: string | null;
  jobId: string | null;
  jobDescription: string | null;
  issueDate: string;
  dueDate: string;
  notes: string | null;
  status: InvoiceStatus;
  currency: string;
  subtotal: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  paid: number;
  remaining: number;
  isOverdue: boolean;
  daysOverdue: number;
  issuedAt: Date | null;
  cancelledAt: Date | null;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines: InvoiceLine[];
  history: InvoiceHistoryEntry[];
  payments: PaymentListItem[];
};

export type OrderInvoicePreviewJob = {
  id: string;
  description: string;
  quantity: number;
  amount: number;
};

export type OrderInvoicePreview = {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  customerId: string;
  customerName: string;
  paymentTermsDays: number | null;
  jobs: OrderInvoicePreviewJob[];
  existingInvoice: { id: string; number: string; status: InvoiceStatus } | null;
};

export type PaymentListParams = {
  q?: string;
  method?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type PaymentListResult = {
  items: PaymentListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type CustomerAccountInvoice = {
  id: string;
  number: string;
  issueDate: string;
  dueDate: string;
  total: number;
  paid: number;
  remaining: number;
  status: InvoiceStatus;
  isOverdue: boolean;
  daysOverdue: number;
};

export type CustomerAccount = {
  customer: {
    id: string;
    name: string;
    type: string;
    mobile: string | null;
    phone: string | null;
    paymentTermsDays: number | null;
    isActive: boolean;
  };
  currency: Currency;
  totalInvoiced: number;
  totalPaid: number;
  balance: number;
  overdueAmount: number;
  notYetDueAmount: number;
  overdueCount: number;
  invoices: CustomerAccountInvoice[];
  payments: PaymentListItem[];
};

export type SalesReportRow = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  total: number;
  paid: number;
  remaining: number;
  daysOverdue: number;
};

export type SalesReport = {
  from: string;
  to: string;
  salesCount: number;
  salesTotal: number;
  collectedCount: number;
  collectedTotal: number;
  byMethod: Array<{ method: PaymentMethod; label: string; count: number; amount: number }>;
  overdueRows: SalesReportRow[];
  overdueCount: number;
  overdueTotal: number;
  currency: Currency;
};

export type InvoicingStats = {
  overdueCount: number;
  overdueTotal: number;
  monthCollected: number;
  totalBalance: number;
  currency: Currency;
};

// ---------- helpers ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function has(
  actor: InvoicingActor,
  permission: "invoicing.view" | "invoicing.manage" | "payments.receive",
): boolean {
  return hasPermission(actor.permissions, permission);
}

function assertManage(actor: InvoicingActor): void {
  if (!has(actor, "invoicing.manage")) throw new AppError("شما به این کار دسترسی ندارید.");
}

function assertReceive(actor: InvoicingActor): void {
  if (!has(actor, "payments.receive")) throw new AppError("شما به این کار دسترسی ندارید.");
}

/** Sum of the active payments that are allocated to an invoice. */
async function activePaid(db: Db, invoiceId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${paymentAllocations.amount}), 0)` })
    .from(paymentAllocations)
    .innerJoin(payments, eq(paymentAllocations.paymentId, payments.id))
    .where(and(eq(paymentAllocations.invoiceId, invoiceId), eq(payments.status, "active")));
  return Number(row?.total ?? 0);
}

/**
 * Recomputes the payment-based status of an invoice from its active payments and
 * writes a history entry when the status changes. Draft and cancelled invoices keep
 * their status. Must run inside the same transaction as the payment change.
 */
async function syncInvoiceStatus(
  db: Db,
  invoiceId: string,
  actor: { id: string; fullName: string },
  note: string | null,
): Promise<InvoiceStatus> {
  const [row] = await db
    .select({ status: invoices.status, total: invoices.total })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!row) throw new AppError("صورتحساب پیدا نشد.");
  const from = row.status as InvoiceStatus;
  if (from === "draft" || from === "cancelled") return from;

  const paid = await activePaid(db, invoiceId);
  const next = deriveInvoiceStatus(row.total, paid, from);
  if (next === from) return from;

  await db
    .update(invoices)
    .set({ status: next, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId));
  await db.insert(invoiceStatusHistory).values({
    invoiceId,
    fromStatus: from,
    toStatus: next,
    note,
    changedBy: actor.id,
    changedByName: actor.fullName,
  });
  return next;
}

async function allocateInvoiceNumber(db: Db, issueDate: string): Promise<string> {
  const year = jalaliYear(issueDate);
  const [row] = await db
    .insert(invoiceCounters)
    .values({ year, lastNumber: 1 })
    .onConflictDoUpdate({
      target: invoiceCounters.year,
      set: { lastNumber: sql`${invoiceCounters.lastNumber} + 1` },
    })
    .returning();
  return `INV-${year}-${String(row.lastNumber).padStart(4, "0")}`;
}

async function getInvoiceRow(db: Db, invoiceId: string): Promise<InvoiceRow | null> {
  const [row] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  return row ?? null;
}

async function assertCustomerExists(db: Db, customerId: string): Promise<{ paymentTermsDays: number | null }> {
  const [row] = await db
    .select({ id: customers.id, paymentTermsDays: customers.paymentTermsDays })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!row) throw new AppError("مشتری انتخاب‌شده پیدا نشد.");
  return { paymentTermsDays: row.paymentTermsDays };
}

function defaultDueDate(issueDate: string, paymentTermsDays: number | null): string {
  return addDaysIso(issueDate, paymentTermsDays ?? 0);
}

/** Checks the optional order / job links. Returns the resolved orderId (job implies its order). */
async function resolveInvoiceLinks(
  db: Db,
  data: { orderId: string | null; jobId: string | null },
  excludeInvoiceId?: string,
): Promise<{ orderId: string | null; jobId: string | null }> {
  let orderId = data.orderId;
  let jobId = data.jobId;

  if (jobId) {
    const [job] = await db
      .select({ id: jobs.id, orderId: jobs.orderId })
      .from(jobs)
      .where(eq(jobs.id, jobId))
      .limit(1);
    if (!job) throw new AppError("کار مرتبط پیدا نشد.");
    if (orderId && job.orderId !== orderId) {
      throw new AppError("کار انتخاب‌شده به سفارش انتخاب‌شده تعلق ندارد.");
    }
    orderId = job.orderId;
  }

  if (orderId) {
    const [order] = await db
      .select({
        id: orders.id,
        status: orders.status,
        cancelledManually: orders.cancelledManually,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!order) throw new AppError("سفارش مرتبط پیدا نشد.");
    if (order.cancelledManually || order.status === "cancelled") {
      throw new AppError("سفارش لغو‌شده قابل صورتحساب نیست.");
    }

    const existingConditions: SQL[] = [eq(invoices.orderId, orderId)];
    if (excludeInvoiceId) existingConditions.push(ne(invoices.id, excludeInvoiceId));
    const [existing] = await db
      .select({ number: invoices.number })
      .from(invoices)
      .where(and(...existingConditions))
      .limit(1);
    if (existing) {
      throw new AppError(`این سفارش قبلاً صورتحساب دارد (${existing.number}).`);
    }
  }

  return { orderId, jobId };
}

// ---------- invoice: options for forms ----------

export async function listCustomerOptions(db: Db): Promise<CustomerOption[]> {
  return db
    .select({
      id: customers.id,
      name: customers.name,
      isActive: customers.isActive,
      paymentTermsDays: customers.paymentTermsDays,
    })
    .from(customers)
    .orderBy(asc(customers.name));
}

export async function listOrderOptions(db: Db): Promise<OrderOption[]> {
  return db
    .select({
      id: orders.id,
      number: orders.number,
      customerId: orders.customerId,
      customerName: customers.name,
    })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .orderBy(desc(orders.orderDate), desc(orders.createdAt));
}

export async function listJobOptions(db: Db): Promise<JobOption[]> {
  const rows = await db
    .select({
      id: jobs.id,
      orderId: jobs.orderId,
      description: jobs.description,
      status: jobs.status,
      amount: jobs.amount,
      quantity: jobs.quantity,
    })
    .from(jobs)
    .orderBy(asc(jobs.orderId), asc(jobs.position));
  return rows.map((row) => ({ ...row, quantity: Number(row.quantity) }));
}

export async function listInvoiceLineOptions(db: Db): Promise<InvoiceLineOption[]> {
  const rows = await db
    .select({
      id: catalogItems.id,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      basePrice: catalogItems.basePrice,
      isActive: catalogItems.isActive,
    })
    .from(catalogItems)
    .orderBy(asc(catalogItems.name), asc(catalogItems.code));
  return rows.map((row) => ({ ...row, unit: row.unit as UnitKey }));
}

// ---------- invoice pricing ----------

type PricedLine = {
  position: number;
  itemId: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  amount: number;
};

type PricedInvoice = { lines: PricedLine[]; totals: InvoiceTotals };

async function priceInvoiceLines(
  db: Db,
  data: ReturnType<typeof validateInvoiceInput>,
  options: { allowInactiveItems: boolean; existingItemIds?: Set<string> },
): Promise<PricedInvoice> {
  const itemIds = [...new Set(data.lines.map((line) => line.itemId).filter((id): id is string => Boolean(id)))];
  const items =
    itemIds.length === 0
      ? []
      : await db
          .select({
            id: catalogItems.id,
            name: catalogItems.name,
            unit: catalogItems.unit,
            isActive: catalogItems.isActive,
          })
          .from(catalogItems)
          .where(inArray(catalogItems.id, itemIds));
  const itemMap = new Map(items.map((item) => [item.id, item]));

  const prepared = data.lines.map((line, index) => {
    const prefix = `سطر ${index + 1}: `;
    let description = line.description;
    let unit = line.unit;

    if (line.itemId) {
      const item = itemMap.get(line.itemId);
      if (!item) throw new AppError(`${prefix}کالای انتخاب‌شده پیدا نشد.`);
      const itemAllowedInactive =
        options.allowInactiveItems || (options.existingItemIds?.has(item.id) ?? false);
      if (!item.isActive && !itemAllowedInactive) {
        throw new AppError(`${prefix}«${item.name}» غیرفعال است و در صورتحساب جدید استفاده نمی‌شود.`);
      }
      if (description === "") description = item.name;
    }

    return {
      position: index,
      itemId: line.itemId,
      description,
      unit,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
    };
  });

  const vat = await getVatConfig(db);
  const taxRate = data.taxRate ?? (vat.enabled ? vat.rate : 0);
  const totals = computeInvoiceTotals({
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

async function insertInvoiceLines(
  tx: Db,
  invoiceId: string,
  lines: PricedLine[],
): Promise<void> {
  await tx.insert(invoiceItems).values(
    lines.map((line) => ({
      invoiceId,
      position: line.position,
      itemId: line.itemId,
      description: line.description,
      unit: line.unit,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      amount: line.amount,
    })),
  );
}

// ---------- invoice: write ----------

/** Creates a manual invoice in status «پیش‌نویس». Amounts are computed here on the server. */
export async function createInvoice(
  db: Db,
  actor: InvoicingActor,
  raw: InvoiceFormRaw,
): Promise<{ id: string; number: string }> {
  assertManage(actor);
  const data = validateInvoiceInput(raw);
  const customer = await assertCustomerExists(db, data.customerId);
  const links = await resolveInvoiceLinks(db, { orderId: data.orderId, jobId: data.jobId });

  const priced = await priceInvoiceLines(db, data, { allowInactiveItems: false });
  const { totals } = priced;
  const currency = await getCurrency(db);
  const dueDate = data.dueDate ?? defaultDueDate(data.issueDate, customer.paymentTermsDays);

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const number = await allocateInvoiceNumber(t, data.issueDate);
    const [created] = await tx
      .insert(invoices)
      .values({
        number,
        customerId: data.customerId,
        orderId: links.orderId,
        jobId: links.jobId,
        issueDate: data.issueDate,
        dueDate,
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
    await insertInvoiceLines(t, created.id, priced.lines);
    await tx.insert(invoiceStatusHistory).values({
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
 * Issues an invoice directly from an order. The lines (the delivered jobs, prefilled
 * with their amounts) come from the caller; the customer and the order come from the
 * order. An order can have only one invoice.
 */
export async function createInvoiceFromOrder(
  db: Db,
  actor: InvoicingActor,
  orderId: string,
  raw: Omit<InvoiceFormRaw, "customerId" | "orderId" | "jobId">,
): Promise<{ id: string; number: string }> {
  assertManage(actor);

  const [order] = await db
    .select({
      id: orders.id,
      number: orders.number,
      customerId: orders.customerId,
      status: orders.status,
      cancelledManually: orders.cancelledManually,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) throw new AppError("سفارش پیدا نشد.");
  if (order.cancelledManually || order.status === "cancelled") {
    throw new AppError("سفارش لغو‌شده قابل صورتحساب نیست.");
  }

  const [existing] = await db
    .select({ number: invoices.number })
    .from(invoices)
    .where(eq(invoices.orderId, orderId))
    .limit(1);
  if (existing) throw new AppError(`این سفارش قبلاً صورتحساب دارد (${existing.number}).`);

  const orderJobs = await db
    .select({ id: jobs.id, status: jobs.status })
    .from(jobs)
    .where(eq(jobs.orderId, orderId));
  const deliveredIds = orderJobs.filter((job) => job.status === "delivered").map((job) => job.id);
  if (deliveredIds.length === 0) {
    throw new AppError("این سفارش هیچ کار تحویل‌شده‌ای برای صورتحساب ندارد.");
  }

  const data = validateInvoiceInput({
    ...raw,
    customerId: order.customerId,
    orderId: order.id,
    jobId: "",
  });
  const customer = await assertCustomerExists(db, order.customerId);
  const priced = await priceInvoiceLines(db, data, { allowInactiveItems: false });
  const { totals } = priced;
  const currency = await getCurrency(db);
  const dueDate = data.dueDate ?? defaultDueDate(data.issueDate, customer.paymentTermsDays);

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const number = await allocateInvoiceNumber(t, data.issueDate);
    const [created] = await tx
      .insert(invoices)
      .values({
        number,
        customerId: order.customerId,
        orderId: order.id,
        jobId: null,
        issueDate: data.issueDate,
        dueDate,
        notes: data.notes,
        status: "issued",
        currency,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        issuedAt: new Date(),
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();
    await insertInvoiceLines(t, created.id, priced.lines);
    await tx.insert(invoiceStatusHistory).values({
      invoiceId: created.id,
      fromStatus: null,
      toStatus: "issued",
      note: `صدور از سفارش ${order.number}`,
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
    return { id: created.id, number: created.number };
  });
}

/** Updates a draft invoice. Issued and cancelled invoices do not change. */
export async function updateInvoice(
  db: Db,
  actor: InvoicingActor,
  invoiceId: string,
  raw: InvoiceFormRaw,
): Promise<{ id: string; number: string }> {
  assertManage(actor);
  const existing = await getInvoiceRow(db, invoiceId);
  if (!existing) throw new AppError("صورتحساب پیدا نشد.");
  if (existing.status !== "draft") {
    throw new AppError("فقط صورتحساب پیش‌نویس قابل ویرایش است.");
  }

  const data = validateInvoiceInput(raw);
  const customer = await assertCustomerExists(db, data.customerId);
  const links = await resolveInvoiceLinks(db, { orderId: data.orderId, jobId: data.jobId }, invoiceId);

  const oldLines = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
  const existingItemIds = new Set(
    oldLines.map((line) => line.itemId).filter((id): id is string => Boolean(id)),
  );
  const priced = await priceInvoiceLines(db, data, { allowInactiveItems: false, existingItemIds });
  const { totals } = priced;
  const dueDate = data.dueDate ?? defaultDueDate(data.issueDate, customer.paymentTermsDays);

  await db.transaction(async (tx) => {
    await tx
      .update(invoices)
      .set({
        customerId: data.customerId,
        orderId: links.orderId,
        jobId: links.jobId,
        issueDate: data.issueDate,
        dueDate,
        notes: data.notes,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxRate: totals.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, invoiceId));
    await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
    await insertInvoiceLines(tx as unknown as Db, invoiceId, priced.lines);
  });

  return { id: invoiceId, number: existing.number };
}

/**
 * Manual status change: draft → issued, draft/issued → cancelled.
 * «بخشی‌پرداخت‌شده» و «پرداخت‌شده» come from the payments and cannot be set by hand.
 * Cancelling is blocked while any active payment is on the invoice.
 */
export async function changeInvoiceStatus(
  db: Db,
  actor: InvoicingActor,
  invoiceId: string,
  rawStatus: string,
  options: { note?: string } = {},
): Promise<InvoiceStatus> {
  assertManage(actor);
  const status = (rawStatus ?? "").trim();
  if (!isInvoiceStatus(status)) throw new AppError("وضعیت انتخاب‌شده معتبر نیست.");

  const existing = await getInvoiceRow(db, invoiceId);
  if (!existing) throw new AppError("صورتحساب پیدا نشد.");

  const from = existing.status as InvoiceStatus;
  if (isDerivedInvoiceStatus(status)) {
    throw new AppError(
      `وضعیت «${invoiceStatusLabel(status)}» از جمع پرداخت‌ها به دست می‌آید و دستی ثبت نمی‌شود.`,
    );
  }
  if (from === status) throw new AppError("وضعیت عوض نشده است.");
  // Cancelling is blocked while any active payment is on the invoice, whatever its status.
  if (status === "cancelled") {
    const paid = await activePaid(db, invoiceId);
    if (paid > 0) {
      throw new AppError("این صورت‌حساب پرداخت دارد. اول پرداخت‌ها را برگشت بزنید.");
    }
  }
  if (!canChangeInvoiceStatus(from, status)) {
    throw new AppError(
      `تغییر وضعیت از «${invoiceStatusLabel(from)}» به «${invoiceStatusLabel(status)}» مجاز نیست.`,
    );
  }

  const note = validateInvoiceStatusNote(options.note);

  if (status === "cancelled") {
    const paid = await activePaid(db, invoiceId);
    if (paid > 0) {
      throw new AppError("این صورتحساب پرداخت دارد. اول پرداخت‌ها را برگشت بزنید.");
    }
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(invoices)
      .set(
        status === "issued"
          ? { status, issuedAt: now, updatedBy: actor.id, updatedAt: now }
          : { status, cancelledAt: now, updatedBy: actor.id, updatedAt: now },
      )
      .where(eq(invoices.id, invoiceId));
    await tx.insert(invoiceStatusHistory).values({
      invoiceId,
      fromStatus: from,
      toStatus: status,
      note,
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
  });

  return status;
}

// ---------- payments ----------

/** Records a payment on an invoice (full or partial) and updates the invoice status. */
export async function recordPayment(
  db: Db,
  actor: InvoicingActor,
  invoiceId: string,
  raw: PaymentFormRaw,
): Promise<{ paymentId: string; invoiceStatus: InvoiceStatus; paid: number; remaining: number }> {
  assertReceive(actor);
  const data = validatePaymentInput(raw, todayIsoDate());

  const existing = await getInvoiceRow(db, invoiceId);
  if (!existing) throw new AppError("صورتحساب پیدا نشد.");
  if (existing.status === "draft") throw new AppError("اول صورتحساب را صادر کنید.");
  if (existing.status === "cancelled") throw new AppError("صورتحساب لغو‌شده پرداخت نمی‌گیرد.");

  const paidBefore = await activePaid(db, invoiceId);
  const remainingBefore = existing.total - paidBefore;
  if (remainingBefore <= 0) throw new AppError("این صورتحساب کامل پرداخت شده است.");
  if (data.amount > remainingBefore) {
    throw new AppError(
      `مبلغ پرداخت بیشتر از مانده صورتحساب (${remainingBefore}) است.`,
    );
  }

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [payment] = await tx
      .insert(payments)
      .values({
        customerId: existing.customerId,
        amount: data.amount,
        paidOn: data.paidOn,
        method: data.method,
        reference: data.reference,
        chequeDueDate: data.chequeDueDate,
        notes: data.notes,
        status: "active",
        receivedBy: actor.id,
        receivedByName: actor.fullName,
      })
      .returning();
    await tx.insert(paymentAllocations).values({
      paymentId: payment.id,
      invoiceId,
      amount: data.amount,
    });

    const methodLabel = paymentMethodLabel(data.method);
    const status = await syncInvoiceStatus(
      t,
      invoiceId,
      actor,
      `ثبت پرداخت ${data.amount} (${methodLabel})`,
    );
    const paid = await activePaid(t, invoiceId);
    return { paymentId: payment.id, invoiceStatus: status, paid, remaining: existing.total - paid };
  });
}

/**
 * Returns a payment (for example a bounced cheque). The payment is kept with
 * status «برگشت‌خورده»; the invoice status is recomputed from the remaining payments.
 */
export async function returnPayment(
  db: Db,
  actor: InvoicingActor,
  paymentId: string,
  raw: ReturnPaymentRaw = {},
): Promise<{ paymentId: string }> {
  if (!has(actor, "payments.receive") && !has(actor, "invoicing.manage")) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }

  const [payment] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  if (!payment) throw new AppError("پرداخت پیدا نشد.");
  if (payment.status === "returned") throw new AppError("این پرداخت قبلاً برگشت خورده است.");

  const data = validateReturnPaymentInput(raw, todayIsoDate(), payment.paidOn);

  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await tx
      .update(payments)
      .set({
        status: "returned",
        returnedOn: data.returnedOn,
        returnNote: data.note,
        returnedByName: actor.fullName,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, paymentId));

    const allocations = await tx
      .select({ invoiceId: paymentAllocations.invoiceId })
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, paymentId));
    const invoiceIds = [...new Set(allocations.map((row) => row.invoiceId))];
    const methodLabel = paymentMethodLabel(payment.method);
    for (const invoiceId of invoiceIds) {
      const note = `برگشت پرداخت ${payment.amount} (${methodLabel})${data.note ? ` — ${data.note}` : ""}`;
      await syncInvoiceStatus(t, invoiceId, actor, note.slice(0, 300));
    }
  });

  return { paymentId };
}

// ---------- payments: read ----------

async function loadAllocations(
  db: Db,
  paymentIds: string[],
): Promise<Map<string, PaymentAllocationInfo[]>> {
  const map = new Map<string, PaymentAllocationInfo[]>();
  if (paymentIds.length === 0) return map;
  const rows = await db
    .select({
      paymentId: paymentAllocations.paymentId,
      invoiceId: paymentAllocations.invoiceId,
      invoiceNumber: invoices.number,
      amount: paymentAllocations.amount,
    })
    .from(paymentAllocations)
    .innerJoin(invoices, eq(paymentAllocations.invoiceId, invoices.id))
    .where(inArray(paymentAllocations.paymentId, paymentIds));
  for (const row of rows) {
    const list = map.get(row.paymentId) ?? [];
    list.push({ invoiceId: row.invoiceId, invoiceNumber: row.invoiceNumber, amount: row.amount });
    map.set(row.paymentId, list);
  }
  return map;
}

type PaymentSelectRow = Omit<PaymentRow, "receivedBy" | "updatedAt"> & { customerName: string };

function mapPayment(row: PaymentSelectRow, allocations: PaymentAllocationInfo[]): PaymentListItem {
  return {
    id: row.id,
    customerId: row.customerId,
    customerName: row.customerName,
    amount: row.amount,
    paidOn: row.paidOn,
    method: row.method as PaymentMethod,
    reference: row.reference,
    chequeDueDate: row.chequeDueDate,
    notes: row.notes,
    status: row.status === "returned" ? "returned" : "active",
    returnedOn: row.returnedOn,
    returnNote: row.returnNote,
    returnedByName: row.returnedByName,
    receivedByName: row.receivedByName,
    createdAt: row.createdAt,
    allocations,
  };
}

export async function listPayments(
  db: Db,
  params: PaymentListParams = {},
): Promise<PaymentListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];
  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needles = [...new Set([q, toLatinDigits(q)])].map((text) => `%${escapeLike(text)}%`);
    const parts = needles.flatMap((needle) => [
      ilike(customers.name, needle),
      ilike(payments.reference, needle),
      ilike(payments.notes, needle),
      sql`exists (select 1 from ${paymentAllocations} pa join ${invoices} i on i.id = pa.invoice_id where pa.payment_id = ${payments.id} and i.number ilike ${needle})`,
    ]);
    conditions.push(or(...parts)!);
  }
  if (params.method && isPaymentMethod(params.method)) {
    conditions.push(eq(payments.method, params.method));
  }
  if (params.status === "active" || params.status === "returned") {
    conditions.push(eq(payments.status, params.status));
  }
  if (params.from && isIsoDate(params.from)) conditions.push(gte(payments.paidOn, params.from));
  if (params.to && isIsoDate(params.to)) conditions.push(lte(payments.paidOn, params.to));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ n: count() })
    .from(payments)
    .innerJoin(customers, eq(payments.customerId, customers.id))
    .where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: payments.id,
      customerId: payments.customerId,
      customerName: customers.name,
      amount: payments.amount,
      paidOn: payments.paidOn,
      method: payments.method,
      reference: payments.reference,
      chequeDueDate: payments.chequeDueDate,
      notes: payments.notes,
      status: payments.status,
      returnedOn: payments.returnedOn,
      returnNote: payments.returnNote,
      returnedByName: payments.returnedByName,
      receivedBy: payments.receivedBy,
      receivedByName: payments.receivedByName,
      createdAt: payments.createdAt,
      updatedAt: payments.updatedAt,
    })
    .from(payments)
    .innerJoin(customers, eq(payments.customerId, customers.id))
    .where(where)
    .orderBy(desc(payments.paidOn), desc(payments.createdAt), desc(payments.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const allocations = await loadAllocations(db, rows.map((row) => row.id));

  return {
    items: rows.map((row) => mapPayment(row, allocations.get(row.id) ?? [])),
    total,
    page,
    pageSize,
    totalPages,
  };
}

// ---------- invoice: read ----------

async function paidByInvoice(db: Db, invoiceIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (invoiceIds.length === 0) return map;
  const rows = await db
    .select({
      invoiceId: paymentAllocations.invoiceId,
      total: sql<string>`coalesce(sum(${paymentAllocations.amount}), 0)`,
    })
    .from(paymentAllocations)
    .innerJoin(payments, eq(paymentAllocations.paymentId, payments.id))
    .where(and(inArray(paymentAllocations.invoiceId, invoiceIds), eq(payments.status, "active")))
    .groupBy(paymentAllocations.invoiceId);
  for (const row of rows) map.set(row.invoiceId, Number(row.total ?? 0));
  return map;
}

function overdueInfo(dueDate: string, remaining: number, today: string): { isOverdue: boolean; daysOverdue: number } {
  if (remaining <= 0 || dueDate >= today) return { isOverdue: false, daysOverdue: 0 };
  return { isOverdue: true, daysOverdue: daysBetweenIso(dueDate, today) };
}

export async function listInvoices(
  db: Db,
  params: InvoiceListParams = {},
): Promise<InvoiceListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];
  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needles = [...new Set([q, toLatinDigits(q)])].map((text) => `%${escapeLike(text)}%`);
    const parts = needles.flatMap((needle) => [
      ilike(invoices.number, needle),
      ilike(customers.name, needle),
    ]);
    conditions.push(or(...parts)!);
  }
  if (params.status && isInvoiceStatus(params.status)) {
    conditions.push(eq(invoices.status, params.status));
  }
  if (params.from && isIsoDate(params.from)) conditions.push(gte(invoices.issueDate, params.from));
  if (params.to && isIsoDate(params.to)) conditions.push(lte(invoices.issueDate, params.to));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ n: count() })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      customerId: invoices.customerId,
      customerName: customers.name,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      status: invoices.status,
      total: invoices.total,
      currency: invoices.currency,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .where(where)
    .orderBy(desc(invoices.issueDate), desc(invoices.createdAt), desc(invoices.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const paidMap = await paidByInvoice(db, rows.map((row) => row.id));
  const today = todayIsoDate();

  return {
    items: rows.map((row) => {
      const status = row.status as InvoiceStatus;
      const paid = paidMap.get(row.id) ?? 0;
      const remaining = status === "cancelled" || status === "draft" ? 0 : Math.max(0, row.total - paid);
      const { isOverdue, daysOverdue } = overdueInfo(row.dueDate, remaining, today);
      return {
        ...row,
        status,
        paid,
        remaining,
        isOverdue,
        daysOverdue,
      };
    }),
    total,
    page,
    pageSize,
    totalPages,
  };
}

/** The invoice of an order (if any). Used on the order page. */
export async function getInvoiceByOrderId(
  db: Db,
  orderId: string,
): Promise<{ id: string; number: string; status: InvoiceStatus } | null> {
  const [row] = await db
    .select({ id: invoices.id, number: invoices.number, status: invoices.status })
    .from(invoices)
    .where(eq(invoices.orderId, orderId))
    .limit(1);
  return row ? { ...row, status: row.status as InvoiceStatus } : null;
}

export async function getOrderInvoicePreview(
  db: Db,
  orderId: string,
): Promise<OrderInvoicePreview | null> {
  const [row] = await db
    .select({
      id: orders.id,
      number: orders.number,
      status: orders.status,
      customerId: orders.customerId,
      customerName: customers.name,
      paymentTermsDays: customers.paymentTermsDays,
    })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!row) return null;

  const jobRows = await db
    .select({
      id: jobs.id,
      description: jobs.description,
      quantity: jobs.quantity,
      amount: jobs.amount,
      status: jobs.status,
    })
    .from(jobs)
    .where(eq(jobs.orderId, orderId))
    .orderBy(asc(jobs.position), asc(jobs.id));

  // A delivered order is invoiced with all its non-cancelled jobs;
  // an open order is invoiced with the jobs that are delivered.
  const invoiceJobs = jobRows
    .filter((job) => {
      if (job.status === "cancelled") return false;
      if (row.status === "delivered") return true;
      return job.status === "delivered";
    })
    .map((job) => ({
      id: job.id,
      description: job.description,
      quantity: Number(job.quantity),
      amount: job.amount,
    }));

  const existingInvoice = await getInvoiceByOrderId(db, orderId);

  return {
    orderId: row.id,
    orderNumber: row.number,
    orderStatus: row.status,
    customerId: row.customerId,
    customerName: row.customerName,
    paymentTermsDays: row.paymentTermsDays,
    jobs: invoiceJobs,
    existingInvoice,
  };
}

export async function getInvoice(db: Db, invoiceId: string): Promise<InvoiceDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");
  const [row] = await db
    .select({
      invoice: invoices,
      customerName: customers.name,
      customerType: customers.type,
      customerEconomicCode: customers.economicCode,
      customerPhone: customers.phone,
      customerMobile: customers.mobile,
      customerCity: customers.city,
      customerAddress: customers.address,
      orderNumber: orders.number,
      jobDescription: jobs.description,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(orders, eq(invoices.orderId, orders.id))
    .leftJoin(jobs, eq(invoices.jobId, jobs.id))
    .leftJoin(creator, eq(invoices.createdBy, creator.id))
    .leftJoin(updater, eq(invoices.updatedBy, updater.id))
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!row) return null;

  const invoice = row.invoice;

  const lineRows = await db
    .select({
      line: invoiceItems,
      itemCode: catalogItems.code,
      itemName: catalogItems.name,
    })
    .from(invoiceItems)
    .leftJoin(catalogItems, eq(invoiceItems.itemId, catalogItems.id))
    .where(eq(invoiceItems.invoiceId, invoiceId))
    .orderBy(asc(invoiceItems.position), asc(invoiceItems.id));

  const history = await db
    .select({
      id: invoiceStatusHistory.id,
      fromStatus: invoiceStatusHistory.fromStatus,
      toStatus: invoiceStatusHistory.toStatus,
      note: invoiceStatusHistory.note,
      changedByName: invoiceStatusHistory.changedByName,
      changedAt: invoiceStatusHistory.changedAt,
    })
    .from(invoiceStatusHistory)
    .where(eq(invoiceStatusHistory.invoiceId, invoiceId))
    .orderBy(desc(invoiceStatusHistory.changedAt), desc(invoiceStatusHistory.id));

  const paymentRows = await db
    .select({
      payment: payments,
      receivedByName: payments.receivedByName,
    })
    .from(payments)
    .innerJoin(paymentAllocations, eq(paymentAllocations.paymentId, payments.id))
    .where(eq(paymentAllocations.invoiceId, invoiceId))
    .orderBy(desc(payments.paidOn), desc(payments.createdAt))
    .then(async (rows) => {
      const allocations = await loadAllocations(db, rows.map((r) => r.payment.id));
      const seen = new Set<string>();
      const list: PaymentListItem[] = [];
      for (const entry of rows) {
        if (seen.has(entry.payment.id)) continue;
        seen.add(entry.payment.id);
        list.push(
          mapPayment(
            { ...entry.payment, customerName: row.customerName },
            allocations.get(entry.payment.id) ?? [],
          ),
        );
      }
      return list;
    });

  const paid = await activePaid(db, invoiceId);
  const status = invoice.status as InvoiceStatus;
  const remaining = status === "draft" || status === "cancelled" ? 0 : Math.max(0, invoice.total - paid);
  const { isOverdue, daysOverdue } = overdueInfo(invoice.dueDate, remaining, todayIsoDate());

  return {
    id: invoice.id,
    number: invoice.number,
    customerId: invoice.customerId,
    customerName: row.customerName,
    customerCode: null,
    customerType: row.customerType,
    customerEconomicCode: row.customerEconomicCode,
    customerPhone: row.customerPhone,
    customerMobile: row.customerMobile,
    customerCity: row.customerCity,
    customerAddress: row.customerAddress,
    orderId: invoice.orderId,
    orderNumber: row.orderNumber,
    jobId: invoice.jobId,
    jobDescription: row.jobDescription,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    notes: invoice.notes,
    status,
    currency: invoice.currency,
    subtotal: invoice.subtotal,
    discountAmount: invoice.discountAmount,
    taxRate: Number(invoice.taxRate),
    taxAmount: invoice.taxAmount,
    total: invoice.total,
    paid,
    remaining,
    isOverdue,
    daysOverdue,
    issuedAt: invoice.issuedAt,
    cancelledAt: invoice.cancelledAt,
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    lines: lineRows.map(({ line, itemCode, itemName }) => ({
      id: line.id,
      position: line.position,
      itemId: line.itemId,
      itemCode,
      itemName,
      description: line.description,
      unit: line.unit,
      quantity: Number(line.quantity),
      unitPrice: line.unitPrice,
      discountPercent: Number(line.discountPercent),
      amount: line.amount,
    })),
    history,
    payments: paymentRows,
  };
}

// ---------- customer account ----------

export async function getCustomerAccount(
  db: Db,
  customerId: string,
  params: { from?: string; to?: string } = {},
): Promise<CustomerAccount | null> {
  const [customer] = await db
    .select({
      id: customers.id,
      name: customers.name,
      type: customers.type,
      mobile: customers.mobile,
      phone: customers.phone,
      paymentTermsDays: customers.paymentTermsDays,
      isActive: customers.isActive,
    })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!customer) return null;

  const currency = await getCurrency(db);
  const today = todayIsoDate();
  const from = params.from && isIsoDate(params.from) ? params.from : "";
  const to = params.to && isIsoDate(params.to) ? params.to : "";

  const invoiceRows = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      total: invoices.total,
      status: invoices.status,
    })
    .from(invoices)
    .where(and(eq(invoices.customerId, customerId), inArray(invoices.status, ISSUED_STATUSES)))
    .orderBy(desc(invoices.issueDate), desc(invoices.createdAt));

  const paidMap = await paidByInvoice(db, invoiceRows.map((row) => row.id));

  const allInvoices: CustomerAccountInvoice[] = invoiceRows.map((row) => {
    const paid = paidMap.get(row.id) ?? 0;
    const remaining = Math.max(0, row.total - paid);
    const { isOverdue, daysOverdue } = overdueInfo(row.dueDate, remaining, today);
    return {
      id: row.id,
      number: row.number,
      issueDate: row.issueDate,
      dueDate: row.dueDate,
      total: row.total,
      paid,
      remaining,
      status: row.status as InvoiceStatus,
      isOverdue,
      daysOverdue,
    };
  });

  const totalInvoiced = allInvoices.reduce((sum, row) => sum + row.total, 0);
  const totalPaid = allInvoices.reduce((sum, row) => sum + row.paid, 0);
  const balance = totalInvoiced - totalPaid;
  const overdueAmount = allInvoices
    .filter((row) => row.isOverdue)
    .reduce((sum, row) => sum + row.remaining, 0);
  const overdueCount = allInvoices.filter((row) => row.isOverdue).length;

  const filteredInvoices = allInvoices.filter(
    (row) => (!from || row.issueDate >= from) && (!to || row.issueDate <= to),
  );

  const paymentConditions: SQL[] = [eq(payments.customerId, customerId)];
  if (from) paymentConditions.push(gte(payments.paidOn, from));
  if (to) paymentConditions.push(lte(payments.paidOn, to));
  const paymentRows = await db
    .select({
      id: payments.id,
      customerId: payments.customerId,
      amount: payments.amount,
      paidOn: payments.paidOn,
      method: payments.method,
      reference: payments.reference,
      chequeDueDate: payments.chequeDueDate,
      notes: payments.notes,
      status: payments.status,
      returnedOn: payments.returnedOn,
      returnNote: payments.returnNote,
      returnedByName: payments.returnedByName,
      receivedByName: payments.receivedByName,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(and(...paymentConditions))
    .orderBy(desc(payments.paidOn), desc(payments.createdAt));
  const allocations = await loadAllocations(db, paymentRows.map((row) => row.id));

  return {
    customer,
    currency,
    totalInvoiced,
    totalPaid,
    balance,
    overdueAmount,
    notYetDueAmount: balance - overdueAmount,
    overdueCount,
    invoices: filteredInvoices,
    payments: paymentRows.map((row) =>
      mapPayment({ ...row, customerName: customer.name }, allocations.get(row.id) ?? []),
    ),
  };
}

// ---------- reports & stats ----------

export async function getSalesReport(
  db: Db,
  params: { from?: string; to?: string } = {},
): Promise<SalesReport> {
  const today = todayIsoDate();
  const from = params.from && isIsoDate(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && isIsoDate(params.to) ? params.to : today;
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");

  const currency = await getCurrency(db);

  const [[salesRow], [collectedRow], methodRows, overdueInvoiceRows] = await Promise.all([
    db
      .select({ n: count(), total: sql<string>`coalesce(sum(${invoices.total}), 0)` })
      .from(invoices)
      .where(
        and(
          inArray(invoices.status, ISSUED_STATUSES),
          gte(invoices.issueDate, from),
          lte(invoices.issueDate, to),
        ),
      ),
    db
      .select({ n: count(), total: sql<string>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(and(eq(payments.status, "active"), gte(payments.paidOn, from), lte(payments.paidOn, to))),
    db
      .select({
        method: payments.method,
        n: count(),
        total: sql<string>`coalesce(sum(${payments.amount}), 0)`,
      })
      .from(payments)
      .where(and(eq(payments.status, "active"), gte(payments.paidOn, from), lte(payments.paidOn, to)))
      .groupBy(payments.method),
    db
      .select({
        id: invoices.id,
        number: invoices.number,
        customerId: invoices.customerId,
        customerName: customers.name,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        total: invoices.total,
        status: invoices.status,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(and(inArray(invoices.status, ISSUED_STATUSES), lte(invoices.dueDate, today))),
  ]);

  const paidMap = await paidByInvoice(db, overdueInvoiceRows.map((row) => row.id));
  const overdueRows: SalesReportRow[] = overdueInvoiceRows
    .map((row) => {
      const paid = paidMap.get(row.id) ?? 0;
      const remaining = Math.max(0, row.total - paid);
      return {
        id: row.id,
        number: row.number,
        customerId: row.customerId,
        customerName: row.customerName,
        issueDate: row.issueDate,
        dueDate: row.dueDate,
        total: row.total,
        paid,
        remaining,
        daysOverdue: remaining > 0 ? daysBetweenIso(row.dueDate, today) : 0,
      };
    })
    .filter((row) => row.remaining > 0 && row.daysOverdue > 0)
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.remaining - a.remaining);

  const methodKeys = ["cash", "card", "transfer", "cheque"] as PaymentMethod[];
  const byMethod = methodKeys.map((method) => {
    const found = methodRows.find((row) => row.method === method);
    return {
      method,
      label: paymentMethodLabel(method),
      count: Number(found?.n ?? 0),
      amount: Number(found?.total ?? 0),
    };
  });

  return {
    from,
    to,
    salesCount: Number(salesRow?.n ?? 0),
    salesTotal: Number(salesRow?.total ?? 0),
    collectedCount: Number(collectedRow?.n ?? 0),
    collectedTotal: Number(collectedRow?.total ?? 0),
    byMethod,
    overdueRows,
    overdueCount: overdueRows.length,
    overdueTotal: overdueRows.reduce((sum, row) => sum + row.remaining, 0),
    currency,
  };
}

export async function getInvoicingStats(db: Db): Promise<InvoicingStats> {
  const today = todayIsoDate();
  const monthStart = jalaliMonthStart(today);
  const currency = await getCurrency(db);

  const [invoiceRows, [monthRow]] = await Promise.all([
    db
      .select({
        id: invoices.id,
        dueDate: invoices.dueDate,
        total: invoices.total,
        status: invoices.status,
      })
      .from(invoices)
      .where(inArray(invoices.status, ISSUED_STATUSES)),
    db
      .select({ total: sql<string>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(
        and(
          eq(payments.status, "active"),
          gte(payments.paidOn, monthStart),
          lte(payments.paidOn, today),
        ),
      ),
  ]);

  const paidMap = await paidByInvoice(db, invoiceRows.map((row) => row.id));
  let totalBalance = 0;
  let overdueTotal = 0;
  let overdueCount = 0;
  for (const row of invoiceRows) {
    const remaining = Math.max(0, row.total - (paidMap.get(row.id) ?? 0));
    totalBalance += remaining;
    if (remaining > 0 && row.dueDate < today) {
      overdueTotal += remaining;
      overdueCount += 1;
    }
  }

  return {
    overdueCount,
    overdueTotal,
    monthCollected: Number(monthRow?.total ?? 0),
    totalBalance,
    currency,
  };
}

/** Text helper for pages: «۱۰۰ برگ». */
export function invoiceQuantityLabel(quantity: number, unit: string): string {
  const formatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });
  return `${formatter.format(quantity)} ${unitLabel(unit)}`;
}

// ---------- cheques and debts ----------

/** Days before the due date in which a cheque counts as «due soon». */
export const CHEQUE_DUE_SOON_DAYS = 7;

export type ChequeBucket = "overdue" | "due_soon" | "upcoming";

export type ChequeRow = {
  id: string;
  customerId: string;
  customerName: string;
  mobile: string | null;
  amount: number;
  /** Cheque number (the reference of the payment). */
  reference: string | null;
  chequeDueDate: string;
  paidOn: string;
  bucket: ChequeBucket;
  /** Negative = days past the due date. */
  daysUntilDue: number;
  invoiceNumbers: string[];
  notes: string | null;
  receivedByName: string | null;
};

export type ChequesAndDebts = {
  today: string;
  cheques: ChequeRow[];
  totals: {
    overdueAmount: number;
    dueSoonAmount: number;
    upcomingAmount: number;
    overdueCount: number;
    dueSoonCount: number;
  };
  overdueInvoices: SalesReportRow[];
  overdueInvoiceTotal: number;
  currency: Currency;
};

export function chequeBucketLabel(bucket: ChequeBucket): string {
  if (bucket === "overdue") return "سررسید گذشته";
  if (bucket === "due_soon") return "نزدیک سررسید";
  return "آینده";
}

/** Active cheques of customers with their due date bucket, plus overdue invoices. */
export async function getChequesAndDebts(
  db: Db,
  today: string = todayIsoDate(),
): Promise<ChequesAndDebts> {
  const currency = await getCurrency(db);
  const rows = await db
    .select({
      id: payments.id,
      customerId: payments.customerId,
      customerName: customers.name,
      mobile: customers.mobile,
      amount: payments.amount,
      reference: payments.reference,
      chequeDueDate: payments.chequeDueDate,
      paidOn: payments.paidOn,
      notes: payments.notes,
      receivedByName: payments.receivedByName,
    })
    .from(payments)
    .innerJoin(customers, eq(payments.customerId, customers.id))
    .where(
      and(
        eq(payments.method, "cheque"),
        eq(payments.status, "active"),
        isNotNull(payments.chequeDueDate),
      ),
    )
    .orderBy(asc(payments.chequeDueDate), asc(payments.createdAt));

  const ids = rows.map((row) => row.id);
  const allocationRows = ids.length > 0
    ? await db
        .select({
          paymentId: paymentAllocations.paymentId,
          invoiceNumber: invoices.number,
        })
        .from(paymentAllocations)
        .innerJoin(invoices, eq(paymentAllocations.invoiceId, invoices.id))
        .where(inArray(paymentAllocations.paymentId, ids))
    : [];
  const invoiceNumbersByPayment = new Map<string, string[]>();
  for (const row of allocationRows) {
    const list = invoiceNumbersByPayment.get(row.paymentId) ?? [];
    if (!list.includes(row.invoiceNumber)) list.push(row.invoiceNumber);
    invoiceNumbersByPayment.set(row.paymentId, list);
  }

  const cheques: ChequeRow[] = rows.map((row) => {
    const dueDate = row.chequeDueDate as string;
    const daysUntilDue = daysBetweenIso(today, dueDate);
    const bucket: ChequeBucket =
      daysUntilDue < 0 ? "overdue" : daysUntilDue <= CHEQUE_DUE_SOON_DAYS ? "due_soon" : "upcoming";
    return {
      id: row.id,
      customerId: row.customerId,
      customerName: row.customerName,
      mobile: row.mobile,
      amount: Number(row.amount),
      reference: row.reference,
      chequeDueDate: dueDate,
      paidOn: row.paidOn,
      bucket,
      daysUntilDue,
      invoiceNumbers: invoiceNumbersByPayment.get(row.id) ?? [],
      notes: row.notes,
      receivedByName: row.receivedByName,
    };
  });

  const overdueCheques = cheques.filter((cheque) => cheque.bucket === "overdue");
  const dueSoonCheques = cheques.filter((cheque) => cheque.bucket === "due_soon");
  const upcomingCheques = cheques.filter((cheque) => cheque.bucket === "upcoming");
  const sum = (list: ChequeRow[]) => list.reduce((total, cheque) => total + cheque.amount, 0);

  const sales = await getSalesReport(db, { from: today, to: today });

  return {
    today,
    cheques,
    totals: {
      overdueAmount: sum(overdueCheques),
      dueSoonAmount: sum(dueSoonCheques),
      upcomingAmount: sum(upcomingCheques),
      overdueCount: overdueCheques.length,
      dueSoonCount: dueSoonCheques.length,
    },
    overdueInvoices: sales.overdueRows,
    overdueInvoiceTotal: sales.overdueTotal,
    currency,
  };
}

export { paymentStatusLabel };
export type { InvoiceItemRow };
