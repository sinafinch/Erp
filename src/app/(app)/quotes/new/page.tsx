import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { QuoteForm } from "@/modules/quotes/components/quote-form";
import {
  listCustomerOptions,
  listQuoteItemOptions,
  listQuotePriceLists,
} from "@/modules/quotes/service";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "پیش‌فاکتور جدید" };

export default async function NewQuotePage() {
  await requirePermission("quotes.manage");
  const db = await getDb();
  const [customers, priceLists, items, currency, vat] = await Promise.all([
    listCustomerOptions(db),
    listQuotePriceLists(db),
    listQuoteItemOptions(db),
    getCurrency(db),
    getVatConfig(db),
  ]);

  const today = todayIsoDate();
  const defaultList = priceLists.find((list) => list.isDefault) ?? priceLists[0];

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">پیش‌فاکتور جدید</h1>
          <p className="muted">
            مشتری و کالاها را انتخاب کنید. جمع‌ها با مالیات{" "}
            {vat.enabled ? `${vat.rate} درصد` : "خاموش"} حساب می‌شوند.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/quotes">
            بازگشت به پیش‌فاکتورها
          </Link>
        </div>
      </header>

      {customers.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">اول باید یک مشتری بسازید.</p>
          <Link className="btn btn-primary" href="/customers/new">
            رفتن به مشتریان
          </Link>
        </section>
      ) : items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز کالا یا خدمت فعالی ندارید.</p>
          <p className="muted">برای پیش‌فاکتور، اول کالاها و قیمت‌ها را در کاتالوگ بسازید.</p>
          <Link className="btn btn-primary" href="/catalog/new">
            رفتن به کالاها
          </Link>
        </section>
      ) : (
        <QuoteForm
          mode="create"
          customers={customers}
          priceLists={priceLists}
          items={items}
          currencyLabel={currencyLabel(currency)}
          vat={vat}
          defaultPriceListId={defaultList?.id ?? ""}
          today={today}
          defaultValidUntil={addDaysIso(today, 7)}
        />
      )}
    </div>
  );
}
