import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, jalaliMonthStart, toPersianDigits, todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { requirePermission } from "@/modules/auth/guard";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import { formatMinutes, formatMinutesShort } from "@/modules/employees/attendance";
import {
  getAttendanceSummary,
  listDepartmentSuggestions,
  listEmployeeOptions,
  type AttendanceSummary,
} from "@/modules/employees/service";

export const metadata: Metadata = { title: "گزارش حضور" };

type SearchParams = { from?: string; to?: string; employeeId?: string; department?: string };

export default async function AttendanceReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("employees.view");
  const params = await searchParams;
  const db = await getDb();
  const today = todayIsoDate();
  const from = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : today;
  const employeeId = (params.employeeId ?? "").trim();
  const department = (params.department ?? "").trim();

  const [employees, departments] = await Promise.all([
    listEmployeeOptions(db),
    listDepartmentSuggestions(db),
  ]);

  let report: AttendanceSummary | null = null;
  let error: string | null = null;
  try {
    report = await getAttendanceSummary(db, { from, to, employeeId, department });
  } catch (err) {
    if (err instanceof AppError) error = err.message;
    else throw err;
  }

  const csvParams = new URLSearchParams();
  csvParams.set("from", from);
  csvParams.set("to", to);
  if (employeeId) csvParams.set("employeeId", employeeId);
  if (department) csvParams.set("department", department);
  const csvHref = `/api/attendance/export?${csvParams.toString()}`;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">گزارش حضور در بازه</h1>
          <p className="muted">
            خلاصه هر کارمند در بازه انتخابی: روزهای حاضر، غایب، مرخصی و مأموریت، جمع ساعت کار، تأخیر و
            اضافه‌کاری. مرخصی تأییدشده جای رکورد آن روز را می‌گیرد.
          </p>
        </div>
        {report && (
          <a className="btn btn-secondary" href={csvHref}>
            خروجی CSV
          </a>
        )}
      </header>

      <EmployeesNav active="reports" canViewEmployees />

      <form className="card filters" method="get" action="/attendance/reports">
        <label className="field">
          <span>از تاریخ</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={from} />
        </label>
        <label className="field">
          <span>تا تاریخ</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={to} />
        </label>
        <label className="field">
          <span>کارمند</span>
          <select className="input" name="employeeId" defaultValue={employeeId}>
            <option value="">همه کارمندان</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.fullName} ({employee.code})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>بخش</span>
          <select className="input" name="department" defaultValue={department}>
            <option value="">همه بخش‌ها</option>
            {departments.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            نمایش گزارش
          </button>
          <Link className="btn btn-secondary" href="/attendance/reports">
            ماه جاری
          </Link>
        </div>
      </form>

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <>
          <p className="muted small">
            بازه گزارش: {formatJalaliDate(report.from)} تا {formatJalaliDate(report.to)}
          </p>

          {report.rows.length === 0 ? (
            <section className="card empty-state">
              <p className="empty-title">کارمندی با این فیلترها پیدا نشد.</p>
            </section>
          ) : (
            <section className="card table-card">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>کد</th>
                      <th>کارمند</th>
                      <th>بخش</th>
                      <th>حاضر</th>
                      <th>مأموریت</th>
                      <th>غایب</th>
                      <th>مرخصی</th>
                      <th>تعطیل</th>
                      <th>جمع ساعت کار</th>
                      <th>جمع تأخیر</th>
                      <th>جمع اضافه‌کاری</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.employeeId}>
                        <td dir="ltr">{row.code}</td>
                        <td>
                          <Link className="link" href={`/employees/${row.employeeId}`}>
                            {row.fullName}
                          </Link>
                        </td>
                        <td>{row.department ?? "—"}</td>
                        <td>{toPersianDigits(row.presentDays)}</td>
                        <td>{toPersianDigits(row.missionDays)}</td>
                        <td>{toPersianDigits(row.absentDays)}</td>
                        <td>{toPersianDigits(row.leaveDays)}</td>
                        <td>{toPersianDigits(row.offDays)}</td>
                        <td>{formatMinutes(row.workedMinutes)}</td>
                        <td>{toPersianDigits(formatMinutesShort(row.lateMinutes))}</td>
                        <td>{toPersianDigits(formatMinutesShort(row.overtimeMinutes))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>
                        <strong>جمع کل ({toPersianDigits(report.rows.length)} کارمند)</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.presentDays)}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.missionDays)}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.absentDays)}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.leaveDays)}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(report.totals.offDays)}</strong>
                      </td>
                      <td>
                        <strong>{formatMinutes(report.totals.workedMinutes)}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(formatMinutesShort(report.totals.lateMinutes))}</strong>
                      </td>
                      <td>
                        <strong>{toPersianDigits(formatMinutesShort(report.totals.overtimeMinutes))}</strong>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
