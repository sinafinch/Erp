import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import { formatPrice, itemAttributeSummary } from "@/modules/catalog/format";
import { listCategories, listItems } from "@/modules/catalog/service";
import { unitLabel } from "@/modules/catalog/validation";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "کالاها و خدمات" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const actor = await requirePermission("catalog.view");
  const canManage = hasPermission(actor.permissions, "catalog.manage");
  const sp = await searchParams;

  const q = pick(sp, "q").trim();
  const categoryId = pick(sp, "category").trim();
  const status = pick(sp, "status") === "active" || pick(sp, "status") === "inactive" ? pick(sp, "status") : "";
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const [result, categories, currency] = await Promise.all([
    listItems(db, { q, categoryId: categoryId || undefined, status: status || undefined, page, pageSize: 10 }),
    listCategories(db),
    getCurrency(db),
  ]);
  const money = currencyLabel(currency);

  const hasFilter = Boolean(q || categoryId || status);
  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (categoryId) params.set("category", categoryId);
    if (status) params.set("status", status);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/catalog?${query}` : "/catalog";
  };

  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.page * result.pageSize, result.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کالاها و خدمات</h1>
          <p className="muted">
            {hasFilter
              ? `${toPersianDigits(result.total)} نتیجه برای این فیلترها`
              : `${toPersianDigits(result.total)} کالا و خدمت ثبت شده است · قیمت‌ها به ${money}`}
          </p>
        </div>
        <div className="quick-links">
          <a className="btn btn-secondary" href="/api/catalog/export/items" download>
            خروجی CSV
          </a>
          {canManage && (
            <Link className="btn btn-secondary" href="/catalog/import">
              ایمپورت CSV
            </Link>
          )}
          {canManage && (
            <Link className="btn btn-primary" href="/catalog/new">
              کالای جدید
            </Link>
          )}
        </div>
      </header>

      <CatalogNav active="items" />

      <form method="get" action="/catalog" className="card filters">
        <label className="field">
          <span>جستجو (نام، کد، نوع کاغذ یا کار)</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="مثلاً کاغذ تحریر یا ITM-0001"
          />
        </label>
        <label className="field">
          <span>دسته‌بندی</span>
          <select className="input" name="category" defaultValue={categoryId}>
            <option value="">همه دسته‌ها</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={status}>
            <option value="">همه</option>
            <option value="active">فعال</option>
            <option value="inactive">غیرفعال</option>
          </select>
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            اعمال فیلتر
          </button>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/catalog">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {hasFilter ? "کالایی با این فیلترها پیدا نشد." : "هنوز کالا یا خدمتی ثبت نشده است."}
          </p>
          <p className="muted">
            {hasFilter
              ? "عبارت جستجو یا فیلترها را عوض کنید."
              : "اولین کالا یا خدمت را بسازید تا اینجا نمایش داده شود."}
          </p>
          <div className="quick-links">
            {hasFilter && (
              <Link className="btn btn-secondary" href="/catalog">
                پاک کردن فیلترها
              </Link>
            )}
            {canManage && !hasFilter && (
              <Link className="btn btn-primary" href="/catalog/new">
                ساختن کالای جدید
              </Link>
            )}
          </div>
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
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((item) => {
                  const attributes = itemAttributeSummary(item);
                  return (
                    <tr key={item.id}>
                      <td className="code-cell">{item.code}</td>
                      <td>
                        <Link className="link" href={`/catalog/${item.id}`}>
                          {item.name}
                        </Link>
                        {attributes && <span className="item-sub">{attributes}</span>}
                      </td>
                      <td>{item.categoryName}</td>
                      <td>{unitLabel(item.unit)}</td>
                      <td className="price-num">{formatPrice(item.basePrice, money)}</td>
                      <td>
                        {item.isActive ? (
                          <span className="badge badge-green">فعال</span>
                        ) : (
                          <span className="badge badge-red">غیرفعال</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {result.items.length > 0 && (
        <nav className="pagination" aria-label="صفحه‌بندی">
          {result.page > 1 ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(result.page - 1)}>
              صفحه قبل
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه قبل</span>
          )}
          <span className="muted small">
            نمایش {toPersianDigits(from)} تا {toPersianDigits(to)} از {toPersianDigits(result.total)} ·
            صفحه {toPersianDigits(result.page)} از {toPersianDigits(result.totalPages)}
          </span>
          {result.page < result.totalPages ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(result.page + 1)}>
              صفحه بعد
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه بعد</span>
          )}
        </nav>
      )}
    </div>
  );
}
