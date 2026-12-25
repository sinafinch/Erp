import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import { PriceListEditForm } from "@/modules/catalog/components/price-list-edit-form";
import { PriceRowForm } from "@/modules/catalog/components/price-row-form";
import { describePriceChange, formatPrice } from "@/modules/catalog/format";
import { getPriceList, listPriceHistory, listPriceListEntries } from "@/modules/catalog/service";
import { unitLabel } from "@/modules/catalog/validation";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "قیمت‌های لیست" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function PriceListDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const { id } = await params;
  const actor = await requirePermission("catalog.view");
  const canManage = hasPermission(actor.permissions, "catalog.manage");
  const sp = await searchParams;

  const q = pick(sp, "q").trim();
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const list = await getPriceList(db, id);
  if (!list) notFound();

  const [result, history, currency] = await Promise.all([
    listPriceListEntries(db, id, { q, page, pageSize: 10 }),
    listPriceHistory(
      db,
      list.isDefault ? { baseOnly: true, limit: 30 } : { priceListId: id, limit: 30 },
    ),
    getCurrency(db),
  ]);
  const money = currencyLabel(currency);
  const entries = result ?? { items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 };
  const editable = canManage && !list.isDefault;

  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/catalog/prices/${id}?${query}` : `/catalog/prices/${id}`;
  };

  const from = entries.total === 0 ? 0 : (entries.page - 1) * entries.pageSize + 1;
  const to = Math.min(entries.page * entries.pageSize, entries.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">{list.name}</h1>
            {list.isDefault ? (
              <span className="badge badge-blue">پیش‌فرض</span>
            ) : (
              <span className="badge badge-gray">سفارشی</span>
            )}
          </div>
          <p className="muted">
            {list.isDefault
              ? "همان قیمت پایه کالاهاست"
              : `${toPersianDigits(list.overrideCount)} کالا قیمت اختصاصی دارند`}
            {list.description ? ` · ${list.description}` : ""}
          </p>
        </div>
        <div className="quick-links">
          <a
            className="btn btn-secondary"
            href={`/api/catalog/export/prices?list=${list.id}`}
            download
          >
            خروجی CSV
          </a>
          <Link className="btn btn-secondary" href="/catalog/prices">
            بازگشت به لیست‌ها
          </Link>
        </div>
      </header>

      <CatalogNav active="prices" />

      {list.isDefault ? (
        <p className="note">
          این لیست قیمت پایه کالاهاست و جداست. برای عوض کردن قیمت، کالا را ویرایش کنید. برای قیمت
          متفاوت، یک لیست قیمت سفارشی بسازید.
        </p>
      ) : (
        <p className="note">
          قیمت‌هایی که خالی بگذارید، از قیمت پایه همان کالا استفاده می‌کنند. هر تغییر قیمت در
          تاریخچه ثبت می‌شود.
        </p>
      )}

      {!list.isDefault && canManage && (
        <section className="card">
          <PriceListEditForm list={list} />
        </section>
      )}

      <form method="get" action={`/catalog/prices/${id}`} className="card filters">
        <label className="field">
          <span>جستجو (نام یا کد کالا)</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="مثلاً کاغذ تحریر یا ITM-0001"
          />
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            جستجو
          </button>
          {q && (
            <Link className="btn btn-secondary" href={`/catalog/prices/${id}`}>
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {entries.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {q ? "کالایی با این جستجو پیدا نشد." : "هنوز کالای فعالی ثبت نشده است."}
          </p>
          <p className="muted">
            {q ? "عبارت جستجو را عوض کنید." : "بعد از ساختن کالا، اینجا قیمت‌ها را وارد کنید."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>نام کالا / خدمت</th>
                  <th>دسته‌بندی</th>
                  <th>واحد</th>
                  <th>قیمت پایه</th>
                  {!list.isDefault && <th>قیمت این لیست</th>}
                  <th>قیمت نهایی</th>
                </tr>
              </thead>
              <tbody>
                {entries.items.map((row) => (
                  <tr key={row.itemId}>
                    <td className="code-cell">{row.code}</td>
                    <td>
                      <Link className="link" href={`/catalog/${row.itemId}`}>
                        {row.name}
                      </Link>
                    </td>
                    <td>{row.categoryName}</td>
                    <td>{unitLabel(row.unit)}</td>
                    <td className="price-num">{formatPrice(row.basePrice, money)}</td>
                    {!list.isDefault && (
                      <td>
                        {editable ? (
                          <PriceRowForm
                            priceListId={list.id}
                            itemId={row.itemId}
                            itemName={row.name}
                            basePrice={row.basePrice}
                            overridePrice={row.overridePrice}
                            currencyLabel={money}
                          />
                        ) : row.overridePrice !== null ? (
                          <span className="price-num">
                            {formatPrice(row.overridePrice, money)}
                          </span>
                        ) : (
                          <span className="muted">قیمت پایه</span>
                        )}
                      </td>
                    )}
                    <td className="price-num">
                      <strong>{formatPrice(row.effectivePrice, money)}</strong>
                      {!list.isDefault && row.overridePrice === null && (
                        <span className="muted small"> (پایه)</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {entries.items.length > 0 && (
        <nav className="pagination" aria-label="صفحه‌بندی">
          {entries.page > 1 ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(entries.page - 1)}>
              صفحه قبل
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه قبل</span>
          )}
          <span className="muted small">
            نمایش {toPersianDigits(from)} تا {toPersianDigits(to)} از {toPersianDigits(entries.total)} ·
            صفحه {toPersianDigits(entries.page)} از {toPersianDigits(entries.totalPages)}
          </span>
          {entries.page < entries.totalPages ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(entries.page + 1)}>
              صفحه بعد
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه بعد</span>
          )}
        </nav>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">تاریخچه تغییر قیمت</h2>
          <span className="muted small">جدیدترین تغییر در بالا</span>
        </div>
        {history.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            هنوز تغییر قیمتی برای این لیست ثبت نشده است.
          </p>
        ) : (
          <ol className="timeline">
            {history.map((entry) => (
              <li key={entry.id}>
                <div className="timeline-head">
                  <span className="badge badge-blue">
                    <Link href={`/catalog/${entry.itemId}`}>
                      {entry.itemName}
                    </Link>
                  </span>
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
