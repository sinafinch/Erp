import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { jobStatusBadgeClass, orderStatusBadgeClass } from "@/modules/orders/format";
import { getPublicOrderTracking } from "@/modules/orders/tracking";
import { formatQuantity, stageStatusBadgeClass } from "@/modules/production/format";
import { getShopInfo } from "@/modules/settings/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "پیگیری سفارش" };

export default async function PublicTrackingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const tracking = await getPublicOrderTracking(db, token);
  if (!tracking) notFound();
  const shop = await getShopInfo(db);
  const progress =
    tracking.totalStages > 0
      ? Math.round((tracking.doneStages / tracking.totalStages) * 100)
      : null;

  return (
    <main className="public-proof">
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">پیگیری سفارش — {shop.name}</h1>
            <p className="muted">
              سفارش {tracking.orderNumber} · {tracking.customerName} · تحویل{" "}
              {formatJalaliDate(tracking.deliveryDate)}
            </p>
          </div>
          <span className={orderStatusBadgeClass(tracking.status)}>{tracking.statusLabel}</span>
        </header>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">خلاصه</h2>
            {progress !== null && (
              <span className="badge badge-blue">پیشرفت مرحله‌ها: {toPersianDigits(progress)}٪</span>
            )}
          </div>
          <dl className="kv">
            <div>
              <dt>شماره سفارش</dt>
              <dd dir="ltr" style={{ textAlign: "right" }}>
                {tracking.orderNumber}
              </dd>
            </div>
            <div>
              <dt>تاریخ ثبت</dt>
              <dd>{formatJalaliDate(tracking.orderDate)}</dd>
            </div>
            <div>
              <dt>تاریخ تحویل توافقی</dt>
              <dd>{formatJalaliDate(tracking.deliveryDate)}</dd>
            </div>
            <div>
              <dt>مرحله‌های تمام‌شده</dt>
              <dd>
                {toPersianDigits(tracking.doneStages)} از {toPersianDigits(tracking.totalStages)}
              </dd>
            </div>
          </dl>
          {tracking.status === "cancelled" && (
            <p className="alert alert-warning" role="status">
              این سفارش لغو شده است. برای اطلاعات بیشتر با چاپخانه تماس بگیرید.
            </p>
          )}
        </section>

        {tracking.jobs.map((job) => (
          <section className="card" key={job.id}>
            <div className="card-head">
              <h2 className="card-title">{job.description}</h2>
              <div className="badge-row">
                <span className="badge badge-gray">تعداد: {formatQuantity(job.quantity)}</span>
                <span className={jobStatusBadgeClass(job.status)}>{job.statusLabel}</span>
              </div>
            </div>
            {job.stages.length === 0 ? (
              <p className="muted">هنوز مرحله‌ی تولیدی برای این کار تعیین نشده است.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>مرحله</th>
                      <th>وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {job.stages.map((stage, index) => (
                      <tr key={`${job.id}-${index}`}>
                        <td>{stage.name}</td>
                        <td>
                          <span className={stageStatusBadgeClass(stage.status)}>
                            {stage.statusLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}

        <p className="muted small">
          این صفحه فقط وضعیت کار را نشان می‌دهد. برای هر تغییری با چاپخانه تماس بگیرید.
        </p>
      </div>
    </main>
  );
}
