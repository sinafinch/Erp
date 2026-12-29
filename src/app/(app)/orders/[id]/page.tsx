import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { listApprovedFileJobIds } from "@/modules/files/service";
import { CancelOrderButton } from "@/modules/orders/components/cancel-order-button";
import { JobStatusForm } from "@/modules/orders/components/job-status-form";
import { TrackingLinkPanel } from "@/modules/orders/components/tracking-link-panel";
import {
  formatRunSize,
  jobSpecSummary,
  jobStatusBadgeClass,
  orderStatusBadgeClass,
} from "@/modules/orders/format";
import { getInvoiceByOrderId } from "@/modules/invoicing/service";
import { getOrder } from "@/modules/orders/service";
import { getActiveOrderTrackingLink } from "@/modules/orders/tracking";
import {
  jobStatusLabel,
  orderStatusLabel,
  type JobStatus,
} from "@/modules/orders/status";
import { formatQuantity } from "@/modules/quotes/format";

export const metadata: Metadata = { title: "سفارش" };

const DAY_FINAL: JobStatus[] = ["delivered", "cancelled"];

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; converted?: string }>;
}) {
  const { id } = await params;
  const { created, converted } = await searchParams;
  const actor = await requirePermission("orders.view");
  const canManage = hasPermission(actor.permissions, "orders.manage");
  const canOwnJobs = hasPermission(actor.permissions, "jobs.update_status");
  const canSeeFiles = hasPermission(actor.permissions, "files.view");
  const canSeeProduction = hasPermission(actor.permissions, "production.view");
  const canInvoice = hasPermission(actor.permissions, "invoicing.manage");

  const db = await getDb();
  const order = await getOrder(db, id);
  if (!order) notFound();
  const existingInvoice = await getInvoiceByOrderId(db, order.id);
  const trackingLink = await getActiveOrderTrackingLink(db, order.id);
  const invoiceable =
    !order.cancelledManually &&
    order.status !== "cancelled" &&
    (order.status === "delivered"
      ? order.jobs.some((job) => job.status !== "cancelled")
      : order.jobs.some((job) => job.status === "delivered"));
  const approvedJobIds = canSeeFiles
    ? await listApprovedFileJobIds(
        db,
        order.jobs.map((job) => job.id),
      )
    : new Set<string>();

  const jobCount = order.jobs.length;
  const deliveredCount = order.jobs.filter((job) => job.status === "delivered").length;
  const canCancel = canManage && !order.cancelledManually && order.status !== "delivered";

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">سفارش {order.number}</h1>
            <span className={orderStatusBadgeClass(order.status)}>
              {orderStatusLabel(order.status)}
            </span>
            {order.isOverdue && <span className="badge badge-red">دیرکرد</span>}
          </div>
          <p className="muted">
            {order.customerName} · ثبت {formatJalaliDate(order.orderDate)} · تحویل توافقی{" "}
            {formatJalaliDate(order.deliveryDate)}
          </p>
        </div>
        <div className="quick-links">
          {existingInvoice && hasPermission(actor.permissions, "invoicing.view") && (
            <Link className="btn btn-secondary" href={`/invoicing/${existingInvoice.id}`}>
              صورت‌حساب {existingInvoice.number}
            </Link>
          )}
          {!existingInvoice && canInvoice && invoiceable && (
            <Link className="btn btn-primary" href={`/invoicing/from-order/${order.id}`}>
              صدور صورت‌حساب
            </Link>
          )}
          {canCancel && <CancelOrderButton orderId={order.id} />}
          <Link className="btn btn-secondary" href="/orders">
            بازگشت
          </Link>
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          سفارش ثبت شد.
        </p>
      )}
      {converted && (
        <p className="alert alert-success" role="status">
          پیش‌فاکتور به سفارش تبدیل شد.
        </p>
      )}

      {(canManage || trackingLink) && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">لینک پیگیری سفارش برای مشتری</h2>
            <span className="muted small">مشتری بدون ورود، پیشرفت کارها را می‌بیند</span>
          </div>
          <TrackingLinkPanel
            orderId={order.id}
            token={trackingLink?.token ?? null}
            canManage={canManage}
          />
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات سفارش</h2>
          <span className="muted small">وضعیت سفارش از وضعیت کارها به دست می‌آید</span>
        </div>
        <dl className="kv">
          <div>
            <dt>شماره</dt>
            <dd dir="ltr" style={{ textAlign: "right" }}>
              {order.number}
            </dd>
          </div>
          <div>
            <dt>مشتری</dt>
            <dd>
              <Link href={`/customers/${order.customerId}`}>{order.customerName}</Link>
            </dd>
          </div>
          <div>
            <dt>پیش‌فاکتور مبدأ</dt>
            <dd>
              {order.quoteId && order.quoteNumber ? (
                <Link href={`/quotes/${order.quoteId}`}>{order.quoteNumber}</Link>
              ) : (
                "— (سفارش دستی)"
              )}
            </dd>
          </div>
          <div>
            <dt>تاریخ ثبت</dt>
            <dd>{formatJalaliDate(order.orderDate)}</dd>
          </div>
          <div>
            <dt>تاریخ تحویل توافقی</dt>
            <dd>
              {formatJalaliDate(order.deliveryDate)}
              {order.isOverdue && (
                <>
                  {" "}
                  <span className="badge badge-red">دیرکرد</span>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>پیشرفت کارها</dt>
            <dd>
              {toPersianDigits(deliveredCount)} از {toPersianDigits(jobCount)} کار تحویل‌شده
            </dd>
          </div>
          <div>
            <dt>وضعیت</dt>
            <dd>
              <span className={orderStatusBadgeClass(order.status)}>
                {orderStatusLabel(order.status)}
              </span>
            </dd>
          </div>
          <div>
            <dt>ثبت‌کننده</dt>
            <dd>{order.createdByName ?? "—"}</dd>
          </div>
          <div>
            <dt>آخرین ویرایش</dt>
            <dd>
              {order.updatedByName ?? "—"} · {formatDateTime(order.updatedAt)}
            </dd>
          </div>
          {order.cancelledManually && (
            <>
              <div>
                <dt>لغو‌شده توسط</dt>
                <dd>{order.cancelledByName ?? "—"}</dd>
              </div>
              <div>
                <dt>زمان لغو</dt>
                <dd>{order.cancelledAt ? formatDateTime(order.cancelledAt) : "—"}</dd>
              </div>
            </>
          )}
          <div className="kv-wide">
            <dt>توضیحات</dt>
            <dd className="pre-line">{order.notes ?? "—"}</dd>
          </div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            کارها
            <span className="badge badge-gray">{toPersianDigits(jobCount)} کار</span>
          </h2>
        </div>

        <div className="stack">
          {order.jobs.map((job, index) => {
            const specs = jobSpecSummary(job);
            const canChange = canManage || (canOwnJobs && job.assigneeId === actor.id);
            const finished = DAY_FINAL.includes(job.status);
            return (
              <article className="job-card" key={job.id}>
                <div className="job-head">
                  <h3 className="job-title">
                    کار {toPersianDigits(index + 1)}: {job.description}
                  </h3>
                  <span className={jobStatusBadgeClass(job.status)}>
                    {jobStatusLabel(job.status)}
                  </span>
                </div>

                {specs && <p className="job-specs">{specs}</p>}

                <div className="job-meta">
                  <span>
                    تعداد: <strong>{formatQuantity(job.quantity)}</strong>
                  </span>
                  <span>
                    برگ یا تیراژ: <strong>{formatRunSize(job.runSize)}</strong>
                  </span>
                  <span>
                    مسئول: <strong>{job.assigneeName ?? "بدون مسئول"}</strong>
                  </span>
                </div>

                {(canSeeFiles || canSeeProduction) && (
                  <div className="job-file-row">
                    {canSeeFiles && (
                      <Link className="btn btn-secondary btn-small" href={`/jobs/${job.id}/files`}>
                        فایل‌ها و تأیید نمونه
                      </Link>
                    )}
                    {canSeeProduction && (
                      <Link className="btn btn-secondary btn-small" href={`/jobs/${job.id}/production`}>
                        مسیر تولید
                      </Link>
                    )}
                    {canSeeFiles && !approvedJobIds.has(job.id) && (
                      <span className="muted small">
                        بدون فایل تأییدشده؛ «آماده‌ی چاپ» با هشدار ثبت می‌شود.
                      </span>
                    )}
                  </div>
                )}

                {job.note && <p className="job-note">یادداشت: {job.note}</p>}

                {canChange && !finished && <JobStatusForm jobId={job.id} status={job.status} />}
                {canChange && finished && (
                  <p className="muted small">این کار بسته شده است و وضعیتش دیگر عوض نمی‌شود.</p>
                )}
                {!canChange && !finished && (
                  <p className="muted small">تغییر وضعیت این کار با مسئول کار یا مدیر چاپخانه است.</p>
                )}

                <details className="job-history">
                  <summary>
                    سابقه کار ({toPersianDigits(job.history.length)} رویداد)
                  </summary>
                  <ol className="timeline">
                    {job.history.map((entry) => (
                      <li key={entry.id}>
                        <div className="timeline-head">
                          <span className={jobStatusBadgeClass(entry.toStatus)}>
                            {jobStatusLabel(entry.toStatus)}
                          </span>
                          <span className="timeline-meta">
                            {entry.changedByName ?? "کاربر حذف‌شده"} ·{" "}
                            {formatDateTime(entry.changedAt)}
                          </span>
                        </div>
                        <p className="timeline-summary">
                          {entry.fromStatus
                            ? `از «${jobStatusLabel(entry.fromStatus)}» به «${jobStatusLabel(entry.toStatus)}»`
                            : `ایجاد کار با وضعیت «${jobStatusLabel(entry.toStatus)}»`}
                          {entry.note ? ` · ${entry.note}` : ""}
                        </p>
                      </li>
                    ))}
                  </ol>
                </details>
              </article>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">سابقه وضعیت سفارش</h2>
          <span className="muted small">جدیدترین تغییر در بالا</span>
        </div>
        <ol className="timeline">
          {order.history.map((entry) => (
            <li key={entry.id}>
              <div className="timeline-head">
                <span className={orderStatusBadgeClass(entry.toStatus)}>
                  {orderStatusLabel(entry.toStatus)}
                </span>
                <span className="timeline-meta">
                  {entry.changedByName ?? "کاربر حذف‌شده"} · {formatDateTime(entry.changedAt)}
                </span>
              </div>
              <p className="timeline-summary">
                {entry.fromStatus
                  ? `از «${orderStatusLabel(entry.fromStatus)}» به «${orderStatusLabel(entry.toStatus)}»`
                  : `ایجاد سفارش با وضعیت «${orderStatusLabel(entry.toStatus)}»`}
                {entry.note ? ` · ${entry.note}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
