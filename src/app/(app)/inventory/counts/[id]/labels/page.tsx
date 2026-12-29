import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate } from "@/lib/format";
import { qrDataUrl } from "@/lib/qr";
import { requirePermission } from "@/modules/auth/guard";
import { unitLabel } from "@/modules/catalog/validation";
import { PrintButton } from "@/modules/quotes/components/print-button";
import { getStockCount } from "@/modules/inventory/service";

export const metadata: Metadata = { title: "برچسب QR انبارگردانی" };

async function publicOrigin(): Promise<string> {
  const all = await headers();
  const host = all.get("x-forwarded-host") ?? all.get("host") ?? "localhost:3000";
  const proto = all.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function StockCountLabelsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermission("inventory.view");
  const db = await getDb();
  const count = await getStockCount(db, id);
  if (!count) notFound();
  const origin = await publicOrigin();

  const labels = await Promise.all(
    count.lines.map(async (line) => {
      const url = `${origin}/inventory/counts/${count.id}?code=${encodeURIComponent(line.code)}`;
      return { ...line, url, qr: await qrDataUrl(url, { size: 140 }) };
    }),
  );

  return (
    <div className="stack-lg print-area">
      <header className="page-head no-print">
        <div>
          <h1 className="page-title">برچسب QR کالاهای انبارگردانی</h1>
          <p className="muted">
            انبار {count.warehouseName} · تاریخ شمارش {formatJalaliDate(count.countedOn)} · با
            اسکن هر برچسب، برگه‌ی همان کالا برای ثبت مقدار شمارش باز می‌شود.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/inventory/counts/${count.id}`}>
            برگشت به برگه شمارش
          </Link>
          <PrintButton />
        </div>
      </header>

      {labels.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">کالایی برای ساختن برچسب نیست.</p>
        </section>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
            gap: "16px",
          }}
        >
          {labels.map((label) => (
            <article
              key={label.itemId}
              className="card"
              style={{ textAlign: "center", breakInside: "avoid", padding: "12px" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={label.qr}
                alt={`QR ${label.code}`}
                width={140}
                height={140}
                style={{ margin: "0 auto", display: "block" }}
              />
              <strong className="card-title" dir="ltr" style={{ justifyContent: "center" }}>
                {label.code}
              </strong>
              <p className="line-desc" style={{ margin: "4px 0" }}>
                {label.name}
              </p>
              <p className="muted small">{unitLabel(label.unit)}</p>
            </article>
          ))}
        </div>
      )}
      <p className="muted small no-print">
        نشانی داخل برچسب‌ها با آدرس فعلی سامانه ساخته می‌شود ({origin})؛ برای چاپ برچسب‌ها از همان
        آدرسی استفاده کنید که گوشی انباردار با آن به سامانه وصل می‌شود.
      </p>
    </div>
  );
}
