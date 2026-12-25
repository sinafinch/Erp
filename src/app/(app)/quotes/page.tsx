import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { quoteStatusBadgeClass } from "@/modules/quotes/format";
import { listQuotes } from "@/modules/quotes/service";
import { QUOTE_STATUSES, quoteStatusLabel } from "@/modules/quotes/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "پیش‌فاکتورها" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const actor = await requirePermission("quotes.view");
  const canManage = hasPermission(actor.permissions, "quotes.manage");
  const sp = await searchParams;

  const q = pick(sp, "q").trim();
  const status = pick(sp, "status");
  const from = pick(sp, "from");
  const to = pick(sp, "to");
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const result = await listQuotes(db, { q, status, from, to, page, pageSize: 10 });

  const hasFilter = Boolean(q || status || from || to);
  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/quotes?${query}` : "/quotes";
  };

  const fromRow = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const toRow = Math.min(result.page * result.pageSize, result.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">پیش‌فاکتورها</h1>
          <p className="muted">
            {hasFilter
              ? `${toPersianDigits(result.total)} نتیجه برای این فیلترها`
              : `${toPersianDigits(result.total)} پیش‌فاکتور ثبت شده است`}
          </p>
        </div>
        <div className="quick-links">
          {canManage && (
            <Link className="btn btn-secondary" href="/settings">
              تنظیمات
            </Link>
          )}
          {canManage && (
            <Link className="btn btn-primary" href="/quotes/new">
              پیش‌فاکتور جدید
            </Link>
          )}
        </div>
      </header>

      <form method="get" action="/quotes" className="card filters">
        <label className="field">
          <span>جستجو (شماره یا مشتری)</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="مثلاً QT-1405-0001 یا نام مشتری"
          />
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={status}>
            <option value="">همه</option>
            {QUOTE_STATUSES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>از تاریخ صدور</span>
          <input className="input" type="date" dir="ltr" name="from" defaultValue={from} />
        </label>
        <label className="field">
          <span>تا تاریخ صدور</span>
          <input className="input" type="date" dir="ltr" name="to" defaultValue={to} />
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            اعمال فیلتر
          </button>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/quotes">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {hasFilter ? "پیش‌فاکتوری با این فیلترها پیدا نشد." : "هنوز پیش‌فاکتوری ثبت نشده است."}
          </p>
          <p className="muted">
            {hasFilter
              ? "عبارت جستجو یا فیلترها را عوض کنید."
              : "اولین پیش‌فاکتور را بسازید تا اینجا نمایش داده شود."}
          </p>
          <div className="quick-links">
            {hasFilter && (
              <Link className="btn btn-secondary" href="/quotes">
                پاک کردن فیلترها
              </Link>
            )}
            {canManage && !hasFilter && (
              <Link className="btn btn-primary" href="/quotes/new">
                ساختن پیش‌فاکتور
              </Link>
            )}
          </div>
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
                  <th>اعتبار تا</th>
                  <th>لیست قیمت</th>
                  <th>مبلغ نهایی</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((quote) => (
                  <tr key={quote.id}>
                    <td>
                      <Link className="link code-cell" href={`/quotes/${quote.id}`}>
                        {quote.number}
                      </Link>
                    </td>
                    <td>{quote.customerName}</td>
                    <td>{formatJalaliDate(quote.issueDate)}</td>
                    <td>{formatJalaliDate(quote.validUntil)}</td>
                    <td>{quote.priceListName}</td>
                    <td className="price-num">
                      {formatPrice(quote.total, currencyLabel(quote.currency))}
                    </td>
                    <td>
                      <span className={quoteStatusBadgeClass(quote.status)}>
                        {quoteStatusLabel(quote.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {result.items.length > 0 && (
        <nav className="pagination" aria-label="صفحه‌بندی">
          {result.page > 1 ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(result.page - 1)}>
              صفحه قبل
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه قبل</span>
          )}
          <span className="muted small">
            نمایش {toPersianDigits(fromRow)} تا {toPersianDigits(toRow)} از{" "}
            {toPersianDigits(result.total)} · صفحه {toPersianDigits(result.page)} از{" "}
            {toPersianDigits(result.totalPages)}
          </span>
          {result.page < result.totalPages ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(result.page + 1)}>
              صفحه بعد
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه بعد</span>
          )}
        </nav>
      )}
    </div>
  );
}
