import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { customerTypeLabel } from "@/modules/customers/validation";
import { PurchasingNav } from "@/modules/purchasing/components/purchasing-nav";
import { listSuppliers, type SupplierListParams } from "@/modules/purchasing/service";

export const metadata: Metadata = { title: "تأمین‌کنندگان" };

type SearchParams = {
  q?: string;
  type?: string;
  status?: string;
  page?: string;
  created?: string;
  updated?: string;
};

function buildHref(params: SearchParams, page: number): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.type) sp.set("type", params.type);
  if (params.status) sp.set("status", params.status);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/purchasing/suppliers?${qs}` : "/purchasing/suppliers";
}

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const actor = await requirePermission("purchasing.view");
  const canManage = hasPermission(actor.permissions, "purchasing.manage");

  const db = await getDb();
  const query: SupplierListParams = {
    q: params.q ?? "",
    type: params.type ?? "",
    status: params.status ?? "",
    page: Number(params.page ?? "1") || 1,
  };
  const list = await listSuppliers(db, query);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">خرید و تأمین‌کنندگان</h1>
          <p className="muted">فهرست تأمین‌کنندگان کالا.</p>
        </div>
        {canManage && (
          <Link className="btn btn-primary" href="/purchasing/suppliers/new">
            تأمین‌کننده جدید
          </Link>
        )}
      </header>

      <PurchasingNav active="suppliers" />

      {params.created && (
        <p className="alert alert-success" role="status">
          تأمین‌کننده ثبت شد.
        </p>
      )}
      {params.updated && (
        <p className="alert alert-success" role="status">
          تأمین‌کننده ذخیره شد.
        </p>
      )}

      <form className="card filters" method="get" action="/purchasing/suppliers">
        <label className="field">
          <span>جستجو (نام، کد، شخص رابط، تلفن، ایمیل، شهر)</span>
          <input className="input" name="q" defaultValue={params.q ?? ""} placeholder="مثلاً SUP-0001 یا نام تأمین‌کننده" />
        </label>
        <label className="field">
          <span>نوع</span>
          <select className="input" name="type" defaultValue={params.type ?? ""}>
            <option value="">همه</option>
            <option value="individual">حقیقی</option>
            <option value="company">حقوقی</option>
          </select>
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={params.status ?? ""}>
            <option value="">همه</option>
            <option value="active">فعال</option>
            <option value="inactive">غیرفعال</option>
          </select>
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            جستجو
          </button>
          <Link className="btn btn-secondary" href="/purchasing/suppliers">
            پاک کردن
          </Link>
        </div>
      </form>

      {list.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">تأمین‌کننده‌ای پیدا نشد.</p>
          <p className="muted">
            {params.q || params.type || params.status
              ? "فیلترها را عوض کنید."
              : canManage
                ? "اولین تأمین‌کننده را ثبت کنید."
                : "هنوز تأمین‌کننده‌ای ثبت نشده است."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>نام</th>
                  <th>نوع</th>
                  <th>شخص رابط</th>
                  <th>تلفن / موبایل</th>
                  <th>شهر</th>
                  <th>کالاها</th>
                  <th>وضعیت</th>
                  {canManage && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {list.items.map((supplier) => (
                  <tr key={supplier.id} className={supplier.isActive ? undefined : "inactive-row"}>
                    <td dir="ltr">{supplier.code}</td>
                    <td>
                      <Link className="link" href={`/purchasing/suppliers/${supplier.id}`}>
                        {supplier.name}
                      </Link>
                    </td>
                    <td>{customerTypeLabel(supplier.type)}</td>
                    <td>{supplier.contactPerson ?? "—"}</td>
                    <td dir="ltr">{supplier.mobile ?? supplier.phone ?? "—"}</td>
                    <td>{supplier.city ?? "—"}</td>
                    <td>{supplier.itemCount > 0 ? toPersianDigits(supplier.itemCount) : "—"}</td>
                    <td>
                      <span className={supplier.isActive ? "badge badge-green" : "badge badge-gray"}>
                        {supplier.isActive ? "فعال" : "غیرفعال"}
                      </span>
                    </td>
                    {canManage && (
                      <td>
                        <Link
                          className="btn btn-secondary btn-small"
                          href={`/purchasing/suppliers/${supplier.id}/edit`}
                        >
                          ویرایش
                        </Link>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {list.totalPages > 1 && (
        <nav className="pagination" aria-label="صفحه‌ها">
          {list.page > 1 && (
            <Link className="btn btn-secondary btn-small" href={buildHref(params, list.page - 1)}>
              قبلی
            </Link>
          )}
          <span className="muted small">
            صفحه {toPersianDigits(list.page)} از {toPersianDigits(list.totalPages)} — {toPersianDigits(list.total)} تأمین‌کننده
          </span>
          {list.page < list.totalPages && (
            <Link className="btn btn-secondary btn-small" href={buildHref(params, list.page + 1)}>
              بعدی
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
