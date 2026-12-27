import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  lte,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import type { Db } from "@/db/client";
import { toCsv } from "@/lib/csv";
import { jalaliMonthStart, todayIsoDate } from "@/lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { unitLabel, type UnitKey } from "../catalog/validation";
import { catalogItems } from "../catalog/schema";
import { customers } from "../customers/schema";
import { inventoryTransactions } from "../inventory/schema";
import { invoiceItems, invoices, paymentAllocations, payments } from "../invoicing/schema";
import * as invoicingSvc from "../invoicing/service";
import { jobStatusLabel } from "../orders/status";
import { jobs, orders } from "../orders/schema";
import { jobStages, productionStations } from "../production/schema";
import { tehranDayRange } from "../production/schedule";
import { purchaseInvoiceItems, purchaseInvoices } from "../purchasing/schema";
import * as purchasingSvc from "../purchasing/service";
import { getCurrency, currencyLabel, type Currency } from "../settings/service";
import { users } from "../auth/schema";
import { daysBetweenIso } from "../invoicing/format";

export type ReportsActor = { id: string; fullName: string; permissions: readonly string[] };

const ISSUED_STATUSES = ["issued", "partially_paid", "paid"] as const;

function assertReports(actor: ReportsActor, extra?: "invoicing.view"): void {
  if (!hasPermission(actor.permissions, "reports.view")) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }
  if (extra && !hasPermission(actor.permissions, extra)) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }
}

/** True when the actor may see money reports (sales, profit, customer balances). */
export function canSeeMoneyReports(actor: { permissions: readonly string[] }): boolean {
  return (
    hasPermission(actor.permissions, "reports.view") &&
    hasPermission(actor.permissions, "invoicing.view")
  );
}

function cleanRange(params: { from?: string; to?: string }): { from: string; to: string } {
  const today = todayIsoDate();
  const from = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : today;
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");
  return { from, to };
}

function toLatinNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Paid amount per invoice from active payments only. */
async function paidByInvoice(db: Db, invoiceIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (invoiceIds.length === 0) return map;
  const rows = await db
    .select({
      invoiceId: paymentAllocations.invoiceId,
      paid: sql<string>`coalesce(sum(${paymentAllocations.amount}), 0)`,
    })
    .from(paymentAllocations)
    .innerJoin(payments, eq(paymentAllocations.paymentId, payments.id))
    .where(and(inArray(paymentAllocations.invoiceId, invoiceIds), eq(payments.status, "active")))
    .groupBy(paymentAllocations.invoiceId);
  for (const row of rows) map.set(row.invoiceId, toLatinNumber(row.paid));
  return map;
}

// ---------- 1) approximate gross profit ----------

export type GrossProfitRow = {
  invoiceId: string;
  number: string;
  customerName: string;
  issueDate: string;
  total: number;
  cost: number;
  profit: number;
  marginPercent: number | null;
  /** «بدون بهای خرید» when at least one line had no purchase price. */
  note: string | null;
};

export type GrossProfitReport = {
  from: string;
  to: string;
  currency: Currency;
  rows: GrossProfitRow[];
  totals: { total: number; cost: number; profit: number };
  withoutCostCount: number;
};

export const NO_COST_NOTE = "بدون بهای خرید";

/**
 * Per issued invoice: invoice total minus the cost of its lines.
 * Cost of a line: unit price of the latest purchase invoice line of that item (net of its line
 * discount); if none, the catalog purchase/base price; if neither, zero and the note «بدون بهای خرید».
 */
export async function getGrossProfitReport(
  db: Db,
  actor: ReportsActor,
  params: { from?: string; to?: string } = {},
): Promise<GrossProfitReport> {
  assertReports(actor, "invoicing.view");
  const { from, to } = cleanRange(params);
  const currency = await getCurrency(db);

  const invoiceRows = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      customerName: customers.name,
      issueDate: invoices.issueDate,
      total: invoices.total,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .where(
      and(
        inArray(invoices.status, [...ISSUED_STATUSES]),
        gte(invoices.issueDate, from),
        lte(invoices.issueDate, to),
      ),
    )
    .orderBy(desc(invoices.issueDate), desc(invoices.number));

  const ids = invoiceRows.map((row) => row.id);
  const lineRows =
    ids.length === 0
      ? []
      : await db
          .select({
            invoiceId: invoiceItems.invoiceId,
            itemId: invoiceItems.itemId,
            quantity: invoiceItems.quantity,
          })
          .from(invoiceItems)
          .where(inArray(invoiceItems.invoiceId, ids));

  const itemIds = [...new Set(lineRows.map((line) => line.itemId).filter((id): id is string => Boolean(id)))];
  const basePriceMap = new Map<string, number>();
  if (itemIds.length > 0) {
    const itemRows = await db
      .select({ id: catalogItems.id, basePrice: catalogItems.basePrice })
      .from(catalogItems)
      .where(inArray(catalogItems.id, itemIds));
    for (const row of itemRows) basePriceMap.set(row.id, row.basePrice);
  }

  // Latest purchase invoice line per item (cancelled invoices are ignored).
  const purchaseCostMap = new Map<string, number>();
  if (itemIds.length > 0) {
    const purchaseRows = await db
      .select({
        itemId: purchaseInvoiceItems.itemId,
        unitPrice: purchaseInvoiceItems.unitPrice,
        discountPercent: purchaseInvoiceItems.discountPercent,
      })
      .from(purchaseInvoiceItems)
      .innerJoin(purchaseInvoices, eq(purchaseInvoiceItems.invoiceId, purchaseInvoices.id))
      .where(
        and(
          ne(purchaseInvoices.status, "cancelled"),
          inArray(purchaseInvoiceItems.itemId, itemIds),
        ),
      )
      .orderBy(
        desc(purchaseInvoices.invoiceDate),
        desc(purchaseInvoices.createdAt),
        desc(purchaseInvoiceItems.position),
      );
    for (const row of purchaseRows) {
      if (purchaseCostMap.has(row.itemId)) continue;
      const net = row.unitPrice * (1 - toLatinNumber(row.discountPercent) / 100);
      purchaseCostMap.set(row.itemId, Math.round(net));
    }
  }

  const rows: GrossProfitRow[] = invoiceRows.map((invoice) => {
    let cost = 0;
    let missing = false;
    for (const line of lineRows) {
      if (line.invoiceId !== invoice.id) continue;
      let unitCost = 0;
      if (line.itemId) {
        const purchaseCost = purchaseCostMap.get(line.itemId);
        if (purchaseCost !== undefined) unitCost = purchaseCost;
        else {
          const basePrice = basePriceMap.get(line.itemId) ?? 0;
          if (basePrice > 0) unitCost = basePrice;
          else missing = true;
        }
      } else {
        missing = true;
      }
      cost += Math.round(unitCost * toLatinNumber(line.quantity));
    }
    cost = Math.round(cost);
    const profit = invoice.total - cost;
    return {
      invoiceId: invoice.id,
      number: invoice.number,
      customerName: invoice.customerName,
      issueDate: invoice.issueDate,
      total: invoice.total,
      cost,
      profit,
      marginPercent: invoice.total > 0 ? round2((profit / invoice.total) * 100) : null,
      note: missing ? NO_COST_NOTE : null,
    };
  });

  return {
    from,
    to,
    currency,
    rows,
    totals: {
      total: rows.reduce((sum, row) => sum + row.total, 0),
      cost: rows.reduce((sum, row) => sum + row.cost, 0),
      profit: rows.reduce((sum, row) => sum + row.profit, 0),
    },
    withoutCostCount: rows.filter((row) => row.note !== null).length,
  };
}

export function grossProfitCsv(report: GrossProfitReport): string {
  const unit = currencyLabel(report.currency);
  return toCsv([
    [
      "شماره صورت‌حساب",
      "مشتری",
      "تاریخ صدور",
      "مبلغ صورت‌حساب",
      "بهای تمام‌شده تقریبی",
      "سود ناخالص",
      "حاشیه سود (٪)",
      "یادداشت",
      "واحد پول",
    ],
    ...report.rows.map((row) => [
      row.number,
      row.customerName,
      row.issueDate,
      row.total,
      row.cost,
      row.profit,
      row.marginPercent ?? "",
      row.note ?? "",
      unit,
    ]),
    [
      "جمع کل",
      "",
      `${report.from} تا ${report.to}`,
      report.totals.total,
      report.totals.cost,
      report.totals.profit,
      "",
      report.withoutCostCount > 0 ? `${report.withoutCostCount} صورت‌حساب بدون بهای خرید` : "",
      unit,
    ],
  ]);
}

// ---------- 2) customer performance ----------

export type CustomerPerformanceRow = {
  customerId: string;
  customerName: string;
  orderCount: number;
  invoicedTotal: number;
  balance: number;
  lastOrderDate: string | null;
};

export type CustomerPerformanceReport = {
  from: string;
  to: string;
  currency: Currency;
  rows: CustomerPerformanceRow[];
  totals: { orderCount: number; invoicedTotal: number; balance: number };
};

export async function getCustomerPerformanceReport(
  db: Db,
  actor: ReportsActor,
  params: { from?: string; to?: string } = {},
): Promise<CustomerPerformanceReport> {
  assertReports(actor, "invoicing.view");
  const { from, to } = cleanRange(params);
  const currency = await getCurrency(db);

  const customerRows = await db
    .select({ id: customers.id, name: customers.name })
    .from(customers);
  const nameMap = new Map(customerRows.map((row) => [row.id, row.name]));

  // Orders in the range and the latest order date of each customer (all time).
  const orderRows = await db
    .select({
      customerId: orders.customerId,
      orderDate: orders.orderDate,
    })
    .from(orders);
  const orderCountMap = new Map<string, number>();
  const lastOrderMap = new Map<string, string>();
  for (const row of orderRows) {
    const last = lastOrderMap.get(row.customerId);
    if (!last || row.orderDate > last) lastOrderMap.set(row.customerId, row.orderDate);
    if (row.orderDate >= from && row.orderDate <= to) {
      orderCountMap.set(row.customerId, (orderCountMap.get(row.customerId) ?? 0) + 1);
    }
  }

  // Issued invoices: in-range totals and all-time remaining balance.
  const invoiceRows = await db
    .select({
      id: invoices.id,
      customerId: invoices.customerId,
      issueDate: invoices.issueDate,
      total: invoices.total,
    })
    .from(invoices)
    .where(inArray(invoices.status, [...ISSUED_STATUSES]));
  const paidMap = await paidByInvoice(db, invoiceRows.map((row) => row.id));
  const invoicedMap = new Map<string, number>();
  const balanceMap = new Map<string, number>();
  for (const row of invoiceRows) {
    const remaining = Math.max(0, row.total - (paidMap.get(row.id) ?? 0));
    balanceMap.set(row.customerId, (balanceMap.get(row.customerId) ?? 0) + remaining);
    if (row.issueDate >= from && row.issueDate <= to) {
      invoicedMap.set(row.customerId, (invoicedMap.get(row.customerId) ?? 0) + row.total);
    }
  }

  const customerIds = new Set<string>([
    ...orderCountMap.keys(),
    ...invoicedMap.keys(),
    ...balanceMap.keys(),
  ]);
  const rows: CustomerPerformanceRow[] = [...customerIds]
    .map((customerId) => ({
      customerId,
      customerName: nameMap.get(customerId) ?? "—",
      orderCount: orderCountMap.get(customerId) ?? 0,
      invoicedTotal: invoicedMap.get(customerId) ?? 0,
      balance: balanceMap.get(customerId) ?? 0,
      lastOrderDate: lastOrderMap.get(customerId) ?? null,
    }))
    .sort(
      (a, b) =>
        b.invoicedTotal - a.invoicedTotal ||
        b.orderCount - a.orderCount ||
        a.customerName.localeCompare(b.customerName, "fa"),
    );

  return {
    from,
    to,
    currency,
    rows,
    totals: {
      orderCount: rows.reduce((sum, row) => sum + row.orderCount, 0),
      invoicedTotal: rows.reduce((sum, row) => sum + row.invoicedTotal, 0),
      balance: rows.reduce((sum, row) => sum + row.balance, 0),
    },
  };
}

export function customerPerformanceCsv(report: CustomerPerformanceReport): string {
  const unit = currencyLabel(report.currency);
  return toCsv([
    [
      "مشتری",
      "تعداد سفارش",
      "مبلغ صورت‌حساب",
      "مانده حساب",
      "آخرین سفارش",
      "واحد پول",
    ],
    ...report.rows.map((row) => [
      row.customerName,
      row.orderCount,
      row.invoicedTotal,
      row.balance,
      row.lastOrderDate ?? "",
      unit,
    ]),
    [
      "جمع کل",
      report.totals.orderCount,
      report.totals.invoicedTotal,
      report.totals.balance,
      `${report.from} تا ${report.to}`,
      "",
    ],
  ]);
}

// ---------- 3) station performance ----------

export type StationPerformanceRow = {
  stationId: string;
  stationName: string;
  isActive: boolean;
  /** Distinct jobs that had a completed stage at this station in the range. */
  completedJobs: number;
  completedStages: number;
  /** Average minutes of each completed stage (actual time, or the estimate when no actual time). */
  avgMinutes: number;
  /** Open stages of this station whose planned end has passed. */
  overdueStages: number;
};

export type StationPerformanceReport = {
  from: string;
  to: string;
  rows: StationPerformanceRow[];
  totals: {
    completedStages: number;
    avgMinutes: number;
    overdueStages: number;
  };
};

export async function getStationPerformanceReport(
  db: Db,
  actor: ReportsActor,
  params: { from?: string; to?: string } = {},
): Promise<StationPerformanceReport> {
  assertReports(actor);
  const { from, to } = cleanRange(params);
  const now = new Date();
  const { start } = tehranDayRange(from);
  const { end } = tehranDayRange(to);

  const stations = await db
    .select({
      id: productionStations.id,
      name: productionStations.name,
      isActive: productionStations.isActive,
    })
    .from(productionStations)
    .orderBy(asc(productionStations.name));

  const stageRows = await db
    .select({
      id: jobStages.id,
      jobId: jobStages.jobId,
      stationId: jobStages.stationId,
      status: jobStages.status,
      durationMinutes: jobStages.durationMinutes,
      actualStart: jobStages.actualStart,
      actualEnd: jobStages.actualEnd,
      plannedEnd: jobStages.plannedEnd,
    })
    .from(jobStages);

  const rows: StationPerformanceRow[] = stations.map((station) => {
    const own = stageRows.filter((stage) => stage.stationId === station.id);
    const doneInRange = own.filter(
      (stage) =>
        stage.status === "done" &&
        stage.actualEnd !== null &&
        stage.actualEnd >= start &&
        stage.actualEnd <= end,
    );
    const durations = doneInRange.map((stage) =>
      stage.actualStart && stage.actualEnd
        ? Math.max(1, Math.round((stage.actualEnd.getTime() - stage.actualStart.getTime()) / 60000))
        : stage.durationMinutes,
    );
    const avg =
      durations.length > 0
        ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
        : 0;
    const overdue = own.filter(
      (stage) =>
        stage.status !== "done" && stage.plannedEnd !== null && stage.plannedEnd.getTime() < now.getTime(),
    );
    return {
      stationId: station.id,
      stationName: station.name,
      isActive: station.isActive,
      completedJobs: new Set(doneInRange.map((stage) => stage.jobId)).size,
      completedStages: doneInRange.length,
      avgMinutes: avg,
      overdueStages: overdue.length,
    };
  });

  rows.sort(
    (a, b) =>
      b.completedStages - a.completedStages ||
      b.completedJobs - a.completedJobs ||
      a.stationName.localeCompare(b.stationName, "fa"),
  );

  const totalStages = rows.reduce((sum, row) => sum + row.completedStages, 0);
  const weightedSum = rows.reduce((sum, row) => sum + row.avgMinutes * row.completedStages, 0);
  return {
    from,
    to,
    rows,
    totals: {
      completedStages: totalStages,
      avgMinutes: totalStages > 0 ? Math.round(weightedSum / totalStages) : 0,
      overdueStages: rows.reduce((sum, row) => sum + row.overdueStages, 0),
    },
  };
}

export function stationPerformanceCsv(report: StationPerformanceReport): string {
  return toCsv([
    [
      "ایستگاه",
      "وضعیت",
      "کارهای انجام‌شده",
      "مراحل انجام‌شده",
      "میانگین زمان هر مرحله (دقیقه)",
      "مراحل عقب‌افتاده",
    ],
    ...report.rows.map((row) => [
      row.stationName,
      row.isActive ? "فعال" : "غیرفعال",
      row.completedJobs,
      row.completedStages,
      row.avgMinutes,
      row.overdueStages,
    ]),
    [
      "جمع کل",
      `${report.from} تا ${report.to}`,
      "",
      report.totals.completedStages,
      report.totals.avgMinutes,
      report.totals.overdueStages,
    ],
  ]);
}

// ---------- 4) overdue jobs ----------

export type OverdueJobRow = {
  jobId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  description: string;
  deliveryDate: string;
  daysOverdue: number;
  status: string;
  assigneeName: string | null;
};

export type OverdueJobsReport = {
  asOf: string;
  rows: OverdueJobRow[];
  totalJobs: number;
  totalOrders: number;
};

/** Jobs whose order delivery date has passed and that are not delivered or cancelled. */
export async function getOverdueJobsReport(
  db: Db,
  actor: ReportsActor,
  asOf: string = todayIsoDate(),
): Promise<OverdueJobsReport> {
  assertReports(actor);
  const today = /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : todayIsoDate();

  const rows = await db
    .select({
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      customerName: customers.name,
      description: jobs.description,
      deliveryDate: orders.deliveryDate,
      status: jobs.status,
      assigneeName: users.fullName,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .leftJoin(users, eq(jobs.assigneeId, users.id))
    .where(
      and(
        notInArray(jobs.status, ["delivered", "cancelled"]),
        ne(orders.status, "cancelled"),
        sql`${orders.deliveryDate} < ${today}`,
      ),
    );

  const mapped: OverdueJobRow[] = rows
    .map((row) => ({
      jobId: row.jobId,
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      customerName: row.customerName,
      description: row.description,
      deliveryDate: row.deliveryDate,
      daysOverdue: Math.max(1, daysBetweenIso(row.deliveryDate, today)),
      status: jobStatusLabel(row.status),
      assigneeName: row.assigneeName ?? null,
    }))
    .sort(
      (a, b) =>
        b.daysOverdue - a.daysOverdue ||
        a.orderNumber.localeCompare(b.orderNumber, "fa") ||
        a.description.localeCompare(b.description, "fa"),
    );

  return {
    asOf: today,
    rows: mapped,
    totalJobs: mapped.length,
    totalOrders: new Set(mapped.map((row) => row.orderId)).size,
  };
}

export function overdueJobsCsv(report: OverdueJobsReport): string {
  return toCsv([
    ["شماره سفارش", "مشتری", "شرح کار", "تاریخ تحویل", "روز تأخیر", "وضعیت کار", "مسئول"],
    ...report.rows.map((row) => [
      row.orderNumber,
      row.customerName,
      row.description,
      row.deliveryDate,
      row.daysOverdue,
      row.status,
      row.assigneeName ?? "",
    ]),
    ["جمع کل", `${report.totalJobs} کار از ${report.totalOrders} سفارش`, "", report.asOf, "", "", ""],
  ]);
}

// ---------- 5) consumption / waste ----------

export type ConsumptionRow = {
  itemId: string;
  code: string;
  name: string;
  unit: UnitKey;
  transactionCount: number;
  totalQuantity: number;
};

export type ConsumptionReport = {
  from: string;
  to: string;
  rows: ConsumptionRow[];
  totals: { transactionCount: number; totalQuantity: number };
};

/**
 * Consumption in a range: sum of «خروج» inventory transactions per item.
 * A reversed «خروج» row is not counted.
 */
export async function getConsumptionReport(
  db: Db,
  actor: ReportsActor,
  params: { from?: string; to?: string } = {},
): Promise<ConsumptionReport> {
  assertReports(actor);
  const { from, to } = cleanRange(params);

  const outRows = await db
    .select({
      id: inventoryTransactions.id,
      itemId: inventoryTransactions.itemId,
      code: catalogItems.code,
      name: catalogItems.name,
      unit: catalogItems.unit,
      quantity: inventoryTransactions.quantity,
    })
    .from(inventoryTransactions)
    .innerJoin(catalogItems, eq(inventoryTransactions.itemId, catalogItems.id))
    .where(
      and(
        eq(inventoryTransactions.type, "out"),
        gte(inventoryTransactions.occurredOn, from),
        lte(inventoryTransactions.occurredOn, to),
      ),
    );

  const reversedRows = await db
    .select({ reversalOfId: inventoryTransactions.reversalOfId })
    .from(inventoryTransactions)
    .where(sql`${inventoryTransactions.reversalOfId} is not null`);
  const reversed = new Set(reversedRows.map((row) => row.reversalOfId).filter(Boolean));
  const live = outRows.filter((row) => !reversed.has(row.id));

  const map = new Map<string, ConsumptionRow>();
  for (const row of live) {
    const existing = map.get(row.itemId);
    // Out rows are stored with a negative quantity; consumption is the absolute amount.
    const quantity = Math.abs(toLatinNumber(row.quantity));
    if (existing) {
      existing.transactionCount += 1;
      existing.totalQuantity = Math.round((existing.totalQuantity + quantity) * 1000) / 1000;
    } else {
      map.set(row.itemId, {
        itemId: row.itemId,
        code: row.code,
        name: row.name,
        unit: row.unit as UnitKey,
        transactionCount: 1,
        totalQuantity: Math.round(quantity * 1000) / 1000,
      });
    }
  }

  const rows = [...map.values()].sort(
    (a, b) =>
      b.totalQuantity - a.totalQuantity ||
      a.name.localeCompare(b.name, "fa") ||
      a.code.localeCompare(b.code),
  );

  return {
    from,
    to,
    rows,
    totals: {
      transactionCount: rows.reduce((sum, row) => sum + row.transactionCount, 0),
      totalQuantity: Math.round(rows.reduce((sum, row) => sum + row.totalQuantity, 0) * 1000) / 1000,
    },
  };
}

export function consumptionCsv(report: ConsumptionReport): string {
  return toCsv([
    ["کد کالا", "نام کالا", "واحد", "تعداد گردش خروج", "مجموع مصرف"],
    ...report.rows.map((row) => [
      row.code,
      row.name,
      unitLabel(row.unit),
      row.transactionCount,
      row.totalQuantity,
    ]),
    [
      "جمع کل",
      "",
      `${report.from} تا ${report.to}`,
      report.totals.transactionCount,
      report.totals.totalQuantity,
    ],
  ]);
}

// ---------- CSV of existing reports (linked from the report center) ----------

export function salesCsv(report: Awaited<ReturnType<typeof invoicingSvc.getSalesReport>>): string {
  const rows: Array<Array<string | number | null>> = [
    ["بخش", "شرح", "تعداد / روز", "مبلغ", "واحد پول"],
    ["فروش", "صورت‌حساب‌های صادرشده", report.salesCount, report.salesTotal, currencyLabel(report.currency)],
    ["وصولی", "پرداخت‌های فعال", report.collectedCount, report.collectedTotal, currencyLabel(report.currency)],
    ...report.byMethod.map((item) => [
      "وصولی به تفکیک روش",
      item.label,
      item.count,
      item.amount,
      currencyLabel(report.currency),
    ]),
    ...report.overdueRows.map((row) => [
      "سرسید گذشته",
      `${row.number} — ${row.customerName} (سرسید ${row.dueDate})`,
      row.daysOverdue,
      row.remaining,
      currencyLabel(report.currency),
    ]),
  ];
  return toCsv(rows);
}

export function supplierPurchaseCsv(
  report: Awaited<ReturnType<typeof purchasingSvc.getSupplierPurchaseReport>>,
): string {
  return toCsv([
    ["کد تأمین‌کننده", "نام تأمین‌کننده", "تعداد فاکتور", "جمع مبلغ"],
    ...report.rows.map((row) => [row.supplierCode, row.supplierName, row.invoiceCount, row.totalAmount]),
    ["جمع کل", `${report.from} تا ${report.to}`, report.totalInvoices, report.totalAmount],
  ]);
}

export function itemsToBuyCsv(rows: Awaited<ReturnType<typeof purchasingSvc.getItemsToBuyReport>>): string {
  return toCsv([
    ["کد کالا", "نام کالا", "واحد", "موجودی", "حداقل موجودی", "کمبود", "در راه (سفارش‌شده)", "قیمت پایه"],
    ...rows.map((row) => [
      row.code,
      row.name,
      unitLabel(row.unit),
      row.stock,
      row.minStock,
      row.shortfall,
      row.onOrder,
      row.basePrice,
    ]),
  ]);
}
