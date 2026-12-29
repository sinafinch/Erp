import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatNumber } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { formatQuantity } from "@/modules/inventory/format";
import { PurchasingNav } from "@/modules/purchasing/components/purchasing-nav";
import { SuggestionOrderForm } from "@/modules/purchasing/components/suggestion-order-form";
import { getPurchaseSuggestions, listSuppliers } from "@/modules/purchasing/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "پیشنهاد خرید" };

export default async function PurchaseSuggestionsPage() {
  const actor = await requirePermission("purchasing.view");
  const canManage = hasPermission(actor.permissions, "purchasing.manage");
  const db = await getDb();
  const [rows, supplierList, currency] = await Promise.all([
    getPurchaseSuggestions(db),
    listSuppliers(db, { status: "active", page: 1, pageSize: 100 }),
    getCurrency(db),
  ]);
  const money = currencyLabel(currency);
  const suppliers = supplierList.items.map((supplier) => ({ id: supplier.id, name: supplier.name }));

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">پیشنهاد خرید</h1>
          <p className="muted">
            کالاهایی که باید خریده شوند: کمبود نسبت به حداقل موجودی، به‌همراه کاغذی که کارهای باز لازم
            دارند. مقدار پیشنهادی موجودی و سفارش‌های خرید باز را کم می‌کند.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/purchasing/reports">
            گزارش خرید
          </Link>
        </div>
      </header>

      <PurchasingNav active="suggestions" />

      {rows.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">الان پیشنهاد خریدی وجود ندارد.</p>
          <p className="muted">
            هر کالای انبارداری‌شده که موجودی و سفارش‌های بازش از حداقل موجودی یا نیاز کارهای باز کمتر
            باشد، اینجا می‌آید.
          </p>
        </section>
      ) : (
        <div className="stack">
          {rows.map((row) => (
            <section className="card" key={row.itemId}>
              <div className="card-head">
                <h2 className="card-title">
                  <Link className="link" href={`/inventory/items/${row.itemId}`}>
                    {row.name}
                  </Link>{" "}
                  <span className="muted small code-cell">{row.code}</span>
                </h2>
                <span className="badge badge-orange">
                  پیشنهاد: {formatQuantity(row.suggestedQuantity)} {unitLabel(row.unit)}
                </span>
              </div>
              <div className="quick-links">
                <span className="badge badge-gray">
                  موجودی: {formatQuantity(row.stock)} {unitLabel(row.unit)}
                </span>
                {row.minStock !== null && (
                  <span className="badge badge-gray">
                    حداقل: {formatQuantity(row.minStock)} {unitLabel(row.unit)}
                  </span>
                )}
                <span className="badge badge-blue">
                  نیاز کارهای باز: {formatQuantity(row.plannedNeed)} {unitLabel(row.unit)}
                </span>
                <span className="badge badge-gray">
                  در سفارش خرید: {formatQuantity(row.onOrder)} {unitLabel(row.unit)}
                </span>
                <span className="badge badge-gray">
                  آخرین قیمت خرید: {row.lastUnitPrice !== null ? formatNumber(row.lastUnitPrice) : "—"} {money}
                </span>
              </div>
              {canManage ? (
                suppliers.length === 0 ? (
                  <p className="muted small">
                    هنوز تأمین‌کننده‌ای ندارید؛ اول از{" "}
                    <Link className="link" href="/purchasing/suppliers/new">
                      صفحه تأمین‌کنندگان
                    </Link>{" "}
                    یکی بسازید.
                  </p>
                ) : (
                  <SuggestionOrderForm
                    itemId={row.itemId}
                    suppliers={suppliers}
                    defaultSupplierId={row.lastSupplierId ?? ""}
                    defaultQuantity={row.suggestedQuantity}
                    defaultUnitPrice={row.lastUnitPrice ?? row.basePrice}
                  />
                )
              ) : (
                <p className="muted small">ساختن فاکتور خرید با دسترسی مدیریت خرید ممکن است.</p>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
