import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { getDb } from "@/db/client";
import { qrDataUrl } from "@/lib/qr";
import { requirePermission } from "@/modules/auth/guard";
import { listStations } from "@/modules/production/service";
import { stationKindLabel } from "@/modules/production/status";
import { PrintButton } from "@/modules/quotes/components/print-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "برچسب QR ایستگاه‌ها" };

export default async function StationQrPage() {
  await requirePermission("production.view");
  const db = await getDb();
  const stations = (await listStations(db)).filter((station) => station.isActive);

  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  const origin = `${proto}://${host}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">برچسب QR ایستگاه‌ها</h1>
          <p className="muted">
            هر برچسب را کنار دستگاهش بچسبانید. اپراتور با اسکن کد، مستقیم به «ثبت تولید من» همان
            ایستگاه می‌رود و می‌تواند مرحله‌ی خودش را شروع یا تمام کند. برای اسکن، اپراتور باید در
            برنامه وارد شده باشد.
          </p>
        </div>
        <div className="quick-links">
          <PrintButton />
          <Link className="btn btn-secondary no-print" href="/production/stations">
            ایستگاه‌ها
          </Link>
        </div>
      </header>

      {stations.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">ایستگاه فعالی وجود ندارد.</p>
        </section>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
            gap: "16px",
          }}
        >
          {stations.map((station) => {
            const url = `${origin}/production/my?station=${station.id}`;
            return (
              <article
                key={station.id}
                className="card"
                style={{ textAlign: "center", breakInside: "avoid" }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl(url, { size: 180 })}
                  alt={`QR ایستگاه ${station.name}`}
                  width={180}
                  height={180}
                  style={{ margin: "0 auto", display: "block" }}
                />
                <h2 className="card-title" style={{ justifyContent: "center" }}>
                  {station.name}
                </h2>
                <p className="muted small">{stationKindLabel(station.kind)}</p>
                <p className="muted small" style={{ direction: "ltr", wordBreak: "break-all" }}>
                  {url}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
