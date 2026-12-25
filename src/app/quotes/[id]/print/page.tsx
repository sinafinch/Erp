import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { PrintButton } from "@/modules/quotes/components/print-button";
import {
  formatPercent,
  formatQuantity,
  printSpecSummary,
  quoteStatusBadgeClass,
} from "@/modules/quotes/format";
import { getQuote } from "@/modules/quotes/service";
import { quoteStatusLabel } from "@/modules/quotes/validation";
import { currencyLabel, getShopInfo } from "@/modules/settings/service";

export const metadata: Metadata = { title: "چاپ پیش‌فاکتور" };

export default async function QuotePrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("quotes.view");
  const { id } = await params;

  const db = await getDb();
  const [quote, shop] = await Promise.all([getQuote(db, id), getShopInfo(db)]);
  if (!quote) notFound();

  const money = currencyLabel(quote.currency);

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <PrintButton />
        <Link className="btn btn-secondary" href={`/quotes/${quote.id}`}>
          بازگشت به پیش‌فاکتور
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
            <strong>پیش‌فاکتور فروش</strong>
            <span>
              شماره: <b dir="ltr">{quote.number}</b>
            </span>
            <span>تاریخ صدور: {formatJalaliDate(quote.issueDate)}</span>
            {quote.validUntil && <span>اعتبار تا: {formatJalaliDate(quote.validUntil)}</span>}
            <span className={quoteStatusBadgeClass(quote.status)}>
              {quoteStatusLabel(quote.status)}
            </span>
          </div>
        </header>

        <section className="print-parties">
          <div>
            <h2>مشتری</h2>
            <p>
              <strong>{quote.customerName}</strong>{" "}
              {quote.customerType === "company" ? "(حقوقی)" : "(حقیقی)"}
            </p>
            {quote.customerEconomicCode && (
              <p>شناسه ملی / کد اقتصادی: {quote.customerEconomicCode}</p>
            )}
            {(quote.customerMobile || quote.customerPhone) && (
              <p>تلفن: {quote.customerMobile ?? quote.customerPhone}</p>
            )}
            {quote.customerAddress && (
              <p>
                آدرس: {quote.customerCity ? `${quote.customerCity}، ` : ""}
                {quote.customerAddress}
              </p>
            )}
          </div>
          <div>
            <h2>لیست قیمت</h2>
            <p>{quote.priceListName}</p>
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
            {quote.lines.map((line, index) => {
              const specs = printSpecSummary(line);
              const notes: string[] = [];
              if (specs) notes.push(specs);
              if (line.wastePercent > 0) notes.push(`ضایعات: ${formatPercent(line.wastePercent)}`);
              if (line.priceReason) notes.push(`قیمت توافقی: ${line.priceReason}`);
              return (
                <tr key={line.id}>
                  <td>{toPersianDigits(index + 1)}</td>
                  <td>
                    <span className="print-desc">{line.description}</span>
                    {notes.map((note) => (
                      <span key={note} className="print-specs">
                        {note}
                      </span>
                    ))}
                  </td>
                  <td>{formatQuantity(line.quantity)}</td>
                  <td>{unitLabel(line.unit)}</td>
                  <td>{formatPrice(line.unitPrice, money)}</td>
                  <td>{line.discountPercent > 0 ? formatPercent(line.discountPercent) : "—"}</td>
                  <td>{formatPrice(line.amount, money)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="print-totals">
          <div>
            <span>جمع سطرها</span>
            <span>{formatPrice(quote.subtotal, money)}</span>
          </div>
          {quote.discountAmount > 0 && (
            <div>
              <span>
                تخفیف کل
                {quote.discountType === "percent"
                  ? ` (${formatPercent(quote.discountValue / 100)})`
                  : ""}
              </span>
              <span>− {formatPrice(quote.discountAmount, money)}</span>
            </div>
          )}
          <div>
            <span>
              مالیات بر ارزش افزوده
              {quote.taxRate > 0 ? ` (${toPersianDigits(quote.taxRate)}٪)` : " (خاموش)"}
            </span>
            <span>{formatPrice(quote.taxAmount, money)}</span>
          </div>
          <div className="print-grand-total">
            <span>مبلغ نهایی</span>
            <span>{formatPrice(quote.total, money)}</span>
          </div>
        </div>

        {quote.notes && (
          <section className="print-notes">
            <h2>توضیحات</h2>
            <p className="pre-line">{quote.notes}</p>
          </section>
        )}

        <footer className="print-footer">
          {quote.validUntil && (
            <p>این پیش‌فاکتور تا تاریخ {formatJalaliDate(quote.validUntil)} معتبر است.</p>
          )}
          <div className="print-signatures">
            <span>امضا و مهر فروشنده</span>
            <span>امضا و مهر مشتری</span>
          </div>
        </footer>
      </article>
    </div>
  );
}
