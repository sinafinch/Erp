import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { addDaysIso, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { QuoteForm } from "@/modules/quotes/components/quote-form";
import {
  getQuote,
  listCustomerOptions,
  listQuoteItemOptions,
  listQuotePriceLists,
} from "@/modules/quotes/service";
import { quoteStatusLabel } from "@/modules/quotes/validation";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "ویرایش پیش‌فاکتور" };

export default async function EditQuotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("quotes.manage");
  const { id } = await params;
  const db = await getDb();
  const quote = await getQuote(db, id);
  if (!quote) notFound();

  if (quote.status !== "draft") {
    return (
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">ویرایش پیش‌فاکتور {quote.number}</h1>
            <p className="muted">وضعیت فعلی: {quoteStatusLabel(quote.status)}</p>
          </div>
        </header>
        <section className="card empty-state">
          <p className="empty-title">فقط پیش‌فاکتور پیش‌نویس قابل ویرایش است.</p>
          <p className="muted">
            اول از صفحه پیش‌فاکتور، وضعیت را به «پیش‌نویس» برگردانید و بعد ویرایش کنید.
          </p>
          <Link className="btn btn-primary" href={`/quotes/${quote.id}`}>
            بازگشت به پیش‌فاکتور
          </Link>
        </section>
      </div>
    );
  }

  const [customers, priceLists, items, currency, vat] = await Promise.all([
    listCustomerOptions(db),
    listQuotePriceLists(db),
    listQuoteItemOptions(db, { includeInactive: true }),
    getCurrency(db),
    getVatConfig(db),
  ]);

  const today = todayIsoDate();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش پیش‌فاکتور {quote.number}</h1>
          <p className="muted">
            {quote.customerName} · {quote.priceListName}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/quotes/${quote.id}`}>
            بازگشت به پیش‌فاکتور
          </Link>
        </div>
      </header>

      <QuoteForm
        mode="edit"
        quote={quote}
        customers={customers}
        priceLists={priceLists}
        items={items}
        currencyLabel={currencyLabel(currency)}
        vat={vat}
        defaultPriceListId={quote.priceListId}
        today={today}
        defaultValidUntil={addDaysIso(today, 7)}
      />
    </div>
  );
}
