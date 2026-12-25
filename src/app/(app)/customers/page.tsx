import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { getCities, listCustomers, listTags } from "@/modules/customers/service";
import { customerTypeLabel } from "@/modules/customers/validation";

export const metadata: Metadata = { title: "مشتریان" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const actor = await requirePermission("customers.view");
  const canManage = hasPermission(actor.permissions, "customers.manage");
  const sp = await searchParams;

  const q = pick(sp, "q").trim();
  const city = pick(sp, "city").trim();
  const type = pick(sp, "type");
  const status = pick(sp, "status");
  const tagId = pick(sp, "tag").trim();
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const [result, cities, tags] = await Promise.all([
    listCustomers(db, {
      q,
      city,
      type,
      status,
      tagId: tagId || undefined,
      page,
      pageSize: 10,
    }),
    getCities(db),
    listTags(db),
  ]);

  const hasFilter = Boolean(q || city || type || status || tagId);
  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (city) params.set("city", city);
    if (type) params.set("type", type);
    if (status) params.set("status", status);
    if (tagId) params.set("tag", tagId);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/customers?${query}` : "/customers";
  };

  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.page * result.pageSize, result.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">مشتریان</h1>
          <p className="muted">
            {hasFilter
              ? `${toPersianDigits(result.total)} نتیجه برای این فیلترها`
              : `${toPersianDigits(result.total)} مشتری ثبت شده است`}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/customers/tags">
            برچسب‌ها
          </Link>
          {canManage && (
            <Link className="btn btn-primary" href="/customers/new">
              مشتری جدید
            </Link>
          )}
        </div>
      </header>

      <form method="get" action="/customers" className="card filters">
        <label className="field">
          <span>جستجو (نام، تلفن، شهر، ایمیل)</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="مثلاً رضایی یا ۰۹۱۲"
          />
        </label>
        <label className="field">
          <span>شهر</span>
          <select className="input" name="city" defaultValue={city}>
            <option value="">همه شهرها</option>
            {cities.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>نوع مشتری</span>
          <select className="input" name="type" defaultValue={type}>
            <option value="">همه</option>
            <option value="individual">حقیقی</option>
            <option value="company">حقوقی</option>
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
        <label className="field">
          <span>برچسب</span>
          <select className="input" name="tag" defaultValue={tagId}>
            <option value="">همه برچسب‌ها</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            اعمال فیلتر
          </button>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/customers">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {hasFilter ? "مشتری‌ای با این فیلترها پیدا نشد." : "هنوز مشتری‌ای ثبت نشده است."}
          </p>
          <p className="muted">
            {hasFilter
              ? "عبارت جستجو یا فیلترها را عوض کنید."
              : "اولین مشتری را بسازید تا اینجا نمایش داده شود."}
          </p>
          <div className="quick-links">
            {hasFilter && (
              <Link className="btn btn-secondary" href="/customers">
                پاک کردن فیلترها
              </Link>
            )}
            {canManage && !hasFilter && (
              <Link className="btn btn-primary" href="/customers/new">
                ساختن مشتری جدید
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
                  <th>نام مشتری</th>
                  <th>نوع</th>
                  <th>شهر</th>
                  <th>موبایل / تلفن</th>
                  <th>برچسب‌ها</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <Link className="link" href={`/customers/${customer.id}`}>
                        {customer.name}
                      </Link>
                    </td>
                    <td>
                      <span className="badge badge-blue">{customerTypeLabel(customer.type)}</span>
                    </td>
                    <td>{customer.city ?? "—"}</td>
                    <td dir="ltr" className="phone-cell">
                      {customer.mobile ?? customer.phone ?? "—"}
                    </td>
                    <td>
                      {customer.tags.length > 0 ? (
                        <span className="badges">
                          {customer.tags.map((tag) => (
                            <span key={tag} className="badge badge-gray">
                              {tag}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {customer.isActive ? (
                        <span className="badge badge-green">فعال</span>
                      ) : (
                        <span className="badge badge-red">غیرفعال</span>
                      )}
                    </td>
                  </tr>
                ))}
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
            نمایش {toPersianDigits(from)} تا {toPersianDigits(to)} از{" "}
            {toPersianDigits(result.total)} · صفحه {toPersianDigits(result.page)} از{" "}
            {toPersianDigits(result.totalPages)}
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
