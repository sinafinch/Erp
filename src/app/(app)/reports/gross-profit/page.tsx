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
import { getGrossProfitReport, type GrossProfitReport } from "@/modules/reports/service";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "سود ناخالص تقریبی" };

export default async function GrossProfitPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requirePermission("reports.view");
  if (!hasPermission(user.permissions, "invoicing.view")) notFound();
  const params = await searchParams;
  const range = resolveReportRange(params.from, params.to);

  const db = await getDb();
  let report: GrossProfitReport | null = null;
  let error: string | null = null;
  try {
    report = await getGrossProfitReport(db, user, range);
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  const csvHref = `/api/reports/export?report=gross-profit&from=${range.from}&to=${range.to}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">سود ناخالص تقریبی</h1>
          <p className="muted">
            مبلغ هر صورت‌حساب منهای بهای تمام‌شده تقریبی سطرهایش. بهای هر کالا از قیمت خرید آخرین
            فاکتور خرید همان کالا (پس از تخفیف سطر) می‌آید؛ اگر فاکتور خریدی نبود، قیمت پایه کاتالوگ؛ و
            اگر آن هم نبود، صفر و یادداشت «بدون بهای خرید».
          </p>
        </div>
      </header>

      <ReportsNav active="gross-profit" permissions={user.permissions} />

      <ReportRangeFilter action="/reports/gross-profit" range={range} csvHref={csvHref} />

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">جمع مبلغ صورت‌حساب‌ها</span>
              <strong className="stat-value">
                {formatPrice(report.totals.total, currencyLabel(report.currency))}
              </strong>
              <span className="muted small">{toPersianDigits(report.rows.length)} صورت‌حساب</span>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع بهای تمام‌شده تقریبی</span>
              <strong className="stat-value">
                {formatPrice(report.totals.cost, currencyLabel(report.currency))}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">سود ناخالص تقریبی</span>
              <strong
                className={report.totals.profit < 0 ? "stat-value stat-danger" : "stat-value stat-ok"}
              >
                {formatPrice(report.totals.profit, currencyLabel(report.currency))}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">صورت‌حساب بدون بهای خرید</span>
              <strong className="stat-value">{toPersianDigits(report.withoutCostCount)}</strong>
            </div>
          </div>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">در این بازه صورت‌حساب صادرشده‌ای نیست.</p>
              <p className="muted">صورت‌حساب‌های پیش‌نویس و لغوشده در این گزارش نمی‌آیند.</p>
            </section>
          ) : (
            <section className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>شماره صورت‌حساب</th>
                      <th>مشتری</th>
                      <th>تاریخ صدور</th>
                      <th>مبلغ صورت‌حساب</th>
                      <th>بهای تمام‌شده</th>
                      <th>سود ناخالص</th>
                      <th>حاشیه سود</th>
                      <th>یادداشت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.invoiceId}>
                        <td>
                          <Link className="link" href={`/invoicing/${row.invoiceId}`}>
                            {row.number}
                          </Link>
                        </td>
                        <td>{row.customerName}</td>
                        <td>{formatJalaliDate(row.issueDate)}</td>
                        <td>{formatPrice(row.total, "")}</td>
                        <td>{formatPrice(row.cost, "")}</td>
                        <td className={row.profit < 0 ? "amount-negative" : ""}>
                          {formatPrice(row.profit, "")}
                        </td>
                        <td>
                          {row.marginPercent === null ? "—" : `${toPersianDigits(row.marginPercent)}٪`}
                        </td>
                        <td>
                          {row.note ? <span className="badge badge-orange">{row.note}</span> : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>
                        <strong>جمع کل ({toPersianDigits(report.rows.length)} صورت‌حساب)</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.total, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.cost, "")}</strong>
                      </td>
                      <td>
                        <strong>{formatPrice(report.totals.profit, "")}</strong>
                      </td>
                      <td colSpan={2}>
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
