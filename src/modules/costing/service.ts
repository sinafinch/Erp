import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { Db } from "../../db/client";
import { toCsv } from "../../lib/csv";
import { isIsoDate, jalaliMonthStart, todayIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { catalogItems } from "../catalog/schema";
import { customers } from "../customers/schema";
import { inventoryTransactions } from "../inventory/schema";
import { jobs, orders } from "../orders/schema";
import { jobStages, productionStations } from "../production/schema";
import { getCurrency, type Currency } from "../settings/service";

/**
 * Job costing (بهای تمام‌شده هر کار): the cost of paper and machine time of
 * every job compared with the sale price of the job.
 *
 * - Paper: net issued amount of tracked items linked to the job (out minus
 *   reversed rows), valued at the catalog base price of the item.
 * - Machine: the machine hours of each stage (real minutes when start and end
 *   are recorded, else the estimated duration) times the hourly rate of the
 *   station. The hourly rate includes the operator.
 * - Revenue: the amount of the job (from the quote line or set by hand).
 */

export type JobCostingRow = {
  jobId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  description: string;
  orderDate: string;
  revenue: number;
  paperCost: number;
  machineCost: number;
  totalCost: number;
  profit: number;
  marginPercent: number | null;
  /** Sum of stage minutes (real when recorded, else estimated) divided by 60. */
  machineHours: number;
  /** True when the job has stages but none of their stations has an hourly rate. */
  missingRate: boolean;
};

export type JobCostingReport = {
  from: string;
  to: string;
  rows: JobCostingRow[];
  totals: {
    revenue: number;
    paperCost: number;
    machineCost: number;
    totalCost: number;
    profit: number;
  };
  lossCount: number;
  currency: Currency;
};

export async function getJobCostingReport(
  db: Db,
  params: { from?: string; to?: string } = {},
): Promise<JobCostingReport> {
  const today = todayIsoDate();
  const from = params.from && isIsoDate(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && isIsoDate(params.to) ? params.to : today;
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");

  const currency = await getCurrency(db);

  const jobRows = await db
    .select({
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      orderDate: orders.orderDate,
      customerName: customers.name,
      description: jobs.description,
      revenue: jobs.amount,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(
      and(
        gte(orders.orderDate, from),
        lte(orders.orderDate, to),
        // Cancelled jobs (and jobs of cancelled orders) are not part of the costing.
        ne(jobs.status, "cancelled"),
        ne(orders.status, "cancelled"),
      ),
    )
    .orderBy(asc(orders.orderDate), asc(orders.number), asc(jobs.position));

  const activeJobs = jobRows;
  const ids = activeJobs.map((row) => row.jobId);
  const [stageRows, paperRows] = await Promise.all([
    ids.length > 0
      ? db
          .select({
            jobId: jobStages.jobId,
            durationMinutes: jobStages.durationMinutes,
            actualStart: jobStages.actualStart,
            actualEnd: jobStages.actualEnd,
            hourlyRate: productionStations.hourlyRate,
          })
          .from(jobStages)
          .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
          .where(inArray(jobStages.jobId, ids))
      : Promise.resolve([]),
    ids.length > 0
      ? db
          .select({
            jobId: inventoryTransactions.jobId,
            quantity: inventoryTransactions.quantity,
            type: inventoryTransactions.type,
            basePrice: catalogItems.basePrice,
          })
          .from(inventoryTransactions)
          .innerJoin(catalogItems, eq(inventoryTransactions.itemId, catalogItems.id))
          .where(
            and(
              inArray(inventoryTransactions.jobId, ids),
              inArray(inventoryTransactions.type, ["out", "reversal"]),
            ),
          )
      : Promise.resolve([]),
  ]);

  const stagesByJob = new Map<string, typeof stageRows>();
  for (const stage of stageRows) {
    const list = stagesByJob.get(stage.jobId) ?? [];
    list.push(stage);
    stagesByJob.set(stage.jobId, list);
  }

  const paperCostByJob = new Map<string, number>();
  for (const row of paperRows) {
    if (!row.jobId) continue;
    // «out» rows are negative (consumption), reversal rows are positive.
    const cost = -Number(row.quantity) * Number(row.basePrice ?? 0);
    paperCostByJob.set(row.jobId, (paperCostByJob.get(row.jobId) ?? 0) + cost);
  }

  const rows: JobCostingRow[] = [];
  for (const job of activeJobs) {
    const stages = stagesByJob.get(job.jobId) ?? [];
    let machineMinutes = 0;
    let machineCost = 0;
    let ratedStages = 0;
    for (const stage of stages) {
      const realMinutes =
        stage.actualStart && stage.actualEnd
          ? Math.max(0, (stage.actualEnd.getTime() - stage.actualStart.getTime()) / 60_000)
          : null;
      const minutes = realMinutes ?? stage.durationMinutes;
      machineMinutes += minutes;
      const rate = Number(stage.hourlyRate ?? 0);
      if (rate > 0) ratedStages += 1;
      machineCost += (minutes / 60) * rate;
    }
    const paperCost = Math.round(paperCostByJob.get(job.jobId) ?? 0);
    const machine = Math.round(machineCost);
    const revenue = Number(job.revenue ?? 0);
    const totalCost = paperCost + machine;
    const profit = revenue - totalCost;
    rows.push({
      jobId: job.jobId,
      orderId: job.orderId,
      orderNumber: job.orderNumber,
      customerName: job.customerName,
      description: job.description,
      orderDate: job.orderDate,
      revenue,
      paperCost,
      machineCost: machine,
      totalCost,
      profit,
      marginPercent: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null,
      machineHours: Math.round((machineMinutes / 60) * 100) / 100,
      missingRate: stages.length > 0 && ratedStages === 0,
    });
  }

  rows.sort((a, b) => b.orderDate.localeCompare(a.orderDate) || a.profit - b.profit);

  const totals = rows.reduce(
    (sum, row) => ({
      revenue: sum.revenue + row.revenue,
      paperCost: sum.paperCost + row.paperCost,
      machineCost: sum.machineCost + row.machineCost,
      totalCost: sum.totalCost + row.totalCost,
      profit: sum.profit + row.profit,
    }),
    { revenue: 0, paperCost: 0, machineCost: 0, totalCost: 0, profit: 0 },
  );

  return {
    from,
    to,
    rows,
    totals,
    lossCount: rows.filter((row) => row.profit < 0).length,
    currency,
  };
}

/** CSV export of the job costing report. */
export function jobCostingCsv(report: JobCostingReport): string {
  const header = [
    "سفارش",
    "مشتری",
    "کار",
    "تاریخ سفارش",
    "مبلغ فروش کار",
    "کاغذ",
    "دستگاه",
    "بهای تمام‌شده",
    "سود",
    "حاشیه سود (درصد)",
    "ساعت دستگاه",
  ];
  const lines = report.rows.map((row) => [
    row.orderNumber,
    row.customerName,
    row.description,
    row.orderDate,
    row.revenue,
    row.paperCost,
    row.machineCost,
    row.totalCost,
    row.profit,
    row.marginPercent === null ? "" : row.marginPercent,
    row.machineHours,
  ]);
  return toCsv([header, ...lines]);
}
