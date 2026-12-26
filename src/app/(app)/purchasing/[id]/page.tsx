import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import {
  formatDateTime,
  formatJalaliDate,
  todayIsoDate,
  toPersianDigits,
} from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatNumber, formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { formatQuantity, formatSignedQuantity } from "@/modules/inventory/format";
import { transactionTypeBadgeClass, transactionTypeLabel } from "@/modules/inventory/status";
import { PurchasingNav } from "@/modules/purchasing/components/purchasing-nav";
import { ChangeStatusForm } from "@/modules/purchasing/components/status-form";
import { formatPurchasePercent, purchaseStatusBadgeClass } from "@/modules/purchasing/format";
import { getPurchaseInvoice } from "@/modules/purchasing/service";
import {
  allowedPurchaseTransitions,
  purchaseStatusLabel,
  type PurchaseStatus,
} from "@/modules/purchasing/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "فاکتور خرید" };

export default async function PurchaseInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const { id } = await params;
  const { created, updated } = await searchParams;
  const actor = await requirePermission("purchasing.view");
  const canManage = hasPermission(actor.permissions, "purchasing.manage");
  const canReceive = hasPermission(actor.permissions, "purchasing.receive");

  const db = await getDb();
  const invoice = await getPurchaseInvoice(db, id);
  if (!invoice) notFound();

  const money = currencyLabel(invoice.currency);
  const targets: PurchaseStatus[] = allowedPurchaseTransitions(invoice.status).filter((target) =>
    target === "received" ? canManage || canReceive : canManage,
  );
  const canEdit = canManage && invoice.status !== "cancelled";
  const hasStockRows = invoice.transactions.length > 0;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">فاکتور خرید {invoice.number}</h1>
            <span className={purchaseStatusBadgeClass(invoice.status)}>
              {purchaseStatusLabel(invoice.status)}
            </span>
            {invoice.status === "ordered" && <span className="badge badge-orange">منتظر کالا</span>}
          </div>
          <p className="muted">
            تأمین‌کننده:{" "}
            <Link className="link" href={`/purchasing/suppliers/${invoice.supplierId}`}>
              {invoice.supplierName}
            </Link>
            {" — "}
            تاریخ فاکتور: {formatJalaliDate(invoice.invoiceDate)}
          </p>
        </div>
        <div className="quick-links">
          {canEdit && (
            <Link className="btn btn-secondary" href={`/purchasing/${invoice.id}/edit`}>
              ویرایش فاکتور
            </Link>
          )}
          <Link className="btn btn-secondary" href="/purchasing">
            فهرست فاکتورها
          </Link>
        </div>
      </header>

      <PurchasingNav active="invoices" />

      {created && (
        <p className="alert alert-success" role="status">
          فاکتور خرید ثبت شد. شماره فاکتور: {invoice.number}
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          تغییرات فاکتور ذخیره شد.
        </p>
      )}

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">اطلاعات فاکتور</h2>
          </div>
          <dl className="kv">
            <dt>شماره فاکتور</dt>
            <dd dir="ltr">{invoice.number}</dd>
            <dt>تأمین‌کننده</dt>
            <dd>
              <Link className="link" href={`/purchasing/suppliers/${invoice.supplierId}`}>
                {invoice.supplierName}
              </Link>{" "}
              <span className="muted small">({invoice.supplierCode})</span>
            </dd>
            <dt>شماره فاکتور تأمین‌کننده</dt>
            <dd dir="ltr">{invoice.supplierInvoiceNumber ?? "—"}</dd>
            <dt>تاریخ فاکتور</dt>
            <dd>{formatJalaliDate(invoice.invoiceDate)}</dd>
            <dt>تاریخ دریافت</dt>
            <dd>{invoice.receivedDate ? formatJalaliDate(invoice.receivedDate) : "—"}</dd>
            <dt>انبار پیش‌فرض</dt>
            <dd>{invoice.warehouseName}</dd>
            <dt>وضعیت</dt>
            <dd>{purchaseStatusLabel(invoice.status)}</dd>
            <dt>توضیحات</dt>
            <dd>{invoice.notes ?? "—"}</dd>
            <dt>ثبت‌کننده</dt>
            <dd>
              {invoice.createdByName ?? "—"}
              {invoice.updatedByName && invoice.updatedByName !== invoice.createdByName && (
                <span className="muted small"> — آخرین ویرایش: {invoice.updatedByName}</span>
              )}
            </dd>
          </dl>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">جمع‌ها</h2>
            <span className="muted small">{money}</span>
          </div>
          <dl className="totals-box">
            <div className="totals-row">
              <dt>جمع سطرها</dt>
              <dd>{formatNumber(invoice.subtotal)}</dd>
            </div>
            <div className="totals-row">
              <dt>تخفیف کل</dt>
              <dd>{formatNumber(invoice.discountAmount)}</dd>
            </div>
            <div className="totals-row">
              <dt>مالیات ({formatPurchasePercent(invoice.taxRate)})</dt>
              <dd>{formatNumber(invoice.taxAmount)}</dd>
            </div>
            <div className="totals-row totals-final">
              <dt>مبلغ نهایی</dt>
              <dd>{formatPrice(invoice.total, money)}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="card table-card">
        <div className="card-head">
          <h2 className="card-title">سطرهای فاکتور</h2>
          <span className="muted small">{toPersianDigits(invoice.lines.length)} سطر</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>کالا</th>
                <th>شرح</th>
                <th>تعداد</th>
                <th>قیمت واحد</th>
                <th>تخفیف</th>
                <th>انبار سطر</th>
                <th>مبلغ سطر</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line, index) => (
                <tr key={line.id}>
                  <td className="row-num">{toPersianDigits(index + 1)}</td>
                  <td>
                    <Link className="link" href={`/inventory/items/${line.itemId}`}>
                      {line.itemName}
                    </Link>
                    <div className="muted small">
                      {line.itemCode}
                      {line.trackInventory ? "" : " — بدون انبارداری"}
                    </div>
                  </td>
                  <td>{line.description}</td>
                  <td className="qty-num">
                    {formatQuantity(line.quantity)} {unitLabel(line.unit)}
                  </td>
                  <td className="price-num">{formatNumber(line.unitPrice)}</td>
                  <td>{line.discountPercent > 0 ? formatPurchasePercent(line.discountPercent) : "—"}</td>
                  <td>{line.warehouseName}</td>
                  <td className="price-num">{formatNumber(line.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {targets.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">تغییر وضعیت</h2>
          </div>
          <ChangeStatusForm invoiceId={invoice.id} targets={targets} todayIso={todayIsoDate()} />
        </section>
      )}

      <section className="card table-card">
        <div className="card-head">
          <h2 className="card-title">گردش‌های انباری این فاکتور</h2>
          <Link className="link small" href="/inventory/transactions">
            همه گردش‌ها
          </Link>
        </div>
        {!hasStockRows ? (
          <p className="muted" style={{ padding: "0 16px 16px" }}>
            {invoice.status === "received"
              ? "این فاکتور هیچ سطر انبارداری‌شده‌ای ندارد، پس گردشی ساخته نشده است."
              : "هنوز گردشی ساخته نشده است. با وضعیت «دریافت‌شده» برای هر سطر کالای انبارداری‌شده یک گردش «ورود (خرید)» در انبار همان سطر ساخته می‌شود."}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table transactions-table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>کالا</th>
                  <th>انبار</th>
                  <th>نوع گردش</th>
                  <th>تعداد</th>
                  <th>کاربر</th>
                  <th>توضیح</th>
                </tr>
              </thead>
              <tbody>
                {invoice.transactions.map((tx) => (
                  <tr key={tx.id} className={tx.reversedById ? "low-row" : undefined}>
                    <td>{formatJalaliDate(tx.occurredOn)}</td>
                    <td>
                      <Link className="link" href={`/inventory/items/${tx.itemId}`}>
                        {tx.itemName}
                      </Link>
                      <div className="muted small">{tx.itemCode}</div>
                    </td>
                    <td>{tx.warehouseName}</td>
                    <td>
                      <span className={transactionTypeBadgeClass(tx.type)}>
                        {transactionTypeLabel(tx.type)}
                      </span>{" "}
                      {tx.reversedById && <span className="badge badge-gray">معکوس‌شده</span>}
                    </td>
                    <td className={tx.quantity < 0 ? "qty-num qty-neg" : "qty-num qty-pos"}>
                      {formatSignedQuantity(tx.quantity)} {unitLabel(tx.unit)}
                    </td>
                    <td>{tx.createdByName ?? "—"}</td>
                    <td>{tx.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">سابقه وضعیت</h2>
        </div>
        <ul className="timeline">
          {invoice.history.map((entry) => (
            <li key={entry.id}>
              <div className="timeline-head">
                <strong>
                  {entry.fromStatus
                    ? `${purchaseStatusLabel(entry.fromStatus)} ← ${purchaseStatusLabel(entry.toStatus)}`
                    : `ثبت فاکتور (${purchaseStatusLabel(entry.toStatus)})`}
                </strong>
                <span className="timeline-meta">
                  {entry.changedByName ?? "—"} — {formatDateTime(entry.changedAt)}
                </span>
              </div>
              {entry.note && <p className="timeline-summary">{entry.note}</p>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
