import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { PurchasingNav } from "@/modules/purchasing/components/purchasing-nav";
import { purchaseStatusBadgeClass } from "@/modules/purchasing/format";
import {
  getPurchaseStats,
  listPurchaseInvoices,
  type PurchaseInvoiceListParams,
} from "@/modules/purchasing/service";
import { PURCHASE_STATUSES, purchaseStatusLabel } from "@/modules/purchasing/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "فاکتورهای خرید" };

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
  return qs ? `/purchasing?${qs}` : "/purchasing";
}

export default async function PurchasingPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const actor = await requirePermission("purchasing.view");
  const canManage = hasPermission(actor.permissions, "purchasing.manage");

  const db = await getDb();
  const query: PurchaseInvoiceListParams = {
    q: params.q ?? "",
    status: params.status ?? "",
    from: params.from ?? "",
    to: params.to ?? "",
    page: Number(params.page ?? "1") || 1,
  };
  const [list, stats] = await Promise.all([
    listPurchaseInvoices(db, query),
    getPurchaseStats(db),
  ]);
  const money = currencyLabel(stats.currency);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">خرید و تأمین‌کنندگان</h1>
          <p className="muted">فاکتورهای خرید، سفارش‌های منتظر کالا و دریافت کالا.</p>
        </div>
        {canManage && (
          <Link className="btn btn-primary" href="/purchasing/new">
            فاکتور خرید جدید
          </Link>
        )}
      </header>

      <PurchasingNav active="invoices" />

      {params.created && (
        <p className="alert alert-success" role="status">
          فاکتور خرید ثبت شد.
        </p>
      )}
      {params.updated && (
        <p className="alert alert-success" role="status">
          فاکتور خرید ذخیره شد.
        </p>
      )}

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">فاکتورهای منتظر کالا</span>
          <strong className={stats.awaitingGoods > 0 ? "stat-value stat-danger" : "stat-value"}>
            {toPersianDigits(stats.awaitingGoods)}
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">فاکتورهای این ماه</span>
          <strong className="stat-value">{toPersianDigits(stats.monthCount)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">مبلغ خرید این ماه</span>
          <strong className="stat-value">
            {formatPrice(stats.monthTotal, money)}
          </strong>
        </div>
      </div>

      <form className="card filters" method="get" action="/purchasing">
        <label className="field">
          <span>جستجو (شماره فاکتور، تأمین‌کننده، شماره فاکتور تأمین‌کننده)</span>
          <input className="input" name="q" defaultValue={params.q ?? ""} placeholder="مثلاً PO-1405-0001" />
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={params.status ?? ""}>
            <option value="">همه وضعیت‌ها</option>
            {PURCHASE_STATUSES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>از تاریخ فاکتور</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={params.from ?? ""} />
        </label>
        <label className="field">
          <span>تا تاریخ فاکتور</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={params.to ?? ""} />
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            جستجو
          </button>
          <Link className="btn btn-secondary" href="/purchasing">
            پاک کردن
          </Link>
        </div>
      </form>

      {list.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">فاکتوری پیدا نشد.</p>
          <p className="muted">
            {params.q || params.status || params.from || params.to
              ? "فیلترها را عوض کنید."
              : "اولین فاکتور خرید را ثبت کنید."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>شماره</th>
                  <th>تأمین‌کننده</th>
                  <th>شماره فاکتور تأمین‌کننده</th>
                  <th>تاریخ فاکتور</th>
                  <th>تاریخ دریافت</th>
                  <th>وضعیت</th>
                  <th>مبلغ نهایی</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link className="link" href={`/purchasing/${invoice.id}`}>
                        {invoice.number}
                      </Link>
                    </td>
                    <td>{invoice.supplierName}</td>
                    <td dir="ltr">{invoice.supplierInvoiceNumber ?? "—"}</td>
                    <td>{formatJalaliDate(invoice.invoiceDate)}</td>
                    <td>{invoice.receivedDate ? formatJalaliDate(invoice.receivedDate) : "—"}</td>
                    <td>
                      <span className={purchaseStatusBadgeClass(invoice.status)}>
                        {purchaseStatusLabel(invoice.status)}
                      </span>{" "}
                      {invoice.status === "ordered" && (
                        <span className="badge badge-orange">منتظر کالا</span>
                      )}
                    </td>
                    <td className="price-num">
                      {formatPrice(invoice.total, currencyLabel(invoice.currency))}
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
            صفحه {toPersianDigits(list.page)} از {toPersianDigits(list.totalPages)} — {toPersianDigits(list.total)} فاکتور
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
