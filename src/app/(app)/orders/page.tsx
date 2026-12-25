import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { orderStatusBadgeClass } from "@/modules/orders/format";
import { listOrders } from "@/modules/orders/service";
import { ORDER_STATUSES, orderStatusLabel } from "@/modules/orders/status";

export const metadata: Metadata = { title: "سفارش‌ها" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const actor = await requirePermission("orders.view");
  const canManage = hasPermission(actor.permissions, "orders.manage");
  const sp = await searchParams;

  const q = pick(sp, "q").trim();
  const status = pick(sp, "status");
  const from = pick(sp, "from");
  const to = pick(sp, "to");
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const result = await listOrders(db, { q, status, from, to, page, pageSize: 10 });

  const hasFilter = Boolean(q || status || from || to);
  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/orders?${query}` : "/orders";
  };

  const fromRow = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const toRow = Math.min(result.page * result.pageSize, result.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">سفارش‌ها</h1>
          <p className="muted">
            {hasFilter
              ? `${toPersianDigits(result.total)} نتیجه برای این فیلترها`
              : `${toPersianDigits(result.total)} سفارش ثبت شده است`}
          </p>
        </div>
        <div className="quick-links">
          {hasPermission(actor.permissions, "jobs.update_status") && (
            <Link className="btn btn-secondary" href="/jobs">
              کارهای من
            </Link>
          )}
          {canManage && (
            <Link className="btn btn-primary" href="/orders/new">
              سفارش جدید
            </Link>
          )}
        </div>
      </header>

      <form method="get" action="/orders" className="card filters">
        <label className="field">
          <span>جستجو (شماره، مشتری یا تلفن)</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="مثلاً OR-1405-0001 یا نام مشتری"
          />
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={status}>
            <option value="">همه</option>
            {ORDER_STATUSES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>از تاریخ تحویل</span>
          <input className="input" type="date" dir="ltr" name="from" defaultValue={from} />
        </label>
        <label className="field">
          <span>تا تاریخ تحویل</span>
          <input className="input" type="date" dir="ltr" name="to" defaultValue={to} />
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            اعمال فیلتر
          </button>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/orders">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {hasFilter ? "سفارشی با این فیلترها پیدا نشد." : "هنوز سفارشی ثبت نشده است."}
          </p>
          <p className="muted">
            {hasFilter
              ? "عبارت جستجو یا فیلترها را عوض کنید."
              : "سفارش را دستی بسازید یا یک پیش‌فاکتور تأیید مشتری را به سفارش تبدیل کنید."}
          </p>
          <div className="quick-links">
            {hasFilter && (
              <Link className="btn btn-secondary" href="/orders">
                پاک کردن فیلترها
              </Link>
            )}
            {canManage && !hasFilter && (
              <>
                <Link className="btn btn-primary" href="/orders/new">
                  سفارش جدید
                </Link>
                <Link className="btn btn-secondary" href="/quotes?status=approved">
                  پیش‌فاکتورهای تأییدشده
                </Link>
              </>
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
                  <th>تاریخ ثبت</th>
                  <th>تحویل</th>
                  <th>پیش‌فاکتور</th>
                  <th>کارها</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((order) => (
                  <tr key={order.id} className={order.isOverdue ? "overdue-row" : undefined}>
                    <td>
                      <Link className="link code-cell" href={`/orders/${order.id}`}>
                        {order.number}
                      </Link>
                    </td>
                    <td>{order.customerName}</td>
                    <td>{formatJalaliDate(order.orderDate)}</td>
                    <td>
                      {formatJalaliDate(order.deliveryDate)}
                      {order.isOverdue && (
                        <>
                          {" "}
                          <span className="badge badge-red">دیرکرد</span>
                        </>
                      )}
                    </td>
                    <td>
                      {order.quoteId && order.quoteNumber ? (
                        <Link className="link code-cell" href={`/quotes/${order.quoteId}`}>
                          {order.quoteNumber}
                        </Link>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {toPersianDigits(order.deliveredJobCount)} از{" "}
                      {toPersianDigits(order.jobCount)} تحویل
                    </td>
                    <td>
                      <span className={orderStatusBadgeClass(order.status)}>
                        {orderStatusLabel(order.status)}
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
