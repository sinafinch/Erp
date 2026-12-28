import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, formatJalaliDate, isIsoDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { getWeekSchedule } from "@/modules/production/service";

export const metadata: Metadata = { title: "نمای هفتگی تولید" };

export default async function ProductionWeekPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string }>;
}) {
  await requirePermission("production.view");
  const sp = await searchParams;
  const today = todayIsoDate();
  const start = sp.start && isIsoDate(sp.start) ? sp.start : today;

  const db = await getDb();
  const week = await getWeekSchedule(db, start);
  const totalStages = week.days.reduce((sum, day) => sum + day.stageCount, 0);
  const totalOverdue = week.days.reduce((sum, day) => sum + day.overdueCount, 0);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">نمای هفتگی تولید</h1>
          <p className="muted">
            {formatJalaliDate(week.startDate)} تا {formatJalaliDate(addDaysIso(week.startDate, 6))} ·
            مراحل هر روز به تفکیک ایستگاه
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/production?date=${today}`}>
            نمای امروز
          </Link>
          <Link className="btn btn-secondary" href={`/production/plan?start=${start}`}>
            داشبورد برنامه‌ریزی هفته
          </Link>
          <Link className="btn btn-secondary" href={`/production/week?start=${addDaysIso(start, -7)}`}>
            هفته قبل
          </Link>
          <Link className="btn btn-primary" href={`/production/week?start=${addDaysIso(start, 7)}`}>
            هفته بعد
          </Link>
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">مراحل این هفته</span>
          <strong className="stat-value">{toPersianDigits(totalStages)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">مراحل دیرکرد این هفته</span>
          <strong className="stat-value">{toPersianDigits(totalOverdue)}</strong>
        </div>
      </div>

      <section className="card table-card">
        <div className="table-wrap">
          <table className="table week-table">
            <thead>
              <tr>
                <th>روز</th>
                <th>تاریخ</th>
                <th>مراحل</th>
                <th>دیرکرد</th>
                <th>ایستگاه‌ها</th>
                <th>اقدام</th>
              </tr>
            </thead>
            <tbody>
              {week.days.map((day) => (
                <tr key={day.date} className={day.date === today ? "today-row" : undefined}>
                  <td>
                    <span className="line-desc">{day.weekday}</span>
                    {day.date === today && <span className="badge badge-green">امروز</span>}
                  </td>
                  <td>{formatJalaliDate(day.date)}</td>
                  <td>{toPersianDigits(day.stageCount)}</td>
                  <td>
                    {day.overdueCount > 0 ? (
                      <span className="badge badge-red">{toPersianDigits(day.overdueCount)} دیرکرد</span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {day.stations.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      <div className="badge-row">
                        {day.stations.map((station) => (
                          <span className="badge badge-gray" key={station.stationName}>
                            {station.stationName}: {toPersianDigits(station.count)}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    <Link className="btn btn-secondary btn-small" href={`/production?date=${day.date}`}>
                      نمای روز
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
