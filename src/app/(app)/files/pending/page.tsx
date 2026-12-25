import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { listAwaitingProof } from "@/modules/files/service";

export const metadata: Metadata = { title: "در انتظار تأیید نمونه" };

export default async function PendingProofsPage() {
  await requirePermission("prepress.approve");
  const db = await getDb();
  const items = await listAwaitingProof(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">در انتظار تأیید نمونه</h1>
          <p className="muted">
            {items.length === 0
              ? "نمونه‌ای در انتظار پاسخ مشتری نیست."
              : `${toPersianDigits(items.length)} نمونه برای مشتری فرستاده شده و منتظر پاسخ است`}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/orders">
            سفارش‌ها
          </Link>
        </div>
      </header>

      {items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">نمونه‌ای در انتظار تأیید نیست.</p>
          <p className="muted">
            وقتی نمونه‌ی کاری برای مشتری فرستاده شود، اینجا برای تأیید یا رد نمایش داده می‌شود.
          </p>
          <Link className="btn btn-secondary" href="/orders">
            رفتن به سفارش‌ها
          </Link>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کار</th>
                  <th>مشتری</th>
                  <th>تحویل</th>
                  <th>فایل‌ها</th>
                  <th>فرستاده در</th>
                  <th>اقدام</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.jobId} className={item.isOverdue ? "overdue-row" : undefined}>
                    <td>
                      <span className="line-desc">{item.jobDescription}</span>
                      <span className="item-sub">
                        <Link className="link code-cell" href={`/orders/${item.orderId}`}>
                          {item.orderNumber}
                        </Link>
                      </span>
                    </td>
                    <td>{item.customerName}</td>
                    <td>
                      {formatJalaliDate(item.deliveryDate)}
                      {item.isOverdue && (
                        <>
                          {" "}
                          <span className="badge badge-red">دیرکرد</span>
                        </>
                      )}
                    </td>
                    <td>{toPersianDigits(item.filesCount)} فایل</td>
                    <td>
                      <span className="line-desc">{item.sentByName ?? "—"}</span>
                      <span className="item-sub">{formatDateTime(item.sentAt)}</span>
                    </td>
                    <td>
                      <Link className="btn btn-primary btn-small" href={`/jobs/${item.jobId}/files`}>
                        بررسی و تأیید
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
