import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, formatJalaliDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { quickPunchAction } from "@/modules/employees/actions";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import {
  formatMinutesShort,
  formatTimeDisplay,
  normalizeTime,
  weekdayLabel,
  weekdayOf,
} from "@/modules/employees/attendance";
import { attendanceBadgeClass, shiftCellStyle, toFa } from "@/modules/employees/format";
import { getDayBoard } from "@/modules/employees/service";
import { attendanceStatusLabel } from "@/modules/employees/validation";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "حضور امروز" };

type SearchParams = { date?: string; punched?: string; error?: string };

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const actor = await requireUser();
  const canRecord = hasPermission(actor.permissions, "attendance.record");
  const canViewEmployees = hasPermission(actor.permissions, "employees.view");
  if (!canRecord && !canViewEmployees) notFound();

  const today = todayIsoDate();
  const date = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
  const isToday = date === today;

  const db = await getDb();
  const board = await getDayBoard(db, date);

  const counts = { present: 0, absent: 0, leave: 0, off: 0, none: 0 };
  for (const row of board.rows) {
    if (row.effectiveStatus === "present" || row.effectiveStatus === "mission") counts.present += 1;
    else if (row.effectiveStatus === "leave") counts.leave += 1;
    else if (row.effectiveStatus === "absent") counts.absent += 1;
    else if (row.effectiveStatus === "off") counts.off += 1;
    else if (row.effectiveStatus === "none") {
      if (row.shift) counts.absent += 1;
      else counts.off += 1;
      counts.none += 1;
    }
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">{isToday ? "حضور امروز" : `حضور ${formatJalaliDate(board.date)}`}</h1>
          <p className="muted">
            {weekdayLabel(weekdayOf(board.date))} {formatJalaliDate(board.date)}
            {board.isWeekend ? " · جمعه" : ""} — ورود و خروج سریع، تأخیر و اضافه‌کاری از شیفت همان روز
            حساب می‌شود.
          </p>
        </div>
        {canRecord && (
          <Link className="btn btn-primary" href="/attendance/record">
            ثبت دستی حضور
          </Link>
        )}
      </header>

      <EmployeesNav active="today" canViewEmployees={canViewEmployees} />

      {params.punched === "in" && (
        <p className="alert alert-success" role="status">
          ورود ثبت شد.
        </p>
      )}
      {params.punched === "out" && (
        <p className="alert alert-success" role="status">
          خروج ثبت شد و تأخیر/اضافه‌کاری حساب شد.
        </p>
      )}
      {params.error && (
        <p className="alert alert-error" role="alert">
          {params.error}
        </p>
      )}

      <div className="card filters">
        <form method="get" action="/attendance" className="quick-links">
          <label className="field">
            <span>نمایش روز</span>
            <input className="input" type="date" name="date" dir="ltr" defaultValue={date} max={today} />
          </label>
          <button className="btn btn-primary" type="submit">
            نمایش
          </button>
        </form>
        <div className="filter-actions">
          <Link className="btn btn-secondary btn-small" href={`/attendance?date=${addDaysIso(date, -1)}`}>
            روز قبل
          </Link>
          <Link className="btn btn-secondary btn-small" href="/attendance">
            امروز
          </Link>
          <Link className="btn btn-secondary btn-small" href={`/attendance?date=${addDaysIso(date, 1)}`}>
            روز بعد
          </Link>
        </div>
      </div>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">حاضر</span>
          <strong className="stat-value stat-ok">{toPersianDigits(counts.present)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">غایب / ثبت‌نشده با شیفت</span>
          <strong className={counts.absent > 0 ? "stat-value stat-danger" : "stat-value"}>
            {toPersianDigits(counts.absent)}
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">مرخصی</span>
          <strong className="stat-value">{toPersianDigits(counts.leave)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">تعطیل</span>
          <strong className="stat-value">{toPersianDigits(counts.off)}</strong>
        </div>
      </div>

      {board.rows.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز کارمندی ثبت نشده است.</p>
          <p className="muted">اول از بخش «کارمندان» کارمند بسازید.</p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کارمند</th>
                  <th>شیفت</th>
                  <th>وضعیت</th>
                  <th>ورود</th>
                  <th>خروج</th>
                  <th>تأخیر</th>
                  <th>اضافه‌کاری</th>
                  <th>کارکرد</th>
                  {canRecord && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {board.rows.map((row) => {
                  const record = row.record;
                  const onLeave = row.effectiveStatus === "leave";
                  const canPunchIn =
                    canRecord && isToday && !onLeave && !record?.checkIn && record?.status !== "off";
                  const canPunchOut =
                    canRecord && isToday && !onLeave && Boolean(record?.checkIn) && !record?.checkOut;
                  return (
                    <tr key={row.employeeId} className={row.isActive ? "" : "inactive-row"}>
                      <td>
                        <Link className="link" href={`/employees/${row.employeeId}`}>
                          {row.fullName}
                        </Link>
                        <div className="muted small">
                          {row.code} · {row.position}
                          {row.isActive ? "" : " · غیرفعال"}
                        </div>
                      </td>
                      <td>
                        {row.shift ? (
                          <span className="badge shift-badge" style={shiftCellStyle(row.shift.color)}>
                            {row.shift.name} ({formatTimeDisplay(row.shift.startTime)}–
                            {formatTimeDisplay(row.shift.endTime)})
                          </span>
                        ) : (
                          <span className="muted">تعطیل</span>
                        )}
                      </td>
                      <td>
                        {onLeave ? (
                          <span className={attendanceBadgeClass("leave")}>
                            مرخصی تأییدشده
                          </span>
                        ) : record ? (
                          <span className={attendanceBadgeClass(record.status)}>
                            {attendanceStatusLabel(record.status)}
                          </span>
                        ) : (
                          <span className="badge badge-gray">ثبت نشده</span>
                        )}
                        {record?.note && <div className="muted small">{record.note}</div>}
                      </td>
                      <td dir="ltr">{formatTimeDisplay(record?.checkIn ?? null)}</td>
                      <td dir="ltr">{formatTimeDisplay(record?.checkOut ?? null)}</td>
                      <td>{toPersianDigits(formatMinutesShort(record?.lateMinutes ?? 0))}</td>
                      <td>{toPersianDigits(formatMinutesShort(record?.overtimeMinutes ?? 0))}</td>
                      <td>{toPersianDigits(formatMinutesShort(record?.workedMinutes ?? 0))}</td>
                      {canRecord && (
                        <td>
                          <div className="quick-links">
                            {canPunchIn && (
                              <form action={quickPunchAction}>
                                <input type="hidden" name="employeeId" value={row.employeeId} />
                                <input type="hidden" name="date" value={date} />
                                <input type="hidden" name="kind" value="in" />
                                <input
                                  type="hidden"
                                  name="time"
                                  value={normalizeTime(tehranClock()) ?? ""}
                                />
                                <button className="btn btn-primary btn-small" type="submit">
                                  ثبت ورود
                                </button>
                              </form>
                            )}
                            {canPunchOut && (
                              <form action={quickPunchAction}>
                                <input type="hidden" name="employeeId" value={row.employeeId} />
                                <input type="hidden" name="date" value={date} />
                                <input type="hidden" name="kind" value="out" />
                                <input
                                  type="hidden"
                                  name="time"
                                  value={normalizeTime(tehranClock()) ?? ""}
                                />
                                <button className="btn btn-primary btn-small" type="submit">
                                  ثبت خروج
                                </button>
                              </form>
                            )}
                            {!onLeave && !canPunchIn && !canPunchOut && (
                              <Link
                                className="link small"
                                href={`/attendance/record?employeeId=${row.employeeId}&date=${date}`}
                              >
                                {isToday ? "ثبت / اصلاح" : "ثبت دستی / اصلاح"}
                              </Link>
                            )}
                            {onLeave && (
                              <Link
                                className="link small"
                                href={`/attendance/record?employeeId=${row.employeeId}&date=${date}`}
                              >
                                مشاهده
                              </Link>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="muted small">
        «ثبت ورود» و «ثبت خروج» فقط برای امروز فعال است و ساعت جاری تهران را ثبت می‌کند. برای روزهای گذشته
        یا اصلاح ساعت‌ها از «ثبت دستی» استفاده کنید. تأخیر و اضافه‌کاری در سرور از شیفت همان روز حساب
        می‌شود. ({toFa(date)})
      </p>
    </div>
  );
}

function tehranClock(): string {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
  return normalizeTime(formatted) ?? "00:00";
}
