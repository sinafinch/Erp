import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import { InvoicingNav } from "@/modules/invoicing/components/invoicing-nav";
import { paymentStatusBadgeClass } from "@/modules/invoicing/format";
import { listPayments, type PaymentListParams } from "@/modules/invoicing/service";
import {
  PAYMENT_METHODS,
  paymentMethodLabel,
  paymentStatusLabel,
} from "@/modules/invoicing/validation";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "پرداخت‌ها" };

type SearchParams = {
  q?: string;
  method?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: string;
};

function buildHref(params: SearchParams, page: number): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.method) sp.set("method", params.method);
  if (params.status) sp.set("status", params.status);
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/payments?${qs}` : "/payments";
}

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  await requirePermission("invoicing.view");
  const db = await getDb();
  const money = currencyLabel(await getCurrency(db));

  const query: PaymentListParams = {
    q: params.q ?? "",
    method: params.method ?? "",
    status: params.status ?? "",
    from: params.from ?? "",
    to: params.to ?? "",
    page: Number(params.page ?? "1") || 1,
  };
  const list = await listPayments(db, query);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">پرداخت‌ها</h1>
          <p className="muted">
            همه پرداخت‌های ثبت‌شده روی صورت‌حساب‌ها؛ پرداخت برگشتی حذف نمی‌شود و با وضعیت
            «برگشت‌خورده» می‌ماند.
          </p>
        </div>
      </header>

      <InvoicingNav active="payments" />

      <form className="card filters" method="get" action="/payments">
        <label className="field">
          <span>جستجو (مشتری، شماره پیگیری، شماره صورت‌حساب)</span>
          <input className="input" name="q" defaultValue={params.q ?? ""} placeholder="مثلاً INV-1405-0001" />
        </label>
        <label className="field">
          <span>روش پرداخت</span>
          <select className="input" name="method" defaultValue={params.method ?? ""}>
            <option value="">همه روش‌ها</option>
            {PAYMENT_METHODS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={params.status ?? ""}>
            <option value="">همه وضعیت‌ها</option>
            <option value="active">فعال</option>
            <option value="returned">برگشت‌خورده</option>
          </select>
        </label>
        <label className="field">
          <span>از تاریخ پرداخت</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={params.from ?? ""} />
        </label>
        <label className="field">
          <span>تا تاریخ پرداخت</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={params.to ?? ""} />
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            جستجو
          </button>
          <Link className="btn btn-secondary" href="/payments">
            پاک کردن
          </Link>
        </div>
      </form>

      {list.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">پرداختی پیدا نشد.</p>
          <p className="muted">
            {params.q || params.method || params.status || params.from || params.to
              ? "فیلترها را عوض کنید."
              : "پرداخت‌ها از صفحه صورت‌حساب ثبت می‌شوند."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>مشتری</th>
                  <th>صورت‌حساب</th>
                  <th>مبلغ</th>
                  <th>روش</th>
                  <th>پیگیری / شماره چک</th>
                  <th>سرسید چک</th>
                  <th>ثبت‌کننده</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((payment) => (
                  <tr key={payment.id}>
                    <td>{formatJalaliDate(payment.paidOn)}</td>
                    <td>
                      <Link className="link" href={`/customers/${payment.customerId}/account`}>
                        {payment.customerName}
                      </Link>
                    </td>
                    <td>
                      {payment.allocations.map((allocation, index) => (
                        <span key={allocation.invoiceId}>
                          {index > 0 && "، "}
                          <Link className="link" href={`/invoicing/${allocation.invoiceId}`}>
                            {allocation.invoiceNumber}
                          </Link>
                          {payment.allocations.length > 1
                            ? ` (${formatPrice(allocation.amount, money)})`
                            : ""}
                        </span>
                      ))}
                    </td>
                    <td className="price-num">{formatPrice(payment.amount, money)}</td>
                    <td>{paymentMethodLabel(payment.method)}</td>
                    <td dir="ltr">{payment.reference ?? "—"}</td>
                    <td>{payment.chequeDueDate ? formatJalaliDate(payment.chequeDueDate) : "—"}</td>
                    <td>{payment.receivedByName ?? "—"}</td>
                    <td>
                      <span className={paymentStatusBadgeClass(payment.status)}>
                        {paymentStatusLabel(payment.status)}
                      </span>
                      {payment.status === "returned" && (
                        <div className="muted small">
                          {payment.returnedOn ? formatJalaliDate(payment.returnedOn) : ""}
                          {payment.returnNote ? ` · ${payment.returnNote}` : ""}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {list.totalPages > 1 && (
        <nav className="pagination" aria-label="صفحه‌ها">
          {list.page > 1 && (
            <Link className="btn btn-secondary btn-small" href={buildHref(params, list.page - 1)}>
              قبلی
            </Link>
          )}
          <span className="muted small">
            صفحه {toPersianDigits(list.page)} از {toPersianDigits(list.totalPages)} —{" "}
            {toPersianDigits(list.total)} پرداخت
          </span>
          {list.page < list.totalPages && (
            <Link className="btn btn-secondary btn-small" href={buildHref(params, list.page + 1)}>
              بعدی
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
