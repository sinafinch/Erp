import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, jalaliMonthStart, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import { AppError } from "@/modules/auth/errors";
import { InvoicingNav } from "@/modules/invoicing/components/invoicing-nav";
import { getSalesReport, type SalesReport } from "@/modules/invoicing/service";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "گزارش فروش و وصولی" };

type SearchParams = { from?: string; to?: string };

export default async function InvoicingReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("invoicing.view");
  const params = await searchParams;
  const db = await getDb();
  const today = todayIsoDate();
  const from = params.from ?? jalaliMonthStart(today);
  const to = params.to ?? today;

  let report: SalesReport | null = null;
  let error: string | null = null;
  try {
    report = await getSalesReport(db, { from, to });
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">گزارش فروش و وصولی</h1>
          <p className="muted">فروش در بازه، وصولی به تفکیک روش پرداخت و صورت‌حساب‌های سرسید گذشته.</p>
        </div>
      </header>

      <InvoicingNav active="reports" />

      <form className="card filters" method="get" action="/invoicing/reports">
        <label className="field">
          <span>از تاریخ</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={from} />
        </label>
        <label className="field">
          <span>تا تاریخ</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={to} />
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            نمایش گزارش
          </button>
          <Link className="btn btn-secondary" href="/invoicing/reports">
            ماه جاری
          </Link>
        </div>
      </form>

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <p className="muted small">
            بازه گزارش: {formatJalaliDate(report.from)} تا {formatJalaliDate(report.to)}
          </p>

          <div className="stats">
            <div className="card stat">
              <span className="stat-label">جمع صورت‌حساب‌های صادرشده در بازه</span>
              <strong className="stat-value">
                {formatPrice(report.salesTotal, currencyLabel(report.currency))}
              </strong>
              <span className="muted small">{toPersianDigits(report.salesCount)} صورت‌حساب</span>
            </div>
            <div className="card stat">
              <span className="stat-label">جمع پرداخت‌های وصول‌شده در بازه</span>
              <strong className="stat-value">
                {formatPrice(report.collectedTotal, currencyLabel(report.currency))}
              </strong>
              <span className="muted small">{toPersianDigits(report.collectedCount)} پرداخت</span>
            </div>
            <div className="card stat">
              <span className="stat-label">صورت‌حساب‌های سرسید گذشته (کل)</span>
              <strong className={report.overdueCount > 0 ? "stat-value stat-danger" : "stat-value"}>
                {toPersianDigits(report.overdueCount)}
              </strong>
              <span className="muted small">
                {formatPrice(report.overdueTotal, currencyLabel(report.currency))}
              </span>
            </div>
          </div>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">وصولی به تفکیک روش پرداخت</h2>
              <span className="muted small">فقط پرداخت‌های فعال در بازه</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>روش پرداخت</th>
                    <th>تعداد</th>
                    <th>مبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byMethod.map((row) => (
                    <tr key={row.method}>
                      <td>{row.label}</td>
                      <td>{toPersianDigits(row.count)}</td>
                      <td className="price-num">
                        {formatPrice(row.amount, currencyLabel(report.currency))}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <strong>جمع</strong>
                    </td>
                    <td>
                      <strong>{toPersianDigits(report.collectedCount)}</strong>
                    </td>
                    <td className="price-num">
                      <strong>{formatPrice(report.collectedTotal, currencyLabel(report.currency))}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">
                صورت‌حساب‌های سرسید گذشته
                <span className="badge badge-red">{toPersianDigits(report.overdueCount)}</span>
              </h2>
              <span className="muted small">
                همه صورت‌حساب‌های دارای مانده که تاریخ سرسیدشان گذشته است
              </span>
            </div>
            {report.overdueRows.length === 0 ? (
              <p className="muted">هیچ صورت‌حساب سرسید گذشته‌ای وجود ندارد.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>شماره</th>
                      <th>مشتری</th>
                      <th>تاریخ صدور</th>
                      <th>سرسید</th>
                      <th>مبلغ نهایی</th>
                      <th>مانده</th>
                      <th>تأخیر</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.overdueRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link className="link" href={`/invoicing/${row.id}`}>
                            {row.number}
                          </Link>
                        </td>
                        <td>{row.customerName}</td>
                        <td>{formatJalaliDate(row.issueDate)}</td>
                        <td>{formatJalaliDate(row.dueDate)}</td>
                        <td className="price-num">
                          {formatPrice(row.total, currencyLabel(report.currency))}
                        </td>
                        <td className="price-num">
                          {formatPrice(row.remaining, currencyLabel(report.currency))}
                        </td>
                        <td>
                          <span className="badge badge-red">
                            {toPersianDigits(row.daysOverdue)} روز
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
