import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { StationForm } from "@/modules/production/components/station-form";
import { getStation } from "@/modules/production/service";

export const metadata: Metadata = { title: "ویرایش ایستگاه" };

export default async function EditStationPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("production.manage");
  const { id } = await params;
  const db = await getDb();
  const station = await getStation(db, id);
  if (!station) notFound();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">ویرایش ایستگاه: {station.name}</h1>
            <span className={station.isActive ? "badge badge-green" : "badge badge-gray"}>
              {station.isActive ? "فعال" : "غیرفعال"}
            </span>
          </div>
          <p className="muted">نام و نوع ایستگاه را عوض کنید.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production/stations">
            بازگشت
          </Link>
        </div>
      </header>

      <section className="card card-narrow">
        <StationForm
          mode="edit"
          stationId={station.id}
          defaultName={station.name}
          defaultKind={station.kind}
          defaultHourlyRate={station.hourlyRate}
          defaultServiceIntervalDays={station.serviceIntervalDays}
          defaultLastServiceOn={station.lastServiceOn}
        />
      </section>
    </div>
  );
}
