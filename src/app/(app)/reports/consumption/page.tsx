import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { requirePermission } from "@/modules/auth/guard";
import { formatNumber } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { ReportRangeFilter } from "@/modules/reports/components/range-filter";
import { ReportsNav } from "@/modules/reports/components/reports-nav";
import { resolveReportRange } from "@/modules/reports/dates";
import { getConsumptionReport, type ConsumptionReport } from "@/modules/reports/service";

export const metadata: Metadata = { title: "ضایعات و مصرف کاغذ" };

export default async function ConsumptionPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requirePermission("reports.view");
  const params = await searchParams;
  const range = resolveReportRange(params.from, params.to);

  const db = await getDb();
  let report: ConsumptionReport | null = null;
  let error: string | null = null;
  try {
    report = await getConsumptionReport(db, user, range);
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  const csvHref = `/api/reports/export?report=consumption&from=${range.from}&to=${range.to}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ضایعات و مصرف کاغذ</h1>
          <p className="muted">
            مجموع مصرف کالاهای انبار در بازه به تفکیک کالا، از گردش‌های «خروج (مصرف)». گردش خروجی که
            معکوس شده است در مصرف حساب نمی‌شود.
          </p>
        </div>
      </header>

      <ReportsNav active="consumption" permissions={user.permissions} />

      <ReportRangeFilter action="/reports/consumption" range={range} csvHref={csvHref} />

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">کالاهای مصرف‌شده</span>
              <strong className="stat-value">{toPersianDigits(report.rows.length)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">گردش‌های خروج</span>
              <strong className="stat-value">{toPersianDigits(report.totals.transactionCount)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مجموع تعداد مصرف</span>
              <strong className="stat-value">{toPersianDigits(formatNumber(report.totals.totalQuantity))}</strong>
              <span className="muted small">مجموع کالاهای مختلف (واحدها جدا جمع شده‌اند)</span>
            </div>
          </div>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">در این بازه گردش خروجی ثبت نشده است.</p>
              <p className="muted">با ثبت «خروج مواد» از انبار، مصرف اینجا نشان داده می‌شود.</p>
            </section>
          ) : (
            <section className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>کد کالا</th>
                      <th>نام کالا</th>
                      <th>واحد</th>
                      <th>تعداد گردش خروج</th>
                      <th>مجموع مصرف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.itemId}>
                        <td dir="ltr">{row.code}</td>
                        <td>
                          <Link className="link" href={`/inventory/items/${row.itemId}`}>
                            {row.name}
                          </Link>
                        </td>
                        <td>{unitLabel(row.unit)}</td>
                        <td>{toPersianDigits(row.transactionCount)}</td>
                        <td>{toPersianDigits(formatNumber(row.totalQuantity))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>
                        <strong>جمع کل ({toPersianDigits(report.rows.length)} کالا)</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.transactionCount)}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(formatNumber(report.totals.totalQuantity))}</strong>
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
