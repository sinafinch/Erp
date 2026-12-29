import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import * as invoicingSvc from "@/modules/invoicing/service";
import * as purchasingSvc from "@/modules/purchasing/service";
import * as reportsSvc from "@/modules/reports/service";
import * as costingSvc from "@/modules/costing/service";

/**
 * CSV export of the reports.
 * New reports: gross-profit, customers, stations, overdue-jobs, consumption.
 * Existing report data: sales, supplier-purchases, items-to-buy.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("برای گرفتن خروجی باید وارد شوید.", { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const report = params.get("report") ?? "";
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;

  if (!hasPermission(user.permissions, "reports.view")) {
    return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
  }

  const db = await getDb();
  try {
    let csv = "";
    let filename = "report.csv";
    switch (report) {
      case "gross-profit":
        csv = reportsSvc.grossProfitCsv(await reportsSvc.getGrossProfitReport(db, user, { from, to }));
        filename = "gross-profit.csv";
        break;
      case "customers":
        csv = reportsSvc.customerPerformanceCsv(
          await reportsSvc.getCustomerPerformanceReport(db, user, { from, to }),
        );
        filename = "customers.csv";
        break;
      case "stations":
        csv = reportsSvc.stationPerformanceCsv(
          await reportsSvc.getStationPerformanceReport(db, user, { from, to }),
        );
        filename = "stations.csv";
        break;
      case "overdue-jobs":
        csv = reportsSvc.overdueJobsCsv(await reportsSvc.getOverdueJobsReport(db, user));
        filename = "overdue-jobs.csv";
        break;
      case "consumption":
        csv = reportsSvc.consumptionCsv(await reportsSvc.getConsumptionReport(db, user, { from, to }));
        filename = "consumption.csv";
        break;
      case "job-costing": {
        if (!hasPermission(user.permissions, "invoicing.view")) {
          return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
        }
        const costing = await costingSvc.getJobCostingReport(db, { from, to });
        csv = costingSvc.jobCostingCsv(costing);
        filename = "job-costing.csv";
        break;
      }
      case "sales": {
        if (!hasPermission(user.permissions, "invoicing.view")) {
          return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
        }
        const sales = await invoicingSvc.getSalesReport(db, { from, to });
        csv = reportsSvc.salesCsv(sales);
        filename = "sales.csv";
        break;
      }
      case "supplier-purchases": {
        if (!hasPermission(user.permissions, "purchasing.view")) {
          return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
        }
        csv = reportsSvc.supplierPurchaseCsv(await purchasingSvc.getSupplierPurchaseReport(db, { from, to }));
        filename = "supplier-purchases.csv";
        break;
      }
      case "items-to-buy": {
        if (!hasPermission(user.permissions, "purchasing.view")) {
          return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
        }
        csv = reportsSvc.itemsToBuyCsv(await purchasingSvc.getItemsToBuyReport(db));
        filename = "items-to-buy.csv";
        break;
      }
      default:
        return new Response("گزارش انتخاب‌شده معتبر نیست.", { status: 400 });
    }

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      const status = error.message.includes("دسترسی") ? 403 : 400;
      return new Response(error.message, {
        status,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    console.error(error);
    return new Response("خطای غیرمنتظره رخ داد.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
