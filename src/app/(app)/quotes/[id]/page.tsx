import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { ChangeStatusForm } from "@/modules/quotes/components/change-status-form";
import { DuplicateButton } from "@/modules/quotes/components/duplicate-button";
import {
  formatPercent,
  formatQuantity,
  printSpecSummary,
  quoteStatusBadgeClass,
} from "@/modules/quotes/format";
import { getOrderByQuoteId } from "@/modules/orders/service";
import { getQuote } from "@/modules/quotes/service";
import { quoteStatusLabel } from "@/modules/quotes/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "پیش‌فاکتور" };

export default async function QuoteDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; copied?: string }>;
}) {
  const { id } = await params;
  const { created, copied } = await searchParams;
  const actor = await requirePermission("quotes.view");
  const canManage = hasPermission(actor.permissions, "quotes.manage");

  const db = await getDb();
  const quote = await getQuote(db, id);
  if (!quote) notFound();
  const order = quote.status === "converted" ? await getOrderByQuoteId(db, quote.id) : null;
  const canConvert =
    canManage && hasPermission(actor.permissions, "orders.manage") && quote.status === "approved";

  const money = currencyLabel(quote.currency);
  const discountLabel =
    quote.discountType === "percent"
      ? formatPercent(quote.discountValue / 100)
      : formatPrice(quote.discountValue, money);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">پیش‌فاکتور {quote.number}</h1>
            <span className={quoteStatusBadgeClass(quote.status)}>
              {quoteStatusLabel(quote.status)}
            </span>
          </div>
          <p className="muted">
            {quote.customerName} · صدور {formatJalaliDate(quote.issueDate)}
            {quote.validUntil ? ` · اعتبار تا ${formatJalaliDate(quote.validUntil)}` : ""}
          </p>
        </div>
        <div className="quick-links">
          {canManage && quote.status === "draft" && (
            <Link className="btn btn-primary" href={`/quotes/${quote.id}/edit`}>
              ویرایش
            </Link>
          )}
          {canConvert && (
            <Link className="btn btn-primary" href={`/quotes/${quote.id}/convert`}>
              تبدیل به سفارش
            </Link>
          )}
          {order && (
            <Link className="btn btn-primary" href={`/orders/${order.id}`}>
              مشاهده سفارش {order.number}
            </Link>
          )}
          {canManage && <DuplicateButton quoteId={quote.id} />}
          <a
            className="btn btn-secondary"
            href={`/quotes/${quote.id}/print`}
            target="_blank"
            rel="noreferrer"
          >
            چاپ / PDF
          </a>
          <Link className="btn btn-secondary" href="/quotes">
            بازگشت
          </Link>
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          پیش‌فاکتور ساخته شد.
        </p>
      )}
      {copied && (
        <p className="alert alert-success" role="status">
          رونوشت پیش‌فاکتور ساخته شد.
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات پیش‌فاکتور</h2>
          <span className="muted small">جمع‌ها در سرور حساب شده‌اند</span>
        </div>
        <dl className="kv">
          <div>
            <dt>شماره</dt>
            <dd dir="ltr" style={{ textAlign: "right" }}>
              {quote.number}
            </dd>
          </div>
          <div>
            <dt>مشتری</dt>
            <dd>
              <Link href={`/customers/${quote.customerId}`}>{quote.customerName}</Link>
            </dd>
          </div>
          <div>
            <dt>لیست قیمت</dt>
            <dd>{quote.priceListName}</dd>
          </div>
          <div>
            <dt>تاریخ صدور</dt>
            <dd>{formatJalaliDate(quote.issueDate)}</dd>
          </div>
          <div>
            <dt>تاریخ اعتبار</dt>
            <dd>{formatJalaliDate(quote.validUntil)}</dd>
          </div>
          <div>
            <dt>وضعیت</dt>
            <dd>
              <span className={quoteStatusBadgeClass(quote.status)}>
                {quoteStatusLabel(quote.status)}
              </span>
            </dd>
          </div>
          <div className="kv-wide">
            <dt>توضیحات</dt>
            <dd className="pre-line">{quote.notes ?? "—"}</dd>
          </div>
          <div>
            <dt>ساخته‌شده</dt>
            <dd>
              {quote.createdByName ?? "—"} · {formatDateTime(quote.createdAt)}
            </dd>
          </div>
          <div>
            <dt>آخرین ویرایش</dt>
            <dd>
              {quote.updatedByName ?? "—"} · {formatDateTime(quote.updatedAt)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            سطرها
            <span className="badge badge-gray">{toPersianDigits(quote.lines.length)} سطر</span>
          </h2>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>شرح</th>
                <th>تعداد</th>
                <th>واحد</th>
                <th>قیمت واحد</th>
                <th>تخفیف٪</th>
                <th>ضایعات٪</th>
                <th>مبلغ</th>
              </tr>
            </thead>
            <tbody>
              {quote.lines.map((line, index) => {
                const specs = printSpecSummary(line);
                return (
                  <tr key={line.id}>
                    <td className="row-num">{toPersianDigits(index + 1)}</td>
                    <td>
                      <span className="line-desc">{line.description}</span>
                      <span className="item-sub">
                        {line.itemCode} · {line.itemName}
                      </span>
                      {specs && <span className="item-sub">{specs}</span>}
                      {line.priceReason && (
                        <span className="item-sub">
                          قیمت دستی: {line.priceReason} (قیمت لیست:{" "}
                          {formatPrice(line.listUnitPrice, money)})
                        </span>
                      )}
                    </td>
                    <td>{formatQuantity(line.quantity)}</td>
                    <td>{unitLabel(line.unit)}</td>
                    <td className="price-num">{formatPrice(line.unitPrice, money)}</td>
                    <td>{line.discountPercent > 0 ? formatPercent(line.discountPercent) : "—"}</td>
                    <td>{line.wastePercent > 0 ? formatPercent(line.wastePercent) : "—"}</td>
                    <td className="price-num">{formatPrice(line.amount, money)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          واحد در زمان ثبت از کاتالوگ گرفته شده است.
        </p>
      </section>

      <div className="quote-detail-bottom">
        <section className="card">
          <h2 className="card-title">جمع‌ها</h2>
          <dl className="summary-list">
            <div>
              <dt>جمع سطرها</dt>
              <dd>{formatPrice(quote.subtotal, money)}</dd>
            </div>
            <div>
              <dt>
                تخفیف کل
                {quote.discountAmount > 0 ? ` (${discountLabel})` : ""}
              </dt>
              <dd>
                {quote.discountAmount > 0 ? "− " : ""}
                {formatPrice(quote.discountAmount, money)}
              </dd>
            </div>
            <div>
              <dt>
                مالیات بر ارزش افزوده{" "}
                {quote.taxRate > 0 ? `(${toPersianDigits(quote.taxRate)}٪)` : "(خاموش)"}
              </dt>
              <dd>{formatPrice(quote.taxAmount, money)}</dd>
            </div>
            <div className="summary-total">
              <dt>مبلغ نهایی</dt>
              <dd>{formatPrice(quote.total, money)}</dd>
            </div>
          </dl>
        </section>

        <div className="stack-lg">
          {canManage && (
            <section className="card">
              <h2 className="card-title">تغییر وضعیت</h2>
              <ChangeStatusForm quoteId={quote.id} status={quote.status} />
            </section>
          )}

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">سابقه وضعیت</h2>
              <span className="muted small">جدیدترین تغییر در بالا</span>
            </div>
            <ol className="timeline">
              {quote.history.map((entry) => (
                <li key={entry.id}>
                  <div className="timeline-head">
                    <span className={quoteStatusBadgeClass(entry.toStatus)}>
                      {quoteStatusLabel(entry.toStatus)}
                    </span>
                    <span className="timeline-meta">
                      {entry.changedByName ?? "کاربر حذف‌شده"} · {formatDateTime(entry.changedAt)}
                    </span>
                  </div>
                  <p className="timeline-summary">
                    {entry.fromStatus
                      ? `از «${quoteStatusLabel(entry.fromStatus)}» به «${quoteStatusLabel(entry.toStatus)}»`
                      : `ایجاد پیش‌فاکتور با وضعیت «${quoteStatusLabel(entry.toStatus)}»`}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
