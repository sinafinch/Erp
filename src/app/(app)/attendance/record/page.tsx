import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { formatJalaliDate, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { AttendanceForm } from "@/modules/employees/components/attendance-form";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import {
  formatMinutes,
  formatTimeDisplay,
  weekdayLabel,
  weekdayOf,
} from "@/modules/employees/attendance";
import { attendanceBadgeClass, shiftCellStyle, toFa } from "@/modules/employees/format";
import { getAttendanceForEdit, listEmployeeOptions } from "@/modules/employees/service";
import {
  attendanceStatusLabel,
  leaveStatusLabel,
  leaveTypeLabel,
} from "@/modules/employees/validation";

export const metadata: Metadata = { title: "ثبت دستی حضور" };

type SearchParams = { employeeId?: string; date?: string };

export default async function AttendanceRecordPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("attendance.record");
  const params = await searchParams;
  const db = await getDb();
  const today = todayIsoDate();
  const date = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
  const employeeId = (params.employeeId ?? "").trim();

  const [employees, edit] = await Promise.all([
    listEmployeeOptions(db),
    employeeId ? getAttendanceForEdit(db, employeeId, date) : Promise.resolve(null),
  ]);

  const locked = edit ? { employeeId: edit.employeeId, fullName: edit.fullName, workDate: edit.workDate } : undefined;
  const record = edit?.record ?? null;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ثبت دستی حضور</h1>
          <p className="muted">
            برای روزهای گذشته یا اصلاح ساعت‌ها. ثبت دوباره برای همان کارمند و روز، رکورد قبلی را اصلاح
            می‌کند.
          </p>
        </div>
      </header>

      <EmployeesNav active="today" canViewEmployees />

      {edit?.leave && (
        <p className="alert alert-warning" role="status">
          برای این روز مرخصی تأییدشده ({leaveTypeLabel(edit.leave.type)}، {formatJalaliDate(edit.leave.fromDate)} تا{" "}
          {formatJalaliDate(edit.leave.toDate)}) ثبت شده است؛ روزهای مرخصی تأییدشده در نمای حضور با رنگ
          «مرخصی» می‌آیند و در تأخیر و اضافه‌کاری حساب نمی‌شوند.
        </p>
      )}

      {edit && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">
              {edit.fullName} — {weekdayLabel(weekdayOf(edit.workDate))} {formatJalaliDate(edit.workDate)}
            </h2>
            {record && (
              <span className={attendanceBadgeClass(record.status)}>
                {attendanceStatusLabel(record.status)}
              </span>
            )}
          </div>
          <dl className="kv">
            <div>
              <dt>شیفت آن روز</dt>
              <dd>
                {edit.shift ? (
                  <span className="badge shift-badge" style={shiftCellStyle(edit.shift.color)}>
                    {edit.shift.name} ({formatTimeDisplay(edit.shift.startTime)} تا{" "}
                    {formatTimeDisplay(edit.shift.endTime)}) — استراحت {toFa(edit.shift.breakMinutes)} دقیقه
                  </span>
                ) : (
                  "بدون شیفت (تأخیر و اضافه‌کاری صفر)"
                )}
              </dd>
            </div>
            {record && (
              <>
                <div>
                  <dt>ورود / خروج ثبت‌شده</dt>
                  <dd dir="ltr" style={{ textAlign: "right" }}>
                    {formatTimeDisplay(record.checkIn)} — {formatTimeDisplay(record.checkOut)}
                  </dd>
                </div>
                <div>
                  <dt>تأخیر</dt>
                  <dd>{formatMinutes(record.lateMinutes)}</dd>
                </div>
                <div>
                  <dt>اضافه‌کاری</dt>
                  <dd>{formatMinutes(record.overtimeMinutes)}</dd>
                </div>
                <div>
                  <dt>کارکرد</dt>
                  <dd>{formatMinutes(record.workedMinutes)}</dd>
                </div>
                <div>
                  <dt>ثبت‌کننده</dt>
                  <dd>{record.recordedByName ?? "—"}</dd>
                </div>
                {record.note && (
                  <div className="kv-wide">
                    <dt>یادداشت</dt>
                    <dd>{record.note}</dd>
                  </div>
                )}
              </>
            )}
          </dl>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">فرم حضور</h2>
          {edit?.leave && (
            <span className="badge badge-blue">مرخصی {leaveStatusLabel("approved")}</span>
          )}
        </div>
        <AttendanceForm
          employees={employees}
          locked={locked}
          initial={{
            employeeId: edit?.employeeId ?? "",
            workDate: edit?.workDate ?? date,
            status: record?.status ?? "present",
            checkIn: record?.checkIn ?? "",
            checkOut: record?.checkOut ?? "",
            note: record?.note ?? "",
          }}
        />
      </section>
    </div>
  );
}
