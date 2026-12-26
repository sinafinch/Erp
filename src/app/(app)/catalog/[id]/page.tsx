import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import {
  describePriceChange,
  formatPrice,
  itemAttributeSummary,
} from "@/modules/catalog/format";
import { getItem } from "@/modules/catalog/service";
import { unitLabel } from "@/modules/catalog/validation";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "جزئیات کالا" };

export default async function CatalogItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const { created } = await searchParams;
  const actor = await requirePermission("catalog.view");
  const canManage = hasPermission(actor.permissions, "catalog.manage");
  const canSeeInventory = hasPermission(actor.permissions, "inventory.view");

  const db = await getDb();
  const item = await getItem(db, id);
  if (!item) notFound();

  const money = currencyLabel(await getCurrency(db));
  const attributes = itemAttributeSummary(item);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">{item.name}</h1>
            {item.isActive ? (
              <span className="badge badge-green">فعال</span>
            ) : (
              <span className="badge badge-red">غیرفعال</span>
            )}
          </div>
          <p className="muted">
            کد <span dir="ltr">{item.code}</span> · {item.categoryName}
            {attributes ? ` · ${attributes}` : ""}
          </p>
        </div>
        <div className="quick-links">
          {canSeeInventory && item.trackInventory && (
            <Link className="btn btn-secondary" href={`/inventory/items/${item.id}`}>
              موجودی و گردش‌ها
            </Link>
          )}
          {canManage && (
            <Link className="btn btn-primary" href={`/catalog/${item.id}/edit`}>
              ویرایش کالا
            </Link>
          )}
          <Link className="btn btn-secondary" href="/catalog">
            بازگشت به کالاها
          </Link>
        </div>
      </header>

      <CatalogNav active="items" />

      {created && (
        <p className="alert alert-success" role="status">
          کالا ساخته شد.
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات کالا</h2>
        </div>
        <dl className="kv">
          <div>
            <dt>کد</dt>
            <dd dir="ltr" style={{ textAlign: "right" }}>
              {item.code}
            </dd>
          </div>
          <div>
            <dt>دسته‌بندی</dt>
            <dd>{item.categoryName}</dd>
          </div>
          <div>
            <dt>واحد</dt>
            <dd>{unitLabel(item.unit)}</dd>
          </div>
          <div>
            <dt>قیمت پایه (لیست قیمت اصلی)</dt>
            <dd>{formatPrice(item.basePrice, money)}</dd>
          </div>
          {item.categoryKind === "paper" && (
            <>
              <div>
                <dt>نوع کاغذ</dt>
                <dd>{item.paperType ?? "—"}</dd>
              </div>
              <div>
                <dt>گراماژ</dt>
                <dd>{item.grammage ? `${toPersianDigits(item.grammage)} گرم` : "—"}</dd>
              </div>
              <div>
                <dt>ابعاد</dt>
                <dd dir="ltr" style={{ textAlign: "right" }}>
                  {item.paperSize ?? "—"}
                </dd>
              </div>
            </>
          )}
          {item.categoryKind === "postpress" && (
            <div>
              <dt>نوع کار</dt>
              <dd>{item.workType ?? "—"}</dd>
            </div>
          )}
          <div>
            <dt>انبارداری</dt>
            <dd>
              {item.trackInventory ? (
                <>
                  <span className="badge badge-blue">دارد</span>
                  {item.minStock !== null && (
                    <span className="muted small"> حداقل موجودی: {toPersianDigits(item.minStock)}</span>
                  )}
                </>
              ) : (
                <span className="muted">ندارد</span>
              )}
            </dd>
          </div>
          <div className="kv-wide">
            <dt>توضیحات</dt>
            <dd className="pre-line">{item.description ?? "—"}</dd>
          </div>
          <div>
            <dt>ساخته‌شده</dt>
            <dd>
              {item.createdByName ?? "—"} · {formatDateTime(item.createdAt)}
            </dd>
          </div>
          <div>
            <dt>آخرین ویرایش</dt>
            <dd>
              {item.updatedByName ?? "—"} · {formatDateTime(item.updatedAt)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">قیمت در لیست‌های قیمت</h2>
          <span className="muted small">
            اگر کالا در یک لیست قیمت نباشد، قیمت پایه استفاده می‌شود.
          </span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>لیست قیمت</th>
                <th>قیمت این لیست</th>
                <th>قیمت نهایی</th>
              </tr>
            </thead>
            <tbody>
              {item.listPrices.map((entry) => (
                <tr key={entry.priceListId}>
                  <td>
                    <Link className="link" href={`/catalog/prices/${entry.priceListId}`}>
                      {entry.priceListName}
                    </Link>
                    {entry.isDefault && (
                      <span className="badge badge-gray" style={{ marginInlineStart: 8 }}>
                        پیش‌فرض
                      </span>
                    )}
                  </td>
                  <td className="price-num">
                    {entry.overridePrice !== null ? (
                      formatPrice(entry.overridePrice, money)
                    ) : (
                      <span className="muted">قیمت پایه</span>
                    )}
                  </td>
                  <td className="price-num">
                    <strong>{formatPrice(entry.effectivePrice, money)}</strong>
                    {!entry.isDefault && entry.overridePrice === null && (
                      <span className="muted small"> (قیمت پایه)</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">تاریخچه قیمت</h2>
          <span className="muted small">جدیدترین تغییر در بالا</span>
        </div>
        {item.history.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            هنوز تغییر قیمتی ثبت نشده است.
          </p>
        ) : (
          <ol className="timeline">
            {item.history.map((entry) => (
              <li key={entry.id}>
                <div className="timeline-head">
                  {entry.priceListName ? (
                    <span className="badge badge-blue">{entry.priceListName}</span>
                  ) : (
                    <span className="badge badge-gray">قیمت پایه</span>
                  )}
                  <span className="timeline-meta">
                    {entry.changedByName ?? "کاربر حذف‌شده"} · {formatDateTime(entry.createdAt)}
                  </span>
                </div>
                <p className="timeline-summary">{describePriceChange(entry, money)}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
