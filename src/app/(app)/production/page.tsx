import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, formatJalaliDate, isIsoDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { formatDuration, formatTimeRange, stageStatusBadgeClass } from "@/modules/production/format";
import { formatTehranTime, weekdayLabel } from "@/modules/production/schedule";
import { getDailySchedule } from "@/modules/production/service";
import { stageStatusLabel, stationKindLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "زمان‌بندی تولید" };

export default async function ProductionDayPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requirePermission("production.view");
  const sp = await searchParams;
  const today = todayIsoDate();
  const date = sp.date && isIsoDate(sp.date) ? sp.date : today;

  const db = await getDb();
  const schedule = await getDailySchedule(db, date);
  const busyStations = schedule.groups.filter((group) => group.stages.length > 0).length;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">زمان‌بندی تولید</h1>
            <span className="badge badge-blue">
              {weekdayLabel(date)} {formatJalaliDate(date)}
            </span>
            {date === today && <span className="badge badge-green">امروز</span>}
          </div>
          <p className="muted">
            برنامه‌ی روزانه‌ی ایستگاه‌ها به وقت تهران. هر مرحله‌ای که از زمان برنامه‌اش گذشته و تمام
            نشده باشد، «دیرکرد» می‌گیرد.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production/stations">
            ایستگاه‌ها
          </Link>
          <Link className="btn btn-secondary" href="/production/templates">
            الگوهای مسیر
          </Link>
          <Link className="btn btn-secondary" href="/production/downtimes">
            توقف دستگاه‌ها
          </Link>
          <Link className="btn btn-secondary" href="/production/imposition">
            ماشین‌حساب کاغذ
          </Link>
          <Link className="btn btn-secondary" href={`/production/plan?start=${date}`}>
            داشبورد برنامه‌ریزی هفته
          </Link>
          <Link className="btn btn-primary" href={`/production/week?start=${date}`}>
            نمای هفتگی
          </Link>
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">مراحل این روز</span>
          <strong className="stat-value">{toPersianDigits(schedule.totalStages)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">مراحل دیرکرد این روز</span>
          <strong className="stat-value">{toPersianDigits(schedule.overdueCount)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">ایستگاه‌های دارای کار</span>
          <strong className="stat-value">{toPersianDigits(busyStations)}</strong>
        </div>
      </div>

      <form method="get" action="/production" className="card filters">
        <label className="field">
          <span>روز</span>
          <input className="input" type="date" name="date" defaultValue={date} />
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            نمایش
          </button>
          <Link className="btn btn-secondary" href={`/production?date=${addDaysIso(date, -1)}`}>
            روز قبل
          </Link>
          <Link className="btn btn-secondary" href={`/production?date=${today}`}>
            امروز
          </Link>
          <Link className="btn btn-secondary" href={`/production?date=${addDaysIso(date, 1)}`}>
            روز بعد
          </Link>
        </div>
      </form>

      {schedule.groups.map((group) => {
        const stageById = new Map(group.stages.map((stage) => [stage.id, stage]));
        const pairLabel = (id: string) => {
          const stage = stageById.get(id);
          return stage ? `«${stage.name}» (${stage.orderNumber})` : "—";
        };
        return (
          <section className="card" key={group.stationId}>
            <div className="card-head">
              <h2 className="card-title">
                {group.stationName}
                <span className="badge badge-gray">{stationKindLabel(group.stationKind)}</span>
                {!group.isActive && <span className="badge badge-red">غیرفعال</span>}
              </h2>
              <span className="badge badge-gray">{toPersianDigits(group.stages.length)} مرحله</span>
            </div>

            {group.conflictPairs.length > 0 && (
              <p className="alert alert-warning" role="status">
                تضاد زمان‌بندی در این ایستگاه:{" "}
                {group.conflictPairs
                  .map((pair) => `${pairLabel(pair.aId)} و ${pairLabel(pair.bId)}`)
                  .join("، ")}
                . این مراحل هم‌زمان روی یک ایستگاه برنامه‌ریزی شده‌اند.
              </p>
            )}

            {group.stages.length === 0 ? (
              <p className="muted">برای این روز برنامه‌ای در این ایستگاه ثبت نشده است.</p>
            ) : (
              <div className="table-wrap">
                <table className="table schedule-table">
                  <thead>
                    <tr>
                      <th>زمان</th>
                      <th>کار و سفارش</th>
                      <th>مشتری</th>
                      <th>مسئول</th>
                      <th>مدت</th>
                      <th>وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.stages.map((stage) => (
                      <tr key={stage.id} className={stage.isOverdue ? "overdue-row" : undefined}>
                        <td>
                          <span className="line-desc">
                            {stage.plannedStart && stage.plannedEnd
                              ? formatTimeRange(stage.plannedStart, stage.plannedEnd)
                              : `در حال انجام از ${formatTehranTime(stage.actualStart)}`}
                          </span>
                          {stage.plannedStart && stage.actualStart && (
                            <span className="item-sub">
                              شروع واقعی: {formatTehranTime(stage.actualStart)}
                            </span>
                          )}
                        </td>
                        <td>
                          <Link className="line-desc link" href={`/jobs/${stage.jobId}/production`}>
                            {stage.jobDescription}
                          </Link>
                          <span className="item-sub">
                            <Link className="link code-cell" href={`/orders/${stage.orderId}`}>
                              {stage.orderNumber}
                            </Link>
                            {" · "}
                            {stage.name}
                          </span>
                        </td>
                        <td>
                          <span className="line-desc">{stage.customerName}</span>
                          <span className="item-sub">
                            تحویل {formatJalaliDate(stage.deliveryDate)}
                          </span>
                        </td>
                        <td>{stage.assigneeName ?? "بدون مسئول"}</td>
                        <td>{formatDuration(stage.durationMinutes)}</td>
                        <td>
                          <div className="badge-row">
                            <span className={stageStatusBadgeClass(stage.status)}>
                              {stageStatusLabel(stage.status)}
                            </span>
                            {stage.isOverdue && <span className="badge badge-red">دیرکرد</span>}
                            {stage.conflictIds.length > 0 && (
                              <span className="badge badge-warning">تضاد</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
