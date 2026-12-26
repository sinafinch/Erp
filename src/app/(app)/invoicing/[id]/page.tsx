import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatNumber, formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { PaymentForm } from "@/modules/invoicing/components/payment-form";
import { InvoiceStatusForm } from "@/modules/invoicing/components/invoice-status-form";
import { ReturnPaymentButton } from "@/modules/invoicing/components/return-payment-button";
import {
  formatInvoicePercent,
  invoiceStatusBadgeClass,
  paymentStatusBadgeClass,
} from "@/modules/invoicing/format";
import { getInvoice } from "@/modules/invoicing/service";
import {
  invoiceStatusLabel,
  manualInvoiceTargets,
  paymentMethodLabel,
  paymentStatusLabel,
} from "@/modules/invoicing/validation";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "صورت‌حساب" };

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; updated?: string; fromOrder?: string }>;
}) {
  const { id } = await params;
  const { created, updated, fromOrder } = await searchParams;
  const actor = await requirePermission("invoicing.view");
  const canManage = hasPermission(actor.permissions, "invoicing.manage");
  const canReceive = hasPermission(actor.permissions, "payments.receive");

  const db = await getDb();
  const invoice = await getInvoice(db, id);
  if (!invoice) notFound();

  const money = currencyLabel(invoice.currency);
  const canEdit = canManage && invoice.status === "draft";
  const canChangeStatus = canManage && manualInvoiceTargets(invoice.status).length > 0;
  const canPay =
    canReceive &&
    invoice.status !== "draft" &&
    invoice.status !== "cancelled" &&
    invoice.remaining > 0;
  const canReturn = canReceive || canManage;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">صورت‌حساب {invoice.number}</h1>
            <span className={invoiceStatusBadgeClass(invoice.status)}>
              {invoiceStatusLabel(invoice.status)}
            </span>
            {invoice.isOverdue && (
              <span className="badge badge-red">
                سرسید گذشته ({toPersianDigits(invoice.daysOverdue)} روز)
              </span>
            )}
          </div>
          <p className="muted">
            مشتری: {invoice.customerName} · صدور {formatJalaliDate(invoice.issueDate)} · سرسید{" "}
            {formatJalaliDate(invoice.dueDate)}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/invoices/${invoice.id}/print`}>
            چاپ صورت‌حساب
          </Link>
          <Link className="btn btn-secondary" href={`/invoices/${invoice.id}/receipt`}>
            چاپ فیش حرارتی
          </Link>
          {canEdit && (
            <Link className="btn btn-primary" href={`/invoicing/${invoice.id}/edit`}>
              ویرایش پیش‌نویس
            </Link>
          )}
          <Link className="btn btn-secondary" href="/invoicing">
            بازگشت
          </Link>
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          {fromOrder ? "صورت‌حساب از سفارش صادر شد." : "پیش‌نویس صورت‌حساب ساخته شد."}
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          صورت‌حساب ذخیره شد.
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات صورت‌حساب</h2>
        </div>
        <dl className="kv">
          <div>
            <dt>شماره</dt>
            <dd dir="ltr" style={{ textAlign: "right" }}>
              {invoice.number}
            </dd>
          </div>
          <div>
            <dt>مشتری</dt>
            <dd>
              <Link href={`/customers/${invoice.customerId}`}>{invoice.customerName}</Link>{" "}
              <Link className="link small" href={`/customers/${invoice.customerId}/account`}>
                (حساب مشتری)
              </Link>
            </dd>
          </div>
          <div>
            <dt>تاریخ صدور</dt>
            <dd>{formatJalaliDate(invoice.issueDate)}</dd>
          </div>
          <div>
            <dt>تاریخ سرسید</dt>
            <dd>
              {formatJalaliDate(invoice.dueDate)}
              {invoice.isOverdue && (
                <>
                  {" "}
                  <span className="badge badge-red">
                    {toPersianDigits(invoice.daysOverdue)} روز تأخیر
                  </span>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>سفارش مرتبط</dt>
            <dd>
              {invoice.orderId && invoice.orderNumber ? (
                <Link href={`/orders/${invoice.orderId}`}>{invoice.orderNumber}</Link>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt>کار مرتبط</dt>
            <dd>{invoice.jobDescription ?? "—"}</dd>
          </div>
          <div>
            <dt>وضعیت</dt>
            <dd>
              <span className={invoiceStatusBadgeClass(invoice.status)}>
                {invoiceStatusLabel(invoice.status)}
              </span>
            </dd>
          </div>
          <div>
            <dt>ثبت‌کننده</dt>
            <dd>{invoice.createdByName ?? "—"}</dd>
          </div>
          <div>
            <dt>آخرین ویرایش</dt>
            <dd>
              {invoice.updatedByName ?? "—"} · {formatDateTime(invoice.updatedAt)}
            </dd>
          </div>
          {invoice.issuedAt && (
            <div>
              <dt>زمان صدور</dt>
              <dd>{formatDateTime(invoice.issuedAt)}</dd>
            </div>
          )}
          {invoice.cancelledAt && (
            <div>
              <dt>زمان لغو</dt>
              <dd>{formatDateTime(invoice.cancelledAt)}</dd>
            </div>
          )}
          <div className="kv-wide">
            <dt>توضیحات</dt>
            <dd className="pre-line">{invoice.notes ?? "—"}</dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            سطرها
            <span className="badge badge-gray">{toPersianDigits(invoice.lines.length)} سطر</span>
          </h2>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>شرح</th>
                <th>کالا</th>
                <th>تعداد</th>
                <th>واحد</th>
                <th>قیمت واحد</th>
                <th>تخفیف</th>
                <th>مبلغ سطر</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line, index) => (
                <tr key={line.id}>
                  <td className="row-num">{toPersianDigits(index + 1)}</td>
                  <td>{line.description}</td>
                  <td>{line.itemName ? `${line.itemName}${line.itemCode ? ` (${line.itemCode})` : ""}` : "—"}</td>
                  <td>{formatNumber(line.quantity)}</td>
                  <td>{unitLabel(line.unit)}</td>
                  <td className="price-num">{formatPrice(line.unitPrice, money)}</td>
                  <td>{line.discountPercent > 0 ? formatInvoicePercent(line.discountPercent) : "—"}</td>
                  <td className="price-num">{formatPrice(line.amount, money)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="totals-box">
          <div className="totals-row">
            <dt>جمع سطرها</dt>
            <dd>{formatPrice(invoice.subtotal, money)}</dd>
          </div>
          <div className="totals-row">
            <dt>تخفیف کل</dt>
            <dd>{invoice.discountAmount > 0 ? `− ${formatPrice(invoice.discountAmount, money)}` : "—"}</dd>
          </div>
          <div className="totals-row">
            <dt>مالیات ({formatInvoicePercent(invoice.taxRate)})</dt>
            <dd>{formatPrice(invoice.taxAmount, money)}</dd>
          </div>
          <div className="totals-row totals-final">
            <dt>مبلغ نهایی</dt>
            <dd>{formatPrice(invoice.total, money)}</dd>
          </div>
          {invoice.status !== "draft" && invoice.status !== "cancelled" && (
            <>
              <div className="totals-row">
                <dt>پرداخت‌شده</dt>
                <dd>{formatPrice(invoice.paid, money)}</dd>
              </div>
              <div className="totals-row totals-final">
                <dt>مانده</dt>
                <dd>{formatPrice(invoice.remaining, money)}</dd>
              </div>
            </>
          )}
        </dl>
      </section>

      {canChangeStatus && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">تغییر وضعیت</h2>
            <span className="muted small">
              وضعیت‌های «بخشی‌پرداخت‌شده» و «پرداخت‌شده» از جمع پرداخت‌ها به دست می‌آیند.
            </span>
          </div>
          <InvoiceStatusForm invoiceId={invoice.id} status={invoice.status} />
          {invoice.status === "draft" && (
            <p className="muted small">پیش‌نویس تا وقتی صادر نشده، پرداخت نمی‌گیرد.</p>
          )}
        </section>
      )}

      {invoice.status === "issued" && invoice.paid > 0 && canChangeStatus && null}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            پرداخت‌ها
            <span className="badge badge-gray">{toPersianDigits(invoice.payments.length)} پرداخت</span>
          </h2>
          <span className="muted small">
            پرداخت برگشتی حذف نمی‌شود و با وضعیت «برگشت‌خورده» می‌ماند.
          </span>
        </div>

        {invoice.payments.length === 0 ? (
          <p className="muted">هنوز پرداختی برای این صورت‌حساب ثبت نشده است.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>مبلغ</th>
                  <th>روش</th>
                  <th>پیگیری / شماره چک</th>
                  <th>سرسید چک</th>
                  <th>ثبت‌کننده</th>
                  <th>وضعیت</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invoice.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>{formatJalaliDate(payment.paidOn)}</td>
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
                          {payment.returnedByName ? ` · ${payment.returnedByName}` : ""}
                          {payment.returnNote ? ` · ${payment.returnNote}` : ""}
                        </div>
                      )}
                      {payment.notes && <div className="muted small">{payment.notes}</div>}
                    </td>
                    <td>
                      {payment.status === "active" && canReturn && (
                        <ReturnPaymentButton
                          paymentId={payment.id}
                          paidOn={payment.paidOn}
                          today={todayIsoDate()}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canPay && (
          <div className="sub-card">
            <h3 className="card-title">ثبت پرداخت جدید</h3>
            <PaymentForm
              invoiceId={invoice.id}
              remaining={invoice.remaining}
              today={todayIsoDate()}
              currencyLabel={money}
            />
          </div>
        )}
        {!canReceive && invoice.status !== "draft" && invoice.status !== "cancelled" && invoice.remaining > 0 && (
          <p className="muted small">ثبت پرداخت با کاربری است که دسترسی «ثبت پرداخت» دارد.</p>
        )}
        {invoice.status === "cancelled" && (
          <p className="muted small">صورت‌حساب لغو‌شده پرداخت نمی‌گیرد.</p>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">سابقه وضعیت</h2>
          <span className="muted small">جدیدترین تغییر در بالا</span>
        </div>
        <ol className="timeline">
          {invoice.history.map((entry) => (
            <li key={entry.id}>
              <div className="timeline-head">
                <span className={invoiceStatusBadgeClass(entry.toStatus)}>
                  {invoiceStatusLabel(entry.toStatus)}
                </span>
                <span className="timeline-meta">
                  {entry.changedByName ?? "کاربر حذف‌شده"} · {formatDateTime(entry.changedAt)}
                </span>
              </div>
              <p className="timeline-summary">
                {entry.fromStatus
                  ? `از «${invoiceStatusLabel(entry.fromStatus)}» به «${invoiceStatusLabel(entry.toStatus)}»`
                  : `ایجاد صورت‌حساب با وضعیت «${invoiceStatusLabel(entry.toStatus)}»`}
                {entry.note ? ` · ${entry.note}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
