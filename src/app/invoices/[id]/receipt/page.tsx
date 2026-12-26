import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import { getInvoice } from "@/modules/invoicing/service";
import { invoiceStatusLabel, paymentMethodLabel } from "@/modules/invoicing/validation";
import { PrintButton } from "@/modules/quotes/components/print-button";
import { currencyLabel, getShopInfo } from "@/modules/settings/service";

export const metadata: Metadata = { title: "فیش حرارتی صورت‌حساب" };

/** Simple 80 mm receipt for thermal printers. */
export default async function InvoiceReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("invoicing.view");
  const { id } = await params;

  const db = await getDb();
  const [invoice, shop] = await Promise.all([getInvoice(db, id), getShopInfo(db)]);
  if (!invoice) notFound();

  const money = currencyLabel(invoice.currency);
  const quantityFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });

  return (
    <div className="print-page receipt-page">
      <div className="print-toolbar no-print">
        <PrintButton />
        <Link className="btn btn-secondary" href={`/invoices/${invoice.id}/print`}>
          نسخه A4
        </Link>
        <Link className="btn btn-secondary" href={`/invoicing/${invoice.id}`}>
          بازگشت به صورت‌حساب
        </Link>
      </div>

      <article className="receipt-sheet">
        <header className="receipt-head">
          <h1>{shop.name}</h1>
          {shop.phone && <p dir="ltr">{shop.phone}</p>}
          {shop.address && <p>{shop.address}</p>}
          <strong>فیش فروش</strong>
        </header>

        <div className="receipt-row">
          <span>شماره</span>
          <span dir="ltr">{invoice.number}</span>
        </div>
        <div className="receipt-row">
          <span>تاریخ صدور</span>
          <span>{formatJalaliDate(invoice.issueDate)}</span>
        </div>
        <div className="receipt-row">
          <span>سرسید</span>
          <span>{formatJalaliDate(invoice.dueDate)}</span>
        </div>
        <div className="receipt-row">
          <span>مشتری</span>
          <span>{invoice.customerName}</span>
        </div>
        <div className="receipt-row">
          <span>وضعیت</span>
          <span>{invoiceStatusLabel(invoice.status)}</span>
        </div>

        <div className="receipt-divider" />

        {invoice.lines.map((line) => (
          <div className="receipt-item" key={line.id}>
            <span className="receipt-item-name">{line.description}</span>
            <div className="receipt-row">
              <span>
                {quantityFormatter.format(line.quantity)} × {formatPrice(line.unitPrice, money)}
              </span>
              <span>{formatPrice(line.amount, money)}</span>
            </div>
          </div>
        ))}

        <div className="receipt-divider" />

        <div className="receipt-row">
          <span>جمع سطرها</span>
          <span>{formatPrice(invoice.subtotal, money)}</span>
        </div>
        {invoice.discountAmount > 0 && (
          <div className="receipt-row">
            <span>تخفیف</span>
            <span>− {formatPrice(invoice.discountAmount, money)}</span>
          </div>
        )}
        <div className="receipt-row">
          <span>مالیات ({toPersianDigits(invoice.taxRate)}٪)</span>
          <span>{formatPrice(invoice.taxAmount, money)}</span>
        </div>
        <div className="receipt-row receipt-total">
          <span>مبلغ نهایی</span>
          <span>{formatPrice(invoice.total, money)}</span>
        </div>
        {invoice.status !== "draft" && invoice.status !== "cancelled" && (
          <>
            <div className="receipt-row">
              <span>پرداخت‌شده</span>
              <span>{formatPrice(invoice.paid, money)}</span>
            </div>
            <div className="receipt-row receipt-total">
              <span>مانده</span>
              <span>{formatPrice(invoice.remaining, money)}</span>
            </div>
          </>
        )}

        {invoice.payments.filter((payment) => payment.status === "active").length > 0 && (
          <>
            <div className="receipt-divider" />
            {invoice.payments
              .filter((payment) => payment.status === "active")
              .map((payment) => (
                <div className="receipt-row receipt-payment" key={payment.id}>
                  <span>
                    {paymentMethodLabel(payment.method)}
                    {payment.reference ? ` — ${payment.reference}` : ""}
                  </span>
                  <span>{formatPrice(payment.amount, money)}</span>
                </div>
              ))}
          </>
        )}

        <div className="receipt-divider" />
        <p className="receipt-foot">از خرید شما سپاسگزاریم.</p>
      </article>
    </div>
  );
}
