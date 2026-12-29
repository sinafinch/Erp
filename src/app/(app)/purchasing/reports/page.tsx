import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import {
  formatJalaliDate,
  jalaliMonthStart,
  todayIsoDate,
  toPersianDigits,
} from "@/lib/format";
import { isIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatNumber, formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { formatQuantity } from "@/modules/inventory/format";
import { AppError } from "@/modules/auth/errors";
import { PurchasingNav } from "@/modules/purchasing/components/purchasing-nav";
import {
  getItemsToBuyReport,
  getSupplierPurchaseReport,
  type SupplierPurchaseReport,
} from "@/modules/purchasing/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "گزارش خرید" };

type SearchParams = { from?: string; to?: string };

export default async function PurchasingReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  await requirePermission("purchasing.view");

  const today = todayIsoDate();
  const from = params.from && isIsoDate(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && isIsoDate(params.to) ? params.to : today;

  const db = await getDb();
  const [currency, itemsToBuy] = await Promise.all([getCurrency(db), getItemsToBuyReport(db)]);
  const money = currencyLabel(currency);

  let report: SupplierPurchaseReport | null = null;
  let error: string | null = null;
  try {
    report = await getSupplierPurchaseReport(db, { from, to });
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">گزارش خرید</h1>
          <p className="muted">خرید هر تأمین‌کننده در یک بازه، و کالاهایی که باید خرید.</p>
        </div>
      </header>

      <PurchasingNav active="reports" />

      <form className="card filters" method="get" action="/purchasing/reports">
        <label className="field">
          <span>از تاریخ فاکتور</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={from} />
        </label>
        <label className="field">
          <span>تا تاریخ فاکتور</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={to} />
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            نمایش گزارش
          </button>
          <Link className="btn btn-secondary" href="/purchasing/reports">
            ماه جاری
          </Link>
        </div>
      </form>

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <section className="card table-card">
          <div className="card-head">
            <h2 className="card-title">خرید هر تأمین‌کننده</h2>
            <span className="muted small">
              از {formatJalaliDate(report.from)} تا {formatJalaliDate(report.to)} — فاکتورهای لغو‌شده حساب
              نمی‌شوند
            </span>
          </div>
          {report.rows.length === 0 ? (
            <p className="muted" style={{ padding: "0 16px 16px" }}>
              در این بازه فاکتور خریدی ثبت نشده است.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>کد تأمین‌کننده</th>
                    <th>تأمین‌کننده</th>
                    <th>تعداد فاکتور</th>
                    <th>مبلغ کل ({money})</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.supplierId}>
                      <td dir="ltr">{row.supplierCode}</td>
                      <td>
                        <Link className="link" href={`/purchasing/suppliers/${row.supplierId}`}>
                          {row.supplierName}
                        </Link>
                      </td>
                      <td>{toPersianDigits(row.invoiceCount)}</td>
                      <td className="price-num">{formatNumber(row.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>
                      <strong>جمع کل</strong>
                    </td>
                    <td>
                      <strong>{toPersianDigits(report.totalInvoices)}</strong>
                    </td>
                    <td className="price-num">
                      <strong>{formatPrice(report.totalAmount, money)}</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="card table-card">
        <div className="card-head">
          <h2 className="card-title">کالاهایی که باید خرید</h2>
          <span className="muted small">
            کالاهای انبارداری‌شده‌ای که موجودی‌شان از حداقل کمتر است ·{" "}
            <Link className="link" href="/purchasing/suggestions">
              پیشنهاد خرید با مقدار و تأمین‌کننده
            </Link>
          </span>
        </div>
        {itemsToBuy.length === 0 ? (
          <p className="muted" style={{ padding: "0 16px 16px" }}>
            هیچ کالایی زیر حداقل موجودی نیست.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table transactions-table">
              <thead>
                <tr>
                  <th>کد کالا</th>
                  <th>نام کالا</th>
                  <th>موجودی فعلی</th>
                  <th>حداقل موجودی</th>
                  <th>کمبود</th>
                  <th>در سفارش‌های خرید (منتظر کالا)</th>
                  <th>قیمت پایه ({money})</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {itemsToBuy.map((row) => (
                  <tr key={row.itemId}>
                    <td dir="ltr">{row.code}</td>
                    <td>
                      <Link className="link" href={`/inventory/items/${row.itemId}`}>
                        {row.name}
                      </Link>
                    </td>
                    <td className="qty-num">
                      {formatQuantity(row.stock)} {unitLabel(row.unit)}
                    </td>
                    <td className="qty-num">
                      {formatQuantity(row.minStock)} {unitLabel(row.unit)}
                    </td>
                    <td className="qty-num qty-neg">
                      {formatQuantity(row.shortfall)} {unitLabel(row.unit)}
                    </td>
                    <td className="qty-num">
                      {row.onOrder > 0 ? `${formatQuantity(row.onOrder)} ${unitLabel(row.unit)}` : "—"}
                    </td>
                    <td className="price-num">{formatNumber(row.basePrice)}</td>
                    <td>
                      <Link className="link small" href={`/inventory/items/${row.itemId}`}>
                        موجودی و گردش‌ها
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
