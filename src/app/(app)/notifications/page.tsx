import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { getInbox } from "@/modules/notifications/service";

export const metadata: Metadata = { title: "اعلان‌ها" };

const SEVERITY_CLASS: Record<string, string> = {
  danger: "badge badge-red",
  warning: "badge badge-orange",
  info: "badge badge-blue",
};

export default async function NotificationsPage() {
  const user = await requireUser();
  const db = await getDb();
  const items = await getInbox(db, user);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">اعلان‌ها</h1>
          <p className="muted">
            {items.length === 0
              ? "فعلاً موردی نیست که به توجه شما نیاز داشته باشد."
              : `${toPersianDigits(items.length)} مورد به توجه شما نیاز دارد.`}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/">
            داشبورد
          </Link>
        </div>
      </header>

      {items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">اعلانی ندارید.</p>
          <p className="muted">
            سفارش‌های عقب‌افتاده، مراحل آماده‌ی شروع، نمونه‌های منتظر پاسخ و کارهای مالی که سرسیدشان
            گذشته، اینجا نشان داده می‌شوند.
          </p>
        </section>
      ) : (
        <div className="stack">
          {items.map((item) => (
            <section className="card inbox-item" key={item.key}>
              <div className="card-head">
                <h2 className="card-title">
                  <span className={SEVERITY_CLASS[item.severity] ?? "badge badge-gray"}>
                    {toPersianDigits(item.count)}
                  </span>{" "}
                  {item.title}
                </h2>
                <Link className="btn btn-primary btn-small" href={item.href}>
                  رسیدگی
                </Link>
              </div>
              <p className="muted">{item.detail}</p>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
