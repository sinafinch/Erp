import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { requirePermission } from "@/modules/auth/guard";
import { formatMinutes } from "@/modules/employees/attendance";
import { ReportRangeFilter } from "@/modules/reports/components/range-filter";
import { ReportsNav } from "@/modules/reports/components/reports-nav";
import { resolveReportRange } from "@/modules/reports/dates";
import { getStationPerformanceReport, type StationPerformanceReport } from "@/modules/reports/service";

export const metadata: Metadata = { title: "عملکرد ایستگاه‌ها" };

export default async function StationPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requirePermission("reports.view");
  const params = await searchParams;
  const range = resolveReportRange(params.from, params.to);

  const db = await getDb();
  let report: StationPerformanceReport | null = null;
  let error: string | null = null;
  try {
    report = await getStationPerformanceReport(db, user, range);
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  const csvHref = `/api/reports/export?report=stations&from=${range.from}&to=${range.to}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">عملکرد ایستگاه‌ها</h1>
          <p className="muted">
            برای هر ایستگاه: تعداد کارهای انجام‌شده (مراحل «تمام‌شده» در بازه، بر اساس زمان پایان
            واقعی)، میانگین زمان هر مرحله (از شروع تا پایان واقعی؛ اگر ثبت نشده باشد، مدت تخمینی) و
            مراحل باز که پایان برنامه‌ریزی‌شده‌شان گذشته است.
          </p>
        </div>
      </header>

      <ReportsNav active="stations" permissions={user.permissions} />

      <ReportRangeFilter action="/reports/stations" range={range} csvHref={csvHref} />

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">مراحل انجام‌شده در بازه</span>
              <strong className="stat-value">{toPersianDigits(report.totals.completedStages)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">میانگین زمان هر مرحله</span>
              <strong className="stat-value">{formatMinutes(report.totals.avgMinutes)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مراحل عقب‌افتاده</span>
              <strong
                className={
                  report.totals.overdueStages > 0 ? "stat-value stat-danger" : "stat-value"
                }
              >
                {toPersianDigits(report.totals.overdueStages)}
              </strong>
            </div>
          </div>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">هنوز ایستگاهی ثبت نشده است.</p>
            </section>
          ) : (
            <section className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>ایستگاه</th>
                      <th>وضعیت</th>
                      <th>کارهای انجام‌شده</th>
                      <th>مراحل انجام‌شده</th>
                      <th>میانگین زمان هر مرحله</th>
                      <th>مراحل عقب‌افتاده</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.stationId}>
                        <td>{row.stationName}</td>
                        <td>
                          <span className={row.isActive ? "badge badge-green" : "badge badge-gray"}>
                            {row.isActive ? "فعال" : "غیرفعال"}
                          </span>
                        </td>
                        <td>{toPersianDigits(row.completedJobs)}</td>
                        <td>{toPersianDigits(row.completedStages)}</td>
                        <td>{row.completedStages > 0 ? formatMinutes(row.avgMinutes) : "—"}</td>
                        <td className={row.overdueStages > 0 ? "amount-negative" : ""}>
                          {toPersianDigits(row.overdueStages)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>
                        <strong>جمع کل ({toPersianDigits(report.rows.length)} ایستگاه)</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.completedStages)}</strong>
                      </td>
                      <td>
                        <strong>
                          {report.totals.completedStages > 0
                            ? formatMinutes(report.totals.avgMinutes)
                            : "—"}
                        </strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.overdueStages)}</strong>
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
