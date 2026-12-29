import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { StationForm } from "@/modules/production/components/station-form";
import { StationToggleButton } from "@/modules/production/components/station-toggle-button";
import { listStations } from "@/modules/production/service";
import { stationKindLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "ایستگاه‌های کار" };

export default async function StationsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const actor = await requirePermission("production.view");
  const canManage = hasPermission(actor.permissions, "production.manage");
  const { created, updated } = await searchParams;

  const db = await getDb();
  const stations = await listStations(db, { includeInactive: true });

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ایستگاه‌های کار</h1>
          <p className="muted">دستگاه‌ها و ایستگاه‌های تولید: چاپ دیجیتال، افست، سلفون، برش، صحافی و ...</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production">
            زمان‌بندی تولید
          </Link>
          <Link className="btn btn-secondary" href="/production/templates">
            الگوهای مسیر
          </Link>
          <Link className="btn btn-secondary" href="/production/stations/qr">
            برچسب QR ایستگاه‌ها
          </Link>
          <Link className="btn btn-secondary" href="/production/downtimes">
            توقف دستگاه‌ها
          </Link>
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          ایستگاه ساخته شد.
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          ایستگاه ذخیره شد.
        </p>
      )}

      {stations.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز ایستگاهی ثبت نشده است.</p>
          <p className="muted">اولین ایستگاه را از فرم پایین اضافه کنید.</p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>نام ایستگاه</th>
                  <th>نوع</th>
                  <th>هزینه ساعتی</th>
                  <th>سرویس بعدی</th>
                  <th>وضعیت</th>
                  <th>مراحل کار</th>
                  {canManage && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {stations.map((station) => (
                  <tr key={station.id} className={station.isActive ? undefined : "inactive-row"}>
                    <td>
                      <span className="line-desc">{station.name}</span>
                    </td>
                    <td>{stationKindLabel(station.kind)}</td>
                    <td>
                      {station.hourlyRate > 0 ? `${toPersianDigits(station.hourlyRate)} تومان` : "—"}
                    </td>
                    <td>
                      {station.nextServiceOn ? (
                        <div className="badge-row">
                          <span className="badge badge-gray">{formatJalaliDate(station.nextServiceOn)}</span>
                          {station.serviceDaysLeft !== null && station.serviceDaysLeft < 0 && (
                            <span className="badge badge-red">سررسید گذشته</span>
                          )}
                          {station.serviceDaysLeft !== null &&
                            station.serviceDaysLeft >= 0 &&
                            station.serviceDaysLeft <= 7 && (
                              <span className="badge badge-warning">نزدیک</span>
                            )}
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <span className={station.isActive ? "badge badge-green" : "badge badge-gray"}>
                        {station.isActive ? "فعال" : "غیرفعال"}
                      </span>
                    </td>
                    <td>{toPersianDigits(station.usageCount)}</td>
                    {canManage && (
                      <td>
                        <div className="row-buttons">
                          <Link
                            className="btn btn-secondary btn-small"
                            href={`/production/stations/${station.id}`}
                          >
                            ویرایش
                          </Link>
                          <StationToggleButton stationId={station.id} isActive={station.isActive} />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            ایستگاه‌ها حذف نمی‌شوند؛ اگر دستگاهی کنار گذاشته شد، غیرفعالش کنید تا از فهرست انتخاب
            مرحله‌های جدید بیرون برود.
          </p>
        </section>
      )}

      {canManage ? (
        <section className="card">
          <h2 className="card-title">ایستگاه جدید</h2>
          <StationForm mode="create" />
        </section>
      ) : (
        <p className="muted small">ساختن و تغییر ایستگاه‌ها به دسترسی مدیریت تولید نیاز دارد.</p>
      )}
    </div>
  );
}
