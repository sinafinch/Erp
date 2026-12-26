import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import { invoiceStatusBadgeClass, paymentStatusBadgeClass } from "@/modules/invoicing/format";
import { getCustomerAccount } from "@/modules/invoicing/service";
import {
  invoiceStatusLabel,
  paymentMethodLabel,
  paymentStatusLabel,
} from "@/modules/invoicing/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "حساب مشتری" };

type SearchParams = { from?: string; to?: string };

export default async function CustomerAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("invoicing.view");
  const { id } = await params;
  const filters = await searchParams;

  const db = await getDb();
  const account = await getCustomerAccount(db, id, { from: filters.from ?? "", to: filters.to ?? "" });
  if (!account) notFound();

  const money = currencyLabel(account.currency);
  const from = filters.from ?? "";
  const to = filters.to ?? "";
  const hasFilter = from !== "" || to !== "";

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">حساب مشتری: {account.customer.name}</h1>
            {account.customer.isActive ? (
              <span className="badge badge-green">فعال</span>
            ) : (
              <span className="badge badge-red">غیرفعال</span>
            )}
          </div>
          <p className="muted">
            صورت‌حساب‌ها، پرداخت‌ها و مانده.
            {account.customer.paymentTermsDays !== null
              ? ` مهلت پرداخت پیش‌فرض: ${toPersianDigits(account.customer.paymentTermsDays)} روز.`
              : " مهلت پرداخت پیش‌فرض: نقدی."}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/customers/${account.customer.id}`}>
            پرونده مشتری
          </Link>
          <Link className="btn btn-secondary" href="/invoicing">
            صورت‌حساب‌ها
          </Link>
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">جمع بدهی مشتری</span>
          <strong className={account.balance > 0 ? "stat-value stat-danger" : "stat-value"}>
            {formatPrice(account.balance, money)}
          </strong>
          <span className="muted small">
            جمع صورت‌حساب‌ها {formatPrice(account.totalInvoiced, money)} − پرداخت‌ها{" "}
            {formatPrice(account.totalPaid, money)}
          </span>
        </div>
        <div className="card stat">
          <span className="stat-label">سرسید گذشته</span>
          <strong className={account.overdueAmount > 0 ? "stat-value stat-danger" : "stat-value"}>
            {formatPrice(account.overdueAmount, money)}
          </strong>
          <span className="muted small">{toPersianDigits(account.overdueCount)} صورت‌حساب</span>
        </div>
        <div className="card stat">
          <span className="stat-label">هنوز نرسیده</span>
          <strong className="stat-value">{formatPrice(account.notYetDueAmount, money)}</strong>
        </div>
      </div>

      <form className="card filters" method="get" action={`/customers/${account.customer.id}/account`}>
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
            اعمال فیلتر
          </button>
          <Link className="btn btn-secondary" href={`/customers/${account.customer.id}/account`}>
            پاک کردن
          </Link>
        </div>
        <p className="muted small">
          فیلتر فقط فهرست‌های پایین را محدود می‌کند؛ جمع بدهی و مبالغ بالا همیشه کل حساب است.
        </p>
      </form>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            صورت‌حساب‌ها
            <span className="badge badge-gray">{toPersianDigits(account.invoices.length)}</span>
          </h2>
          <span className="muted small">
            {hasFilter ? "بر اساس تاریخ صدور در بازه انتخابی" : "همه صورت‌حساب‌های صادرشده"}
          </span>
        </div>
        {account.invoices.length === 0 ? (
          <p className="muted">صورت‌حسابی در این بازه نیست.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>شماره</th>
                  <th>تاریخ صدور</th>
                  <th>سرسید</th>
                  <th>وضعیت</th>
                  <th>مبلغ نهایی</th>
                  <th>پرداخت‌شده</th>
                  <th>مانده</th>
                </tr>
              </thead>
              <tbody>
                {account.invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link className="link" href={`/invoicing/${invoice.id}`}>
                        {invoice.number}
                      </Link>
                    </td>
                    <td>{formatJalaliDate(invoice.issueDate)}</td>
                    <td>
                      {formatJalaliDate(invoice.dueDate)}{" "}
                      {invoice.isOverdue && (
                        <span className="badge badge-red">
                          {toPersianDigits(invoice.daysOverdue)} روز تأخیر
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={invoiceStatusBadgeClass(invoice.status)}>
                        {invoiceStatusLabel(invoice.status)}
                      </span>
                    </td>
                    <td className="price-num">{formatPrice(invoice.total, money)}</td>
                    <td className="price-num">{formatPrice(invoice.paid, money)}</td>
                    <td className="price-num">{formatPrice(invoice.remaining, money)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            پرداخت‌ها
            <span className="badge badge-gray">{toPersianDigits(account.payments.length)}</span>
          </h2>
          <span className="muted small">
            {hasFilter ? "بر اساس تاریخ پرداخت در بازه انتخابی" : "همه پرداخت‌ها"}
          </span>
        </div>
        {account.payments.length === 0 ? (
          <p className="muted">پرداختی در این بازه نیست.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>صورت‌حساب</th>
                  <th>مبلغ</th>
                  <th>روش</th>
                  <th>پیگیری / شماره چک</th>
                  <th>ثبت‌کننده</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {account.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>{formatJalaliDate(payment.paidOn)}</td>
                    <td>
                      {payment.allocations.map((allocation, index) => (
                        <span key={allocation.invoiceId}>
                          {index > 0 && "، "}
                          <Link className="link" href={`/invoicing/${allocation.invoiceId}`}>
                            {allocation.invoiceNumber}
                          </Link>
                        </span>
                      ))}
                    </td>
                    <td className="price-num">{formatPrice(payment.amount, money)}</td>
                    <td>{paymentMethodLabel(payment.method)}</td>
                    <td dir="ltr">{payment.reference ?? "—"}</td>
                    <td>{payment.receivedByName ?? "—"}</td>
                    <td>
                      <span className={paymentStatusBadgeClass(payment.status)}>
                        {paymentStatusLabel(payment.status)}
                      </span>
                      {payment.status === "returned" && payment.returnedOn && (
                        <div className="muted small">{formatJalaliDate(payment.returnedOn)}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
