import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { unitLabel } from "@/modules/catalog/validation";
import { customerTypeLabel } from "@/modules/customers/validation";
import { PurchasingNav } from "@/modules/purchasing/components/purchasing-nav";
import { getSupplier } from "@/modules/purchasing/service";

export const metadata: Metadata = { title: "تأمین‌کننده" };

export default async function SupplierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const { id } = await params;
  const { created, updated } = await searchParams;
  const actor = await requirePermission("purchasing.view");
  const canManage = hasPermission(actor.permissions, "purchasing.manage");

  const db = await getDb();
  const supplier = await getSupplier(db, id);
  if (!supplier) notFound();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">{supplier.name}</h1>
            <span className="badge badge-blue" dir="ltr">
              {supplier.code}
            </span>
            <span className={supplier.isActive ? "badge badge-green" : "badge badge-gray"}>
              {supplier.isActive ? "فعال" : "غیرفعال"}
            </span>
          </div>
          <p className="muted">تأمین‌کننده {customerTypeLabel(supplier.type)}</p>
        </div>
        <div className="quick-links">
          {canManage && (
            <Link className="btn btn-primary" href={`/purchasing/suppliers/${supplier.id}/edit`}>
              ویرایش تأمین‌کننده
            </Link>
          )}
          <Link
            className="btn btn-secondary"
            href={`/purchasing?q=${encodeURIComponent(supplier.name)}`}
          >
            فاکتورهای خرید این تأمین‌کننده
          </Link>
          <Link className="btn btn-secondary" href="/purchasing/suppliers">
            فهرست تأمین‌کنندگان
          </Link>
        </div>
      </header>

      <PurchasingNav active="suppliers" />

      {created && (
        <p className="alert alert-success" role="status">
          تأمین‌کننده ثبت شد. کد: {supplier.code}
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          تغییرات تأمین‌کننده ذخیره شد.
        </p>
      )}

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">اطلاعات تأمین‌کننده</h2>
          </div>
          <dl className="kv">
            <dt>کد</dt>
            <dd dir="ltr">{supplier.code}</dd>
            <dt>نوع</dt>
            <dd>{customerTypeLabel(supplier.type)}</dd>
            {supplier.type === "company" && (
              <>
                <dt>شناسه ملی / کد اقتصادی</dt>
                <dd dir="ltr">{supplier.economicCode ?? "—"}</dd>
              </>
            )}
            <dt>شخص رابط</dt>
            <dd>{supplier.contactPerson ?? "—"}</dd>
            <dt>تلفن ثابت</dt>
            <dd dir="ltr">{supplier.phone ?? "—"}</dd>
            <dt>موبایل</dt>
            <dd dir="ltr">{supplier.mobile ?? "—"}</dd>
            <dt>ایمیل</dt>
            <dd dir="ltr">{supplier.email ?? "—"}</dd>
            <dt>شهر</dt>
            <dd>{supplier.city ?? "—"}</dd>
            <dt>آدرس</dt>
            <dd>{supplier.address ?? "—"}</dd>
          </dl>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">خرید و پرداخت</h2>
          </div>
          <dl className="kv">
            <dt>شرایط پرداخت</dt>
            <dd>{supplier.paymentTerms ?? "—"}</dd>
            <dt>توضیحات</dt>
            <dd>{supplier.notes ?? "—"}</dd>
            <dt>ثبت‌کننده</dt>
            <dd>{supplier.createdByName ?? "—"}</dd>
            <dt>آخرین ویرایش</dt>
            <dd>
              {supplier.updatedByName ?? "—"} — {formatDateTime(supplier.updatedAt)}
            </dd>
          </dl>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">کالاهایی که از این تأمین‌کننده می‌خریم</h2>
          <span className="muted small">{toPersianDigits(supplier.items.length)} کالا</span>
        </div>
        {supplier.items.length === 0 ? (
          <p className="muted">کالایی برای این تأمین‌کننده ثبت نشده است.</p>
        ) : (
          <ul className="plain-list">
            {supplier.items.map((item) => (
              <li key={item.itemId}>
                <Link className="link" href={`/catalog/${item.itemId}`}>
                  {item.name}
                </Link>{" "}
                <span className="muted small">
                  ({item.code} — واحد {unitLabel(item.unit)})
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
