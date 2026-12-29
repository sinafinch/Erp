import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import {
  CHEQUE_DUE_SOON_DAYS,
  chequeBucketLabel,
  getChequesAndDebts,
  type ChequeBucket,
} from "@/modules/invoicing/service";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "چک‌ها و بدهی‌ها" };

function bucketBadgeClass(bucket: ChequeBucket): string {
  if (bucket === "overdue") return "badge badge-red";
  if (bucket === "due_soon") return "badge badge-warning";
  return "badge badge-gray";
}

export default async function ChequesPage() {
  await requirePermission("invoicing.view");
  const db = await getDb();
  const data = await getChequesAndDebts(db);
  const currency = currencyLabel(data.currency);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">چک‌ها و بدهی‌ها</h1>
          <p className="muted">
            چک‌های دریافتیِ فعال به ترتیب سررسید (سررسید گذشته، تا {toPersianDigits(CHEQUE_DUE_SOON_DAYS)}{" "}
            روز آینده، آینده) و صورت‌حساب‌های پرداخت‌نشده‌ی سررسید گذشته. امروز:{" "}
            {formatJalaliDate(data.today)}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/invoicing">
            صورت‌حساب‌ها
          </Link>
          <Link className="btn btn-secondary" href="/payments">
            پرداخت‌ها
          </Link>
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">چک‌های سررسید گذشته</span>
          <strong className="stat-value stat-danger">
            {formatPrice(data.totals.overdueAmount, currency)}
          </strong>
          <span className="muted small">{toPersianDigits(data.totals.overdueCount)} چک</span>
        </div>
        <div className="card stat">
          <span className="stat-label">چک‌های نزدیک سررسید</span>
          <strong className="stat-value">
            {formatPrice(data.totals.dueSoonAmount, currency)}
          </strong>
          <span className="muted small">{toPersianDigits(data.totals.dueSoonCount)} چک</span>
        </div>
        <div className="card stat">
          <span className="stat-label">چک‌های آینده</span>
          <strong className="stat-value">{formatPrice(data.totals.upcomingAmount, currency)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">بدهی سررسید گذشته</span>
          <strong className="stat-value stat-danger">
            {formatPrice(data.overdueInvoiceTotal, currency)}
          </strong>
          <span className="muted small">
            {toPersianDigits(data.overdueInvoices.length)} صورت‌حساب
          </span>
        </div>
      </div>

      <section className="card table-card">
        <h2 className="card-title">چک‌های دریافتی</h2>
        {data.cheques.length === 0 ? (
          <p className="muted">
            چک فعالی ثبت نشده است. چک‌ها در فرم «ثبت پرداخت» با روش «چک» و تاریخ سررسید ثبت می‌شوند.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>سررسید</th>
                  <th>وضعیت</th>
                  <th>مشتری</th>
                  <th>شماره چک</th>
                  <th>مبلغ</th>
                  <th>صورت‌حساب‌ها</th>
                  <th>تلفن همراه</th>
                  <th>یادداشت</th>
                </tr>
              </thead>
              <tbody>
                {data.cheques.map((cheque) => (
                  <tr key={cheque.id}>
                    <td>
                      <span className="line-desc">{formatJalaliDate(cheque.chequeDueDate)}</span>
                      <span className="item-sub">
                        {cheque.daysUntilDue < 0
                          ? `${toPersianDigits(-cheque.daysUntilDue)} روز گذشته`
                          : cheque.daysUntilDue === 0
                            ? "امروز"
                            : `${toPersianDigits(cheque.daysUntilDue)} روز مانده`}
                      </span>
                    </td>
                    <td>
                      <span className={bucketBadgeClass(cheque.bucket)}>
                        {chequeBucketLabel(cheque.bucket)}
                      </span>
                    </td>
                    <td>
                      <Link className="link line-desc" href={`/customers/${cheque.customerId}/account`}>
                        {cheque.customerName}
                      </Link>
                    </td>
                    <td className="code-cell">{cheque.reference || "—"}</td>
                    <td>{formatPrice(cheque.amount, "")}</td>
                    <td>
                      {cheque.invoiceNumbers.length > 0 ? cheque.invoiceNumbers.join("، ") : "—"}
                    </td>
                    <td className="code-cell">{cheque.mobile || "—"}</td>
                    <td>{cheque.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
          چک برگشتی یا پرداخت برگشتی وضعیتش «برگشتی» می‌شود و از این فهرست بیرون می‌رود.
        </p>
      </section>

      <section className="card table-card">
        <h2 className="card-title">صورت‌حساب‌های سررسید گذشته</h2>
        {data.overdueInvoices.length === 0 ? (
          <p className="muted">صورت‌حساب پرداخت‌نشده‌ی سررسید گذشته‌ای وجود ندارد.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>شماره صورت‌حساب</th>
                  <th>مشتری</th>
                  <th>تاریخ صدور</th>
                  <th>سررسید</th>
                  <th>مبلغ صورت‌حساب</th>
                  <th>پرداخت‌شده</th>
                  <th>مانده</th>
                  <th>روز تأخیر</th>
                </tr>
              </thead>
              <tbody>
                {data.overdueInvoices.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link className="link code-cell" href={`/invoicing/${row.id}`}>
                        {row.number}
                      </Link>
                    </td>
                    <td>
                      <Link className="link" href={`/customers/${row.customerId}/account`}>
                        {row.customerName}
                      </Link>
                    </td>
                    <td>{formatJalaliDate(row.issueDate)}</td>
                    <td>{formatJalaliDate(row.dueDate)}</td>
                    <td>{formatPrice(row.total, "")}</td>
                    <td>{formatPrice(row.paid, "")}</td>
                    <td className="amount-negative">{formatPrice(row.remaining, "")}</td>
                    <td>
                      <span className="badge badge-red">{toPersianDigits(row.daysOverdue)} روز</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={6}>
                    <strong>جمع مانده‌ی سررسید گذشته</strong>
                  </td>
                  <td>
                    <strong>{formatPrice(data.overdueInvoiceTotal, "")}</strong>
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="muted small">مبالغ به {currency}.</p>
      </section>
    </div>
  );
}
