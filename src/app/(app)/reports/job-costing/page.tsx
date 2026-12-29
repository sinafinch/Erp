import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { getJobCostingReport, type JobCostingReport } from "@/modules/costing/service";
import { ReportRangeFilter } from "@/modules/reports/components/range-filter";
import { ReportsNav } from "@/modules/reports/components/reports-nav";
import { resolveReportRange } from "@/modules/reports/dates";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "بهای تمام‌شده هر کار" };

export default async function JobCostingPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requirePermission("reports.view");
  if (!hasPermission(user.permissions, "invoicing.view")) notFound();
  const params = await searchParams;
  const range = resolveReportRange(params.from, params.to);

  const db = await getDb();
  let report: JobCostingReport | null = null;
  let error: string | null = null;
  try {
    report = await getJobCostingReport(db, range);
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  const csvHref = `/api/reports/export?report=job-costing&from=${range.from}&to=${range.to}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">بهای تمام‌شده هر کار</h1>
          <p className="muted">
            مبلغ فروش هر کار منهای بهای کاغذ مصرفی و هزینه‌ی دستگاه‌ها. کاغذ از گردش‌های خروج همان
            کار (منهای برگشتی‌ها) به قیمت پایه‌ی کاتالوگ حساب می‌شود و هزینه‌ی دستگاه از مدت هر مرحله
            (زمان واقعی اگر ثبت شده، وگرنه مدت برآوردی) ضرب در هزینه‌ی ساعتی ایستگاه. سود منفی یعنی
            این کار ضرر داده است.
          </p>
        </div>
      </header>

      <ReportsNav active="job-costing" permissions={user.permissions} />

      <ReportRangeFilter action="/reports/job-costing" range={range} csvHref={csvHref} />

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">جمع مبلغ فروش کارها</span>
              <strong className="stat-value">
                {formatPrice(report.totals.revenue, currencyLabel(report.currency))}
              </strong>
              <span className="muted small">{toPersianDigits(report.rows.length)} کار</span>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع بهای تمام‌شده</span>
              <strong className="stat-value">
                {formatPrice(report.totals.totalCost, currencyLabel(report.currency))}
              </strong>
              <span className="muted small">
                کاغذ {formatPrice(report.totals.paperCost, "")} · دستگاه{" "}
                {formatPrice(report.totals.machineCost, "")}
              </span>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع سود</span>
              <strong
                className={report.totals.profit < 0 ? "stat-value stat-danger" : "stat-value stat-ok"}
              >
                {formatPrice(report.totals.profit, currencyLabel(report.currency))}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">کارهای ضررده</span>
              <strong className="stat-value">{toPersianDigits(report.lossCount)}</strong>
            </div>
          </div>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">در این بازه کاری با سفارش ثبت نشده است.</p>
              <p className="muted">کارهای سفارش‌های لغوشده در این گزارش نمی‌آیند.</p>
            </section>
          ) : (
            <section className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>سفارش</th>
                      <th>کار</th>
                      <th>مشتری</th>
                      <th>تاریخ سفارش</th>
                      <th>فروش کار</th>
                      <th>کاغذ</th>
                      <th>دستگاه</th>
                      <th>بهای تمام‌شده</th>
                      <th>سود</th>
                      <th>حاشیه سود</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.jobId}>
                        <td>
                          <Link className="link code-cell" href={`/orders/${row.orderId}`}>
                            {row.orderNumber}
                          </Link>
                        </td>
                        <td>
                          <Link className="line-desc link" href={`/jobs/${row.jobId}/production`}>
                            {row.description}
                          </Link>
                          {row.missingRate && (
                            <span className="item-sub">
                              <span className="badge badge-orange">هزینه ساعتی ثبت نشده</span>
                            </span>
                          )}
                        </td>
                        <td>{row.customerName}</td>
                        <td>{formatJalaliDate(row.orderDate)}</td>
                        <td>{formatPrice(row.revenue, "")}</td>
                        <td>{formatPrice(row.paperCost, "")}</td>
                        <td>
                          {formatPrice(row.machineCost, "")}
                          <span className="item-sub">
                            {toPersianDigits(row.machineHours)} ساعت دستگاه
                          </span>
                        </td>
                        <td>{formatPrice(row.totalCost, "")}</td>
                        <td className={row.profit < 0 ? "amount-negative" : ""}>
                          {formatPrice(row.profit, "")}
                        </td>
                        <td>
                          {row.marginPercent === null ? "—" : `${toPersianDigits(row.marginPercent)}٪`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4}>
                        <strong>جمع کل ({toPersianDigits(report.rows.length)} کار)</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.revenue, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.paperCost, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.machineCost, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.totalCost, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.profit, "")}</strong>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="muted small">
                مبالغ به {currencyLabel(report.currency)}. برای دیدن هزینه‌ی دستگاه‌ها، در «ایستگاه‌ها»
                هزینه‌ی ساعتی هر دستگاه را وارد کنید.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
