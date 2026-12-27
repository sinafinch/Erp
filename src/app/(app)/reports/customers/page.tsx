import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { ReportRangeFilter } from "@/modules/reports/components/range-filter";
import { ReportsNav } from "@/modules/reports/components/reports-nav";
import { resolveReportRange } from "@/modules/reports/dates";
import { getCustomerPerformanceReport, type CustomerPerformanceReport } from "@/modules/reports/service";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "عملکرد مشتری" };

export default async function CustomerPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requirePermission("reports.view");
  if (!hasPermission(user.permissions, "invoicing.view")) notFound();
  const params = await searchParams;
  const range = resolveReportRange(params.from, params.to);

  const db = await getDb();
  let report: CustomerPerformanceReport | null = null;
  let error: string | null = null;
  try {
    report = await getCustomerPerformanceReport(db, user, range);
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  const csvHref = `/api/reports/export?report=customers&from=${range.from}&to=${range.to}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">عملکرد مشتری</h1>
          <p className="muted">
            تعداد سفارش و مبلغ صورت‌حساب‌های صادرشده در بازه، مانده حساب (همه صورت‌حساب‌های صادرشده
            منهای پرداخت‌های فعال) و تاریخ آخرین سفارش هر مشتری. مرتب‌شده به ترتیب مبلغ صورت‌حساب.
          </p>
        </div>
      </header>

      <ReportsNav active="customers" permissions={user.permissions} />

      <ReportRangeFilter action="/reports/customers" range={range} csvHref={csvHref} />

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">مشتریان در گزارش</span>
              <strong className="stat-value">{toPersianDigits(report.rows.length)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع سفارش‌ها در بازه</span>
              <strong className="stat-value">{toPersianDigits(report.totals.orderCount)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع صورت‌حساب‌ها در بازه</span>
              <strong className="stat-value">
                {formatPrice(report.totals.invoicedTotal, currencyLabel(report.currency))}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع مانده حساب مشتریان</span>
              <strong className="stat-value">
                {formatPrice(report.totals.balance, currencyLabel(report.currency))}
              </strong>
            </div>
          </div>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">در این بازه سفارش یا صورت‌حسابی برای مشتریان ثبت نشده است.</p>
            </section>
          ) : (
            <section className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>مشتری</th>
                      <th>تعداد سفارش</th>
                      <th>مبلغ صورت‌حساب</th>
                      <th>مانده حساب</th>
                      <th>آخرین سفارش</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.customerId}>
                        <td>
                          <Link className="link" href={`/customers/${row.customerId}`}>
                            {row.customerName}
                          </Link>
                        </td>
                        <td>{toPersianDigits(row.orderCount)}</td>
                        <td>{formatPrice(row.invoicedTotal, "")}</td>
                        <td className={row.balance > 0 ? "amount-negative" : ""}>
                          {formatPrice(row.balance, "")}
                        </td>
                        <td>{row.lastOrderDate ? formatJalaliDate(row.lastOrderDate) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>
                        <strong>جمع کل ({toPersianDigits(report.rows.length)} مشتری)</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.orderCount)}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.invoicedTotal, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.balance, "")}</strong>
                      </td>
                      <td>
                        <span className="muted small">مبالغ به {currencyLabel(report.currency)}</span>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
