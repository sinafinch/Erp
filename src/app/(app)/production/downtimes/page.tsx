import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, isIsoDate, jalaliMonthStart, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { DowntimeForm } from "@/modules/production/components/downtime-form";
import {
  formatDuration,
  formatQuantity,
} from "@/modules/production/format";
import { getDowntimeReport, listStations } from "@/modules/production/service";

export const metadata: Metadata = { title: "توقف دستگاه‌ها" };

export default async function DowntimesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; station?: string }>;
}) {
  const actor = await requirePermission("production.view");
  const canRecord =
    hasPermission(actor.permissions, "production.manage") ||
    hasPermission(actor.permissions, "production.update_own_stage");
  const sp = await searchParams;
  const today = todayIsoDate();
  const from = sp.from && isIsoDate(sp.from) ? sp.from : jalaliMonthStart(today);
  const to = sp.to && isIsoDate(sp.to) ? sp.to : today;
  const stationId = (sp.station ?? "").trim();

  const db = await getDb();
  const [report, stations] = await Promise.all([
    getDowntimeReport(db, { from, to, stationId: stationId || undefined }).catch(() => null),
    listStations(db, { includeInactive: true }),
  ]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">توقف دستگاه‌ها</h1>
          <p className="muted">
            هر بار که دستگاهی از کار می‌افتد، دلیل و مدت آن را اینجا ثبت کنید. جمع توقف هر دستگاه و
            هر دلیل در بازه‌ی انتخابی پایین‌تر می‌آید.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production">
            زمان‌بندی تولید
          </Link>
          <Link className="btn btn-secondary" href="/production/stations">
            ایستگاه‌ها
          </Link>
        </div>
      </header>

      <form method="get" action="/production/downtimes" className="card filters">
        <label className="field">
          <span>از تاریخ</span>
          <input className="input" type="date" name="from" defaultValue={from} />
        </label>
        <label className="field">
          <span>تا تاریخ</span>
          <input className="input" type="date" name="to" defaultValue={to} />
        </label>
        <label className="field">
          <span>ایستگاه</span>
          <select className="input" name="station" defaultValue={stationId}>
            <option value="">همه‌ی ایستگاه‌ها</option>
            {stations.map((station) => (
              <option key={station.id} value={station.id}>
                {station.name}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            نمایش
          </button>
          <Link className="btn btn-secondary" href="/production/downtimes">
            این ماه
          </Link>
        </div>
      </form>

      {report ? (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">جمع توقف</span>
              <strong className="stat-value">{formatDuration(report.totalMinutes)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">تعداد توقف‌ها</span>
              <strong className="stat-value">{toPersianDigits(report.totalCount)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">دستگاه‌های درگیر</span>
              <strong className="stat-value">{toPersianDigits(report.byStation.length)}</strong>
            </div>
          </div>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">در این بازه توقفی ثبت نشده است.</p>
            </section>
          ) : (
            <>
              <section className="card table-card">
                <h2 className="card-title">جمع توقف به تفکیک دستگاه</h2>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>دستگاه</th>
                        <th>جمع توقف</th>
                        <th>تعداد</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byStation.map((row) => (
                        <tr key={row.stationId}>
                          <td>{row.stationName}</td>
                          <td>{formatDuration(row.minutes)}</td>
                          <td>{toPersianDigits(row.count)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <h2 className="card-title">جمع توقف به تفکیک دلیل</h2>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>دلیل</th>
                        <th>جمع توقف</th>
                        <th>تعداد</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byReason.map((row) => (
                        <tr key={row.reason}>
                          <td>{row.reasonLabel}</td>
                          <td>{formatDuration(row.minutes)}</td>
                          <td>{toPersianDigits(row.count)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card table-card">
                <h2 className="card-title">فهرست توقف‌ها ({formatJalaliDate(from)} تا {formatJalaliDate(to)})</h2>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>تاریخ</th>
                        <th>دستگاه</th>
                        <th>دلیل</th>
                        <th>مدت</th>
                        <th>ثبت‌کننده</th>
                        <th>یادداشت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.map((row) => (
                        <tr key={row.id}>
                          <td>{formatJalaliDate(row.occurredOn)}</td>
                          <td>{row.stationName}</td>
                          <td>{row.reasonLabel}</td>
                          <td>{formatDuration(row.minutes)}</td>
                          <td>{row.createdByName ?? "—"}</td>
                          <td>{row.note ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      ) : (
        <p className="alert alert-error" role="alert">
          بازه‌ی تاریخ معتبر نیست؛ تاریخ شروع باید قبل از تاریخ پایان باشد.
        </p>
      )}

      {canRecord ? (
        <section className="card">
          <h2 className="card-title">ثبت توقف جدید</h2>
          <DowntimeForm stations={stations} />
        </section>
      ) : (
        <p className="muted small">ثبت توقف دستگاه به دسترسی ثبت تولید یا مدیریت تولید نیاز دارد.</p>
      )}
    </div>
  );
}
