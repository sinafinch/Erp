import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatDateTime, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { listCustomerMessages } from "@/modules/notifications/sms";

export const metadata: Metadata = { title: "پیام‌های مشتری" };

function statusBadgeClass(status: string): string {
  if (status === "sent") return "badge badge-green";
  if (status === "failed") return "badge badge-red";
  if (status === "queued") return "badge badge-warning";
  return "badge badge-gray";
}

export default async function CustomerMessagesPage() {
  await requirePermission("customers.view");
  const db = await getDb();
  const messages = await listCustomerMessages(db, 100);
  const sentCount = messages.filter((message) => message.status === "sent").length;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">پیام‌های مشتری</h1>
          <p className="muted">
            پیام‌هایی که با آماده شدن نمونه‌ی چاپ یا آماده شدن سفارش برای تحویل برای مشتری ساخته
            می‌شوند. برای ارسال واقعی پیامک، سرویس پیامک را با متغیرهای محیطی{" "}
            <code dir="ltr">SMS_API_URL</code>، <code dir="ltr">SMS_API_KEY</code> و{" "}
            <code dir="ltr">SMS_SENDER</code> تنظیم کنید و برای گذاشتن لینک نمونه یا پیگیری در متن
            پیام، <code dir="ltr">APP_URL</code> را هم بگذارید. بدون این تنظیمات، پیام‌ها فقط در
            همین فهرست با وضعیت «در صف» می‌مانند.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/customers">
            مشتریان
          </Link>
          <Link className="btn btn-secondary" href="/orders">
            سفارش‌ها
          </Link>
        </div>
      </header>

      {messages.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز پیامی برای مشتری ساخته نشده است.</p>
          <p className="muted">
            وقتی نمونه‌ای برای مشتری فرستاده شود یا کاری «آماده‌ی تحویل» شود، پیامش اینجا می‌آید.
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="card-head">
            <h2 className="card-title">آخرین پیام‌ها</h2>
            <span className="muted small">
              {toPersianDigits(messages.length)} پیام · {toPersianDigits(sentCount)} فرستاده‌شده
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>مشتری</th>
                  <th>سفارش</th>
                  <th>نوع</th>
                  <th>موبایل</th>
                  <th>متن پیام</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {messages.map((message) => (
                  <tr key={message.id}>
                    <td>{formatDateTime(message.createdAt)}</td>
                    <td>{message.customerName ?? "—"}</td>
                    <td className="code-cell">{message.orderNumber ?? "—"}</td>
                    <td>{message.kindLabel}</td>
                    <td className="code-cell">{message.mobile ?? "—"}</td>
                    <td>{message.body}</td>
                    <td>
                      <div className="badge-row">
                        <span className={statusBadgeClass(message.status)}>{message.statusLabel}</span>
                      </div>
                      {message.error && <span className="item-sub">{message.error}</span>}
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
