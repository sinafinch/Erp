import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, formatJalaliDate, isIsoDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { AutoSchedulePlanButton } from "@/modules/production/components/auto-schedule-plan-button";
import { formatDuration, formatTimeRange, stageStatusBadgeClass } from "@/modules/production/format";
import {
  addMinutes,
  dateToTehranLocal,
  rangesOverlap,
  startOfWeekIso,
  tehranDayRange,
  tehranLocalToDate,
} from "@/modules/production/schedule";
import { getPlannerWeek, listStations, type ScheduleStageItem } from "@/modules/production/service";
import { stageStatusLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "داشبورد برنامه‌ریزی تولید" };

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Planned range of a stage; a running stage without planned time uses its real start up to now. */
function stageSpan(stage: ScheduleStageItem, now: Date): { start: Date; end: Date } | null {
  if (stage.plannedStart && stage.plannedEnd) {
    return { start: stage.plannedStart, end: stage.plannedEnd };
  }
  const start = stage.plannedStart ?? stage.actualStart;
  if (!start) return null;
  const running = stage.status === "in_progress" || stage.status === "paused";
  const end = stage.actualEnd ?? (running ? now : addMinutes(start, stage.durationMinutes));
  return { start, end: end.getTime() > start.getTime() ? end : addMinutes(start, stage.durationMinutes) };
}

function tehranHourOf(date: Date): number {
  return Number(dateToTehranLocal(date).slice(11, 13));
}

function cellRange(date: string, hour: number): { start: Date; end: Date } {
  const start = tehranLocalToDate(`${date}T${pad2(hour)}:00`);
  if (!start) return { start: new Date(0), end: new Date(0) };
  const end =
    hour === 23
      ? tehranDayRange(date).end
      : tehranLocalToDate(`${date}T${pad2(hour + 1)}:00`) ?? tehranDayRange(date).end;
  return { start, end };
}

export default async function ProductionPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; station?: string }>;
}) {
  const actor = await requirePermission("production.view");
  const canManage = hasPermission(actor.permissions, "production.manage");
  const sp = await searchParams;
  const today = todayIsoDate();
  const now = new Date();
  const db = await getDb();
  const stations = await listStations(db, { includeInactive: true });
  const filterStation =
    sp.station && stations.some((station) => station.id === sp.station) ? sp.station : "";

  const rawStart = sp.start && isIsoDate(sp.start) ? sp.start : today;
  const week = await getPlannerWeek(db, startOfWeekIso(rawStart), now);

  const visibleDays = week.days.map((day) => ({
    ...day,
    stages: filterStation ? day.stages.filter((stage) => stage.stationId === filterStation) : day.stages,
  }));
  const unscheduled = filterStation
    ? week.unscheduled.filter((stage) => stage.stationId === filterStation)
    : week.unscheduled;
  const visibleTotal = visibleDays.reduce((sum, day) => sum + day.stages.length, 0);
  const visibleOverdue = visibleDays.reduce(
    (sum, day) => sum + day.stages.filter((stage) => stage.isOverdue).length,
    0,
  );
  const busyStations = new Set(
    visibleDays.flatMap((day) => day.stages.map((stage) => stage.stationId)),
  ).size;

  let startHour = 8;
  let endHour = 20;
  for (const day of visibleDays) {
    for (const stage of day.stages) {
      const span = stageSpan(stage, now);
      if (!span) continue;
      const startH = tehranHourOf(span.start);
      const endClock = dateToTehranLocal(span.end).slice(11, 16).split(":").map(Number);
      const endH = endClock[0] + (endClock[1] ?? 0) / 60;
      startHour = Math.min(startHour, startH);
      endHour = Math.max(endHour, Math.ceil(endH));
    }
  }
  startHour = Math.max(0, startHour);
  endHour = Math.min(24, Math.max(startHour + 1, endHour));
  const hours = Array.from({ length: endHour - startHour }, (_, index) => startHour + index);
  const stationQuery = filterStation ? `&station=${filterStation}` : "";

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">داشبورد برنامه‌ریزی تولید</h1>
            <span className="badge badge-blue">
              {formatJalaliDate(week.startDate)} تا {formatJalaliDate(week.endDate)}
            </span>
          </div>
          <p className="muted">
            برنامه‌ی همه‌ی سفارش‌ها بر اساس روزهای هفته و ساعت‌های روز، به وقت تهران. هر مرحله در
            ساعت‌هایی که در آن‌ها اجرا می‌شود دیده می‌شود.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/production?date=${today}`}>
            نمای امروز
          </Link>
          <Link className="btn btn-secondary" href={`/production/week?start=${week.startDate}`}>
            نمای هفتگی خلاصه
          </Link>
          <Link
            className="btn btn-secondary"
            href={`/production/plan?start=${addDaysIso(week.startDate, -7)}${stationQuery}`}
          >
            هفته قبل
          </Link>
          <Link
            className="btn btn-secondary"
            href={`/production/plan${filterStation ? `?station=${filterStation}` : ""}`}
          >
            این هفته
          </Link>
          <Link
            className="btn btn-primary"
            href={`/production/plan?start=${addDaysIso(week.startDate, 7)}${stationQuery}`}
          >
            هفته بعد
          </Link>
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">مراحل این هفته</span>
          <strong className="stat-value">{toPersianDigits(visibleTotal)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">دیرکرد این هفته</span>
          <strong className="stat-value">{toPersianDigits(visibleOverdue)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">بدون زمان‌بندی</span>
          <strong className="stat-value">{toPersianDigits(unscheduled.length)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">ایستگاه‌های درگیر</span>
          <strong className="stat-value">{toPersianDigits(busyStations)}</strong>
        </div>
      </div>

      <form method="get" action="/production/plan" className="card filters">
        <input type="hidden" name="start" value={week.startDate} />
        <label className="field">
          <span>ایستگاه</span>
          <select className="input" name="station" defaultValue={filterStation}>
            <option value="">همه‌ی ایستگاه‌ها</option>
            {stations.map((station) => (
              <option key={station.id} value={station.id}>
                {station.name}
                {station.isActive ? "" : " (غیرفعال)"}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            نمایش
          </button>
          {filterStation && (
            <Link className="btn btn-secondary" href={`/production/plan?start=${week.startDate}`}>
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">برنامه‌ی هفتگی به تفکیک روز و ساعت</h2>
          <span className="badge badge-gray">ساعت‌ها به وقت تهران</span>
        </div>
        <div className="plan-legend">
          <span>راهنما:</span>
          <span className="badge badge-gray">در انتظار</span>
          <span className="badge badge-blue">در حال انجام</span>
          <span className="badge badge-warning">متوقف</span>
          <span className="badge badge-green">تمام‌شده</span>
          <span className="badge badge-red">دیرکرد</span>
          <span className="badge badge-warning">تضاد</span>
        </div>
        {visibleTotal === 0 ? (
          <p className="muted">
            برای این هفته مرحله‌ی زمان‌بندی‌شده‌ای نیست. مراحل بدون زمان‌بندی را پایین‌تر ببینید.
          </p>
        ) : (
          <>
            <div className="plan-grid-wrap">
              <table className="plan-grid">
                <thead>
                  <tr>
                    <th className="plan-hour">ساعت</th>
                    {visibleDays.map((day) => (
                      <th key={day.date} className={day.date === today ? "today-col" : undefined}>
                        {day.weekday}
                        <span className="item-sub">{formatJalaliDate(day.date)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {hours.map((hour) => (
                    <tr key={hour}>
                      <th className="plan-hour">{toPersianDigits(`${pad2(hour)}:00`)}</th>
                      {visibleDays.map((day) => {
                        const range = cellRange(day.date, hour);
                        const cellStages = day.stages.filter((stage) => {
                          const span = stageSpan(stage, now);
                          return span ? rangesOverlap(span.start, span.end, range.start, range.end) : false;
                        });
                        return (
                          <td key={day.date} className={day.date === today ? "today-col" : undefined}>
                            <div className="plan-cell">
                              {cellStages.map((stage) => {
                                const span = stageSpan(stage, now)!;
                                return (
                                  <Link
                                    key={stage.id}
                                    href={`/jobs/${stage.jobId}/production`}
                                    className={`plan-block plan-block--${stage.status}${
                                      stage.isOverdue ? " plan-block--overdue" : ""
                                    }`}
                                    title={`${stage.name} · ${stage.jobDescription} · ${stage.orderNumber} · ${formatTimeRange(span.start, span.end)}`}
                                  >
                                    <strong>{stage.name}</strong>
                                    <span className="plan-meta">
                                      {stage.orderNumber} · {stage.jobDescription}
                                    </span>
                                    <span className="plan-meta">
                                      {stage.stationName}
                                      {stage.assigneeName ? ` · ${stage.assigneeName}` : ""}
                                    </span>
                                    <span className="plan-meta">
                                      {formatTimeRange(span.start, span.end)}
                                    </span>
                                    <span className="badge-row">
                                      <span className={stageStatusBadgeClass(stage.status)}>
                                        {stageStatusLabel(stage.status)}
                                      </span>
                                      {stage.isOverdue && <span className="badge badge-red">دیرکرد</span>}
                                      {stage.conflictIds.length > 0 && (
                                        <span className="badge badge-warning">تضاد</span>
                                      )}
                                    </span>
                                  </Link>
                                );
                              })}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              اگر مرحله‌ای چند ساعت طول بکشد، در همه‌ی ساعت‌های خودش نشان داده می‌شود. برای دیدن
              مسیر کامل کار روی کادر آن بزنید.
            </p>
          </>
        )}
      </section>

      <section className="card" id="unscheduled">
        <div className="card-head">
          <h2 className="card-title">
            مراحل بدون زمان‌بندی
            <span className="badge badge-gray">{toPersianDigits(unscheduled.length)} مرحله</span>
          </h2>
          <div className="quick-links">
            {canManage && unscheduled.length > 0 && <AutoSchedulePlanButton />}
            <Link className="btn btn-secondary btn-small" href="/production/templates">
              الگوهای مسیر
            </Link>
          </div>
        </div>
        {unscheduled.length === 0 ? (
          <p className="muted">همه‌ی مراحل باز زمان برنامه‌ریزی‌شده دارند.</p>
        ) : (
          <>
            <p className="muted small">
              این مراحل هنوز زمان شروع و پایان ندارند، پس در جدول هفته دیده نمی‌شوند. دکمه‌ی
              «زمان‌بندی خودکار همه» آن‌ها را به ترتیب نزدیک‌ترین تحویل، پشت سر هم و بدون تداخل روی
              ایستگاه‌ها می‌چیند. زمان هر مرحله را هم می‌شود از صفحه‌ی مسیر تولید هر کار («زمان‌بندی
              خودکار» یا ویرایش مرحله) تنظیم کرد.
            </p>
            <div className="table-wrap">
              <table className="table schedule-table">
                <thead>
                  <tr>
                    <th>مرحله</th>
                    <th>کار و سفارش</th>
                    <th>مشتری</th>
                    <th>تحویل</th>
                    <th>مسئول</th>
                    <th>مدت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {unscheduled.map((stage) => (
                    <tr key={stage.id}>
                      <td>
                        <span className="line-desc">{stage.name}</span>
                        <span className="item-sub">{stage.stationName}</span>
                      </td>
                      <td>
                        <Link className="link line-desc" href={`/jobs/${stage.jobId}/production`}>
                          {stage.jobDescription}
                        </Link>
                        <span className="item-sub">{stage.orderNumber}</span>
                      </td>
                      <td>{stage.customerName}</td>
                      <td>{formatJalaliDate(stage.deliveryDate)}</td>
                      <td>{stage.assigneeName ?? "بدون مسئول"}</td>
                      <td>{formatDuration(stage.durationMinutes)}</td>
                      <td>
                        <Link
                          className="btn btn-secondary btn-small"
                          href={`/jobs/${stage.jobId}/production`}
                        >
                          مسیر تولید
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
