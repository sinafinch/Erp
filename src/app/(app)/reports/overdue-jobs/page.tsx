import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { ReportsNav } from "@/modules/reports/components/reports-nav";
import { getOverdueJobsReport } from "@/modules/reports/service";

export const metadata: Metadata = { title: "کارهای عقب‌افتاده" };

export default async function OverdueJobsPage() {
  const user = await requirePermission("reports.view");
  const db = await getDb();
  const report = await getOverdueJobsReport(db, user, todayIsoDate());
  const csvHref = "/api/reports/export?report=overdue-jobs";

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کارهای عقب‌افتاده</h1>
          <p className="muted">
            کارهایی که سفارششان لغو نشده، خودشان تحویل یا لغو نشده‌اند و تاریخ تحویل سفارش گذشته است.
            تعداد روز تأخیر از تاریخ تحویل تا امروز ({formatJalaliDate(report.asOf)}) حساب می‌شود.
          </p>
        </div>
        <a className="btn btn-secondary" href={csvHref}>
          خروجی CSV
        </a>
      </header>

      <ReportsNav active="overdue-jobs" permissions={user.permissions} />

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">کارهای عقب‌افتاده</span>
          <strong
            className={report.totalJobs > 0 ? "stat-value stat-danger" : "stat-value stat-ok"}
          >
            {toPersianDigits(report.totalJobs)}
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">سفارش‌های درگیر</span>
          <strong className="stat-value">{toPersianDigits(report.totalOrders)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">بیشترین تأخیر</span>
          <strong className="stat-value">
            {report.rows.length > 0
              ? `${toPersianDigits(report.rows[0].daysOverdue)} روز`
              : "—"}
          </strong>
        </div>
      </div>

      {report.rows.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هیچ کار عقب‌افتاده‌ای نیست.</p>
          <p className="muted">همه کارهای باز سفارش‌ها هنوز در مهلت تحویلشان هستند.</p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>شماره سفارش</th>
                  <th>مشتری</th>
                  <th>شرح کار</th>
                  <th>تاریخ تحویل</th>
                  <th>روز تأخیر</th>
                  <th>وضعیت کار</th>
                  <th>مسئول</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.jobId}>
                    <td>
                      <Link className="link" href={`/orders/${row.orderId}`}>
                        {row.orderNumber}
                      </Link>
                    </td>
                    <td>{row.customerName}</td>
                    <td>
                      <Link className="link" href={`/jobs/${row.jobId}/production`}>
                        {row.description}
                      </Link>
                    </td>
                    <td>{formatJalaliDate(row.deliveryDate)}</td>
                    <td className="amount-negative">
                      {toPersianDigits(row.daysOverdue)} روز
                    </td>
                    <td>{row.status}</td>
                    <td>{row.assigneeName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>
                    <strong>جمع کل ({toPersianDigits(report.totalJobs)} کار)</strong>
                  </td>
                  <td colSpan={3}>
                    <span className="muted small">
                      بیشترین تأخیر: {toPersianDigits(report.rows[0].daysOverdue)} روز
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
