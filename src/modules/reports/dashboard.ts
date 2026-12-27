import { and, count, eq, inArray, lt, ne, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { todayIsoDate } from "@/lib/format";
import { hasPermission } from "../auth/permissions";
import {
  getAttendanceTodayStats,
  type AttendanceTodayStats,
} from "../employees/service";
import { getInventoryStats, listStock, type InventoryStats } from "../inventory/service";
import { getInvoicingStats } from "../invoicing/service";
import { jobs, orders } from "../orders/schema";
import { getOrderStats } from "../orders/service";
import { getDailySchedule } from "../production/service";
import { jobStages } from "../production/schema";
import type { StageStatus } from "../production/status";
import { getPurchaseStats } from "../purchasing/service";
import { quotes } from "../quotes/schema";
import { getCurrency, type Currency } from "../settings/service";

export type DashboardUser = { id: string; fullName: string; permissions: readonly string[] };

export type DashboardKeyNumbers = {
  openOrders: number | null;
  overdueJobs: number | null;
  overdueInvoicesCount: number | null;
  overdueInvoicesTotal: number | null;
  monthCollected: number | null;
};

export type DashboardProductionStage = {
  id: string;
  jobId: string;
  orderId: string;
  orderNumber: string;
  jobDescription: string;
  name: string;
  stationName: string;
  status: StageStatus;
  isOverdue: boolean;
};

export type DashboardProduction = {
  date: string;
  /** Today's stages ordered by station. */
  todayStages: DashboardProductionStage[];
  /** Open stages grouped by status. */
  statusCounts: { pending: number; in_progress: number; paused: number };
  overdueStages: number;
  activeJobs: number;
  conflictPairs: number;
};

export type DashboardLowStockItem = {
  itemId: string;
  code: string;
  name: string;
  stock: number;
  minStock: number;
  shortfall: number;
};

export type DashboardInventory = {
  lowStockCount: number;
  trackedItems: number;
  items: DashboardLowStockItem[];
};

export type DashboardData = {
  currency: Currency;
  keyNumbers: DashboardKeyNumbers;
  /** Work blocks of the signed-in user (orders.view). */
  myWork: {
    openOrders: number;
    overdueJobs: number;
    myStationStages: number;
  } | null;
  today: {
    attendance: AttendanceTodayStats | null;
    purchaseAwaiting: number | null;
    quotesAwaiting: number | null;
  };
  /** Money block (invoicing.view). */
  finance: {
    totalBalance: number;
    overdueCount: number;
    overdueTotal: number;
    monthCollected: number;
  } | null;
  production: DashboardProduction | null;
  inventory: DashboardInventory | null;
};

const OPEN_JOB_STATUSES: StageStatus[] = ["pending", "in_progress", "paused"];

async function countQuotesAwaitingApproval(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(quotes)
    .where(eq(quotes.status, "sent"));
  return Number(row?.n ?? 0);
}

async function countMyStageJobs(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(jobStages)
    .where(
      and(
        eq(jobStages.assigneeId, userId),
        inArray(jobStages.status, ["pending", "in_progress", "paused"]),
        sql`exists (select 1 from ${jobs} where ${jobs.id} = ${jobStages.jobId} and ${jobs.status} not in ('delivered', 'cancelled'))`,
      ),
    );
  return Number(row?.n ?? 0);
}

async function getStageStatusCounts(db: Db): Promise<{ pending: number; in_progress: number; paused: number }> {
  const rows = await db
    .select({ status: jobStages.status, n: count() })
    .from(jobStages)
    .where(inArray(jobStages.status, OPEN_JOB_STATUSES))
    .groupBy(jobStages.status);
  const pick = (status: StageStatus) => Number(rows.find((row) => row.status === status)?.n ?? 0);
  return { pending: pick("pending"), in_progress: pick("in_progress"), paused: pick("paused") };
}

/** All numbers of the dashboard. Each block is filled only when the user has its permission. */
export async function getDashboardData(
  db: Db,
  user: DashboardUser,
  now: Date = new Date(),
): Promise<DashboardData> {
  const today = todayIsoDate(now);
  const can = (permission: Parameters<typeof hasPermission>[1]) => hasPermission(user.permissions, permission);

  const canOrders = can("orders.view");
  const canInvoicing = can("invoicing.view");
  const canProduction = can("production.view");
  const canInventory = can("inventory.view");
  const canPurchasing = can("purchasing.view");
  const canQuotes = can("quotes.view");
  const canEmployees = can("employees.view");

  const currency = await getCurrency(db);

  const [orderStats, invoicingStats, purchaseStats, attendance, quotesAwaiting] = await Promise.all([
    canOrders ? getOrderStats(db) : Promise.resolve(null),
    canInvoicing ? getInvoicingStats(db) : Promise.resolve(null),
    canPurchasing ? getPurchaseStats(db) : Promise.resolve(null),
    canEmployees ? getAttendanceTodayStats(db, today) : Promise.resolve(null),
    canQuotes ? countQuotesAwaitingApproval(db) : Promise.resolve(null),
  ]);

  let overdueJobsCount: number | null = null;
  if (canOrders) {
    const [row] = await db
      .select({ n: count() })
      .from(jobs)
      .innerJoin(orders, eq(jobs.orderId, orders.id))
      .where(
        and(
          notInArray(jobs.status, ["delivered", "cancelled"]),
          ne(orders.status, "cancelled"),
          lt(orders.deliveryDate, today),
        ),
      );
    overdueJobsCount = Number(row?.n ?? 0);
  }

  let production: DashboardProduction | null = null;
  if (canProduction) {
    const [schedule, statusCounts] = await Promise.all([
      getDailySchedule(db, today, now),
      getStageStatusCounts(db),
    ]);
    const todayStages: DashboardProductionStage[] = schedule.groups.flatMap((group) =>
      group.stages.map((stage) => ({
        id: stage.id,
        jobId: stage.jobId,
        orderId: stage.orderId,
        orderNumber: stage.orderNumber,
        jobDescription: stage.jobDescription,
        name: stage.name,
        stationName: group.stationName,
        status: stage.status,
        isOverdue: stage.isOverdue,
      })),
    );
    production = {
      date: schedule.date,
      todayStages,
      statusCounts,
      overdueStages: schedule.overdueCount,
      activeJobs: new Set(
        (await db
          .select({ jobId: jobStages.jobId })
          .from(jobStages)
          .where(inArray(jobStages.status, ["in_progress", "paused"]))).map((row) => row.jobId),
      ).size,
      conflictPairs: schedule.groups.reduce((sum, group) => sum + group.conflictPairs.length, 0),
    };
  }

  let inventory: DashboardInventory | null = null;
  if (canInventory) {
    const [low, stats]: [Awaited<ReturnType<typeof listStock>>, InventoryStats] = await Promise.all([
      listStock(db, { lowOnly: true, page: 1, pageSize: 5 }),
      getInventoryStats(db),
    ]);
    inventory = {
      lowStockCount: low.total,
      trackedItems: stats.trackedItems,
      items: low.rows.map((row) => ({
        itemId: row.itemId,
        code: row.code,
        name: row.name,
        stock: row.stock,
        minStock: row.minStock ?? 0,
        shortfall: Math.round(((row.minStock ?? 0) - row.stock) * 1000) / 1000,
      })),
    };
  }

  let myStationStages = 0;
  if (canOrders && canProduction) {
    myStationStages = await countMyStageJobs(db, user.id);
  }

  const myWork = canOrders && orderStats && overdueJobsCount !== null
    ? {
        openOrders: orderStats.openOrders,
        overdueJobs: overdueJobsCount,
        myStationStages,
      }
    : null;

  return {
    currency,
    keyNumbers: {
      openOrders: orderStats ? orderStats.openOrders : null,
      overdueJobs: overdueJobsCount,
      overdueInvoicesCount: invoicingStats ? invoicingStats.overdueCount : null,
      overdueInvoicesTotal: invoicingStats ? invoicingStats.overdueTotal : null,
      monthCollected: invoicingStats ? invoicingStats.monthCollected : null,
    },
    myWork,
    today: {
      attendance,
      purchaseAwaiting: purchaseStats ? purchaseStats.awaitingGoods : null,
      quotesAwaiting,
    },
    finance: invoicingStats
      ? {
          totalBalance: invoicingStats.totalBalance,
          overdueCount: invoicingStats.overdueCount,
          overdueTotal: invoicingStats.overdueTotal,
          monthCollected: invoicingStats.monthCollected,
        }
      : null,
    production,
    inventory,
  };
}

/** Re-exported so the dashboard page can filter counts by permission. */
export function canViewBlock(
  permissions: readonly string[],
  permission: Parameters<typeof hasPermission>[1],
): boolean {
  return hasPermission(permissions, permission);
}

// Kept for callers that count open jobs directly.
export async function countOpenJobs(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(jobs)
    .where(notInArray(jobs.status, ["delivered", "cancelled"]));
  return Number(row?.n ?? 0);
}
