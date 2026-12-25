import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { addDaysIso, formatJalaliDate, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { ConvertQuoteForm } from "@/modules/orders/components/convert-quote-form";
import { getOrderByQuoteId, listActiveUsers } from "@/modules/orders/service";
import { printSpecSummary, quoteStatusBadgeClass } from "@/modules/quotes/format";
import { getQuote } from "@/modules/quotes/service";
import { quoteStatusLabel } from "@/modules/quotes/validation";

export const metadata: Metadata = { title: "تبدیل پیش‌فاکتور به سفارش" };

export default async function ConvertQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("orders.manage");
  const { id } = await params;

  const db = await getDb();
  const quote = await getQuote(db, id);
  if (!quote) notFound();

  const today = todayIsoDate();

  if (quote.status !== "approved") {
    const existing = quote.status === "converted" ? await getOrderByQuoteId(db, quote.id) : null;
    return (
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">تبدیل پیش‌فاکتور {quote.number} به سفارش</h1>
          </div>
          <div className="quick-links">
            <Link className="btn btn-secondary" href={`/quotes/${quote.id}`}>
              بازگشت به پیش‌فاکتور
            </Link>
          </div>
        </header>

        <section className="card empty-state">
          <p className="empty-title">
            {quote.status === "converted"
              ? "این پیش‌فاکتور قبلاً به سفارش تبدیل شده است."
              : "فقط پیش‌فاکتور تأیید مشتری قابل تبدیل به سفارش است."}
          </p>
          <p className="muted">
            وضعیت فعلی:{" "}
            <span className={quoteStatusBadgeClass(quote.status)}>
              {quoteStatusLabel(quote.status)}
            </span>
          </p>
          <div className="quick-links">
            {existing && (
              <Link className="btn btn-primary" href={`/orders/${existing.id}`}>
                مشاهده سفارش {existing.number}
              </Link>
            )}
            {quote.status !== "converted" && (
              <Link className="btn btn-secondary" href={`/quotes/${quote.id}`}>
                بازگشت به پیش‌فاکتور
              </Link>
            )}
          </div>
        </section>
      </div>
    );
  }

  const users = await listActiveUsers(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">تبدیل پیش‌فاکتور {quote.number} به سفارش</h1>
          <p className="muted">
            {quote.customerName} · صدور {formatJalaliDate(quote.issueDate)} · سطرها و مشخصات چاپ به
            کارها کپی می‌شوند.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/quotes/${quote.id}`}>
            بازگشت به پیش‌فاکتور
          </Link>
        </div>
      </header>

      {users.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هیچ کاربر فعالی برای مسئول کار وجود ندارد.</p>
        </section>
      ) : (
        <ConvertQuoteForm
          quoteId={quote.id}
          lines={quote.lines.map((line) => ({
            id: line.id,
            position: line.position,
            description: line.description,
            quantity: line.quantity,
            specSummary: printSpecSummary(line),
          }))}
          users={users}
          defaultAssigneeId={actor.id}
          today={today}
          defaultDelivery={addDaysIso(today, 7)}
        />
      )}
    </div>
  );
}
