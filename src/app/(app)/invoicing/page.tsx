import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { InvoicingNav } from "@/modules/invoicing/components/invoicing-nav";
import { invoiceStatusBadgeClass } from "@/modules/invoicing/format";
import {
  getInvoicingStats,
  listInvoices,
  type InvoiceListParams,
} from "@/modules/invoicing/service";
import { INVOICE_STATUSES, invoiceStatusLabel } from "@/modules/invoicing/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "صورت‌حساب‌های فروش" };

type SearchParams = {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: string;
  created?: string;
  updated?: string;
};

function buildHref(params: SearchParams, page: number): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.status) sp.set("status", params.status);
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/invoicing?${qs}` : "/invoicing";
}

export default async function InvoicingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const actor = await requirePermission("invoicing.view");
  const canManage = hasPermission(actor.permissions, "invoicing.manage");

  const db = await getDb();
  const query: InvoiceListParams = {
    q: params.q ?? "",
    status: params.status ?? "",
    from: params.from ?? "",
    to: params.to ?? "",
    page: Number(params.page ?? "1") || 1,
  };
  const [list, stats] = await Promise.all([listInvoices(db, query), getInvoicingStats(db)]);
  const money = currencyLabel(stats.currency);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">صورت‌حساب‌های فروش</h1>
          <p className="muted">صدور صورت‌حساب از سفارش یا دستی، پیگیری پرداخت‌ها و مانده مشتریان.</p>
        </div>
        {canManage && (
          <Link className="btn btn-primary" href="/invoicing/new">
            صورت‌حساب دستی جدید
          </Link>
        )}
      </header>

      <InvoicingNav active="invoices" />

      {params.created && (
        <p className="alert alert-success" role="status">
          صورت‌حساب ثبت شد.
        </p>
      )}
      {params.updated && (
        <p className="alert alert-success" role="status">
          صورت‌حساب ذخیره شد.
        </p>
      )}

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">صورت‌حساب‌های سرسید گذشته</span>
          <strong className={stats.overdueCount > 0 ? "stat-value stat-danger" : "stat-value"}>
            {toPersianDigits(stats.overdueCount)}
          </strong>
          <span className="muted small">{formatPrice(stats.overdueTotal, money)}</span>
        </div>
        <div className="card stat">
          <span className="stat-label">وصول‌شده این ماه</span>
          <strong className="stat-value">{formatPrice(stats.monthCollected, money)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">مانده کل مشتریان</span>
          <strong className="stat-value">{formatPrice(stats.totalBalance, money)}</strong>
        </div>
      </div>

      <form className="card filters" method="get" action="/invoicing">
        <label className="field">
          <span>جستجو (شماره صورت‌حساب، نام مشتری)</span>
          <input
            className="input"
            name="q"
            defaultValue={params.q ?? ""}
            placeholder="مثلاً INV-1405-0001"
          />
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={params.status ?? ""}>
            <option value="">همه وضعیت‌ها</option>
            {INVOICE_STATUSES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>از تاریخ صدور</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={params.from ?? ""} />
        </label>
        <label className="field">
          <span>تا تاریخ صدور</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={params.to ?? ""} />
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            جستجو
          </button>
          <Link className="btn btn-secondary" href="/invoicing">
            پاک کردن
          </Link>
        </div>
      </form>

      {list.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">صورت‌حسابی پیدا نشد.</p>
          <p className="muted">
            {params.q || params.status || params.from || params.to
              ? "فیلترها را عوض کنید."
              : "از صفحه سفارش صورت‌حساب صادر کنید یا صورت‌حساب دستی بسازید."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>شماره</th>
                  <th>مشتری</th>
                  <th>تاریخ صدور</th>
                  <th>سرسید</th>
                  <th>وضعیت</th>
                  <th>مبلغ نهایی</th>
                  <th>پرداخت‌شده</th>
                  <th>مانده</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link className="link" href={`/invoicing/${invoice.id}`}>
                        {invoice.number}
                      </Link>
                    </td>
                    <td>
                      <Link className="link" href={`/customers/${invoice.customerId}/account`}>
                        {invoice.customerName}
                      </Link>
                    </td>
                    <td>{formatJalaliDate(invoice.issueDate)}</td>
                    <td>
                      {formatJalaliDate(invoice.dueDate)}{" "}
                      {invoice.isOverdue && (
                        <span className="badge badge-red">
                          سرسید گذشته ({toPersianDigits(invoice.daysOverdue)} روز)
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={invoiceStatusBadgeClass(invoice.status)}>
                        {invoiceStatusLabel(invoice.status)}
                      </span>
                    </td>
                    <td className="price-num">
                      {formatPrice(invoice.total, currencyLabel(invoice.currency))}
                    </td>
                    <td className="price-num">{formatPrice(invoice.paid, money)}</td>
                    <td className="price-num">
                      {invoice.status === "cancelled" || invoice.status === "draft"
                        ? "—"
                        : formatPrice(invoice.remaining, money)}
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
            {toPersianDigits(list.total)} صورت‌حساب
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
