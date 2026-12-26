import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { formatInvoicePercent, invoiceStatusBadgeClass } from "@/modules/invoicing/format";
import { getInvoice } from "@/modules/invoicing/service";
import { invoiceStatusLabel, paymentMethodLabel } from "@/modules/invoicing/validation";
import { PrintButton } from "@/modules/quotes/components/print-button";
import { currencyLabel, getShopInfo } from "@/modules/settings/service";

export const metadata: Metadata = { title: "چاپ صورت‌حساب" };

export default async function InvoicePrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("invoicing.view");
  const { id } = await params;

  const db = await getDb();
  const [invoice, shop] = await Promise.all([getInvoice(db, id), getShopInfo(db)]);
  if (!invoice) notFound();

  const money = currencyLabel(invoice.currency);
  const activePayments = invoice.payments.filter((payment) => payment.status === "active");

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <PrintButton />
        <Link className="btn btn-secondary" href={`/invoices/${invoice.id}/receipt`}>
          نسخه فیش حرارتی
        </Link>
        <Link className="btn btn-secondary" href={`/invoicing/${invoice.id}`}>
          بازگشت به صورت‌حساب
        </Link>
        <span className="muted small">برای ذخیره PDF، در پنجره چاپ «Save as PDF» را انتخاب کنید.</span>
      </div>

      <article className="print-sheet">
        <header className="print-letterhead">
          <div className="print-brand">
            {shop.logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.logo} alt="" className="print-logo" />
            )}
            <div>
              <h1>{shop.name}</h1>
              {shop.address && <p>{shop.address}</p>}
              {shop.phone && <p dir="ltr">{shop.phone}</p>}
            </div>
          </div>
          <div className="print-meta">
            <strong>صورت‌حساب فروش</strong>
            <span>
              شماره: <b dir="ltr">{invoice.number}</b>
            </span>
            <span>تاریخ صدور: {formatJalaliDate(invoice.issueDate)}</span>
            <span>تاریخ سرسید: {formatJalaliDate(invoice.dueDate)}</span>
            {invoice.orderNumber && <span>سفارش: {invoice.orderNumber}</span>}
            <span className={invoiceStatusBadgeClass(invoice.status)}>
              {invoiceStatusLabel(invoice.status)}
            </span>
          </div>
        </header>

        <section className="print-parties">
          <div>
            <h2>مشتری</h2>
            <p>
              <strong>{invoice.customerName}</strong>{" "}
              {invoice.customerType === "company" ? "(حقوقی)" : "(حقیقی)"}
            </p>
            {invoice.customerEconomicCode && (
              <p>شناسه ملی / کد اقتصادی: {invoice.customerEconomicCode}</p>
            )}
            {(invoice.customerMobile || invoice.customerPhone) && (
              <p>تلفن: {invoice.customerMobile ?? invoice.customerPhone}</p>
            )}
            {invoice.customerAddress && (
              <p>
                آدرس: {invoice.customerCity ? `${invoice.customerCity}، ` : ""}
                {invoice.customerAddress}
              </p>
            )}
          </div>
          <div>
            <h2>وضعیت پرداخت</h2>
            {invoice.status === "draft" || invoice.status === "cancelled" ? (
              <p>{invoiceStatusLabel(invoice.status)}</p>
            ) : (
              <>
                <p>مبلغ نهایی: {formatPrice(invoice.total, money)}</p>
                <p>پرداخت‌شده: {formatPrice(invoice.paid, money)}</p>
                <p>
                  <strong>مانده: {formatPrice(invoice.remaining, money)}</strong>
                </p>
              </>
            )}
          </div>
        </section>

        <table className="print-table">
          <thead>
            <tr>
              <th>ردیف</th>
              <th>شرح کالا / خدمت</th>
              <th>تعداد</th>
              <th>واحد</th>
              <th>قیمت واحد</th>
              <th>تخفیف</th>
              <th>مبلغ</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line, index) => (
              <tr key={line.id}>
                <td>{toPersianDigits(index + 1)}</td>
                <td>
                  <span className="print-desc">{line.description}</span>
                  {line.itemCode && <span className="print-specs">کد کالا: {line.itemCode}</span>}
                </td>
                <td>{new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 }).format(line.quantity)}</td>
                <td>{unitLabel(line.unit)}</td>
                <td>{formatPrice(line.unitPrice, money)}</td>
                <td>{line.discountPercent > 0 ? formatInvoicePercent(line.discountPercent) : "—"}</td>
                <td>{formatPrice(line.amount, money)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="print-totals">
          <div>
            <span>جمع سطرها</span>
            <span>{formatPrice(invoice.subtotal, money)}</span>
          </div>
          {invoice.discountAmount > 0 && (
            <div>
              <span>تخفیف کل</span>
              <span>− {formatPrice(invoice.discountAmount, money)}</span>
            </div>
          )}
          <div>
            <span>مالیات بر ارزش افزوده ({formatInvoicePercent(invoice.taxRate)})</span>
            <span>{formatPrice(invoice.taxAmount, money)}</span>
          </div>
          <div className="print-grand-total">
            <span>مبلغ نهایی</span>
            <span>{formatPrice(invoice.total, money)}</span>
          </div>
          {invoice.status !== "draft" && invoice.status !== "cancelled" && (
            <>
              <div>
                <span>پرداخت‌شده</span>
                <span>{formatPrice(invoice.paid, money)}</span>
              </div>
              <div>
                <span>مانده</span>
                <span>{formatPrice(invoice.remaining, money)}</span>
              </div>
            </>
          )}
        </div>

        {activePayments.length > 0 && (
          <section className="print-notes">
            <h2>پرداخت‌های ثبت‌شده</h2>
            {activePayments.map((payment) => (
              <p key={payment.id}>
                {formatJalaliDate(payment.paidOn)} — {formatPrice(payment.amount, money)} —{" "}
                {paymentMethodLabel(payment.method)}
                {payment.reference ? ` — ${payment.reference}` : ""}
              </p>
            ))}
          </section>
        )}

        {invoice.notes && (
          <section className="print-notes">
            <h2>توضیحات</h2>
            <p className="pre-line">{invoice.notes}</p>
          </section>
        )}

        <footer className="print-footer">
          <p>
            مهلت پرداخت: {formatJalaliDate(invoice.dueDate)} — لطفاً مبلغ را تا تاریخ سرسید
            پرداخت کنید.
          </p>
          <div className="print-signatures">
            <span>امضا و مهر فروشنده</span>
            <span>امضا و مهر مشتری</span>
          </div>
        </footer>
      </article>
    </div>
  );
}
