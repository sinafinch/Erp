import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { ContactAddForm } from "@/modules/customers/components/contact-add-form";
import { findMobileDuplicates, getCustomer } from "@/modules/customers/service";
import { customerTypeLabel } from "@/modules/customers/validation";

export const metadata: Metadata = { title: "پرونده مشتری" };

const ACTION_LABELS: Record<string, string> = {
  created: "ایجاد",
  updated: "ویرایش",
  contact_added: "افزودن رابط",
  contact_updated: "ویرایش رابط",
  contact_removed: "حذف رابط",
};

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const { created } = await searchParams;
  const actor = await requirePermission("customers.view");
  const canManage = hasPermission(actor.permissions, "customers.manage");

  const db = await getDb();
  const customer = await getCustomer(db, id);
  if (!customer) notFound();

  const duplicates = await findMobileDuplicates(db, customer.mobile, customer.id);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">{customer.name}</h1>
            <span className="badge badge-blue">{customerTypeLabel(customer.type)}</span>
            {customer.isActive ? (
              <span className="badge badge-green">فعال</span>
            ) : (
              <span className="badge badge-red">غیرفعال</span>
            )}
          </div>
          <p className="muted">پرونده مشتری، رابط‌ها و سابقه تغییرات</p>
        </div>
        <div className="quick-links">
          {hasPermission(actor.permissions, "invoicing.view") && (
            <Link className="btn btn-secondary" href={`/customers/${customer.id}/account`}>
              حساب و صورت‌حساب‌ها
            </Link>
          )}
          {canManage && (
            <Link className="btn btn-primary" href={`/customers/${customer.id}/edit`}>
              ویرایش مشتری
            </Link>
          )}
          <Link className="btn btn-secondary" href="/customers">
            بازگشت به مشتریان
          </Link>
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          مشتری ساخته شد.
        </p>
      )}

      {duplicates.length > 0 && (
        <p className="alert alert-warning" role="status">
          توجه: مشتری دیگری با همین شماره موبایل ({customer.mobile}) وجود دارد:{" "}
          {duplicates.map((dup, index) => (
            <span key={dup.id}>
              {index > 0 && "، "}
              <Link href={`/customers/${dup.id}`}>{dup.name}</Link>
              {dup.city ? ` (${dup.city})` : ""}
            </span>
          ))}
          . شاید دو پرونده برای یک نفر باشد.
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات مشتری</h2>
        </div>
        <dl className="kv">
          <div>
            <dt>نوع مشتری</dt>
            <dd>{customerTypeLabel(customer.type)}</dd>
          </div>
          {customer.type === "company" && (
            <div>
              <dt>شناسه ملی / کد اقتصادی</dt>
              <dd dir="ltr">{customer.economicCode ?? "—"}</dd>
            </div>
          )}
          <div>
            <dt>شخص رابط</dt>
            <dd>{customer.contactPerson ?? "—"}</dd>
          </div>
          <div>
            <dt>تلفن</dt>
            <dd dir="ltr">{customer.phone ?? "—"}</dd>
          </div>
          <div>
            <dt>موبایل</dt>
            <dd dir="ltr">{customer.mobile ?? "—"}</dd>
          </div>
          <div>
            <dt>ایمیل</dt>
            <dd dir="ltr">{customer.email ?? "—"}</dd>
          </div>
          <div>
            <dt>شهر</dt>
            <dd>{customer.city ?? "—"}</dd>
          </div>
          <div>
            <dt>کد پستی</dt>
            <dd dir="ltr">{customer.postalCode ?? "—"}</dd>
          </div>
          <div className="kv-wide">
            <dt>آدرس</dt>
            <dd className={customer.address ? "pre-line" : ""}>{customer.address ?? "—"}</dd>
          </div>
          <div className="kv-wide">
            <dt>برچسب‌ها</dt>
            <dd>
              {customer.tags.length > 0 ? (
                <span className="badges">
                  {customer.tags.map((tag) => (
                    <span key={tag.id} className="badge badge-gray">
                      {tag.name}
                    </span>
                  ))}
                </span>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div className="kv-wide">
            <dt>توضیحات</dt>
            <dd className="pre-line">{customer.notes ?? "—"}</dd>
          </div>
          <div>
            <dt>ساخته‌شده</dt>
            <dd>
              {customer.createdByName ?? "—"} · {formatDateTime(customer.createdAt)}
            </dd>
          </div>
          <div>
            <dt>آخرین ویرایش</dt>
            <dd>
              {customer.updatedByName ?? "—"} · {formatDateTime(customer.updatedAt)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            رابط‌ها
            {customer.contacts.length > 0 && (
              <span className="badge badge-gray">
                {toPersianDigits(customer.contacts.length)} نفر
              </span>
            )}
          </h2>
          <span className="muted small">کسانی که در این مشتری با آن‌ها کار می‌کنید</span>
        </div>

        {customer.contacts.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>نام</th>
                  <th>سمت</th>
                  <th>تلفن</th>
                  <th>ایمیل</th>
                  {canManage && <th></th>}
                </tr>
              </thead>
              <tbody>
                {customer.contacts.map((contact) => (
                  <tr key={contact.id}>
                    <td>{contact.name}</td>
                    <td>{contact.position ?? "—"}</td>
                    <td dir="ltr" className="phone-cell">
                      {contact.phone ?? "—"}
                    </td>
                    <td dir="ltr" className="email-cell">
                      {contact.email ?? "—"}
                    </td>
                    {canManage && (
                      <td>
                        <Link
                          className="link"
                          href={`/customers/${customer.id}/contacts/${contact.id}`}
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
        ) : (
          <p className="muted">هنوز رابطی برای این مشتری ثبت نشده است.</p>
        )}

        {canManage && (
          <div className="sub-card">
            <ContactAddForm customerId={customer.id} />
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">سابقه تغییرات</h2>
          <span className="muted small">جدیدترین تغییر در بالا</span>
        </div>
        <ol className="timeline">
          {customer.history.map((entry) => (
            <li key={entry.id}>
              <div className="timeline-head">
                <span className="badge badge-blue">{ACTION_LABELS[entry.action] ?? entry.action}</span>
                <span className="timeline-meta">
                  {entry.changedByName ?? "کاربر حذف‌شده"} · {formatDateTime(entry.createdAt)}
                </span>
              </div>
              <p className="timeline-summary">{entry.summary}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
