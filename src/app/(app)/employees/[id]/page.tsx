import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { formatMinutes, formatTimeDisplay, weekdayLabel } from "@/modules/employees/attendance";
import { PhotoForm } from "@/modules/employees/components/photo-form";
import { leaveStatusBadgeClass, shiftCellStyle, toFa } from "@/modules/employees/format";
import {
  getEmployee,
  getEmployeeMonthSummary,
  getEmployeeWeekShifts,
  listLeaves,
} from "@/modules/employees/service";
import { employmentTypeLabel, leaveStatusLabel, leaveTypeLabel } from "@/modules/employees/validation";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "پرونده کارمند" };

export default async function EmployeeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const { id } = await params;
  const { created, updated } = await searchParams;
  const actor = await requirePermission("employees.view");
  const canManage = hasPermission(actor.permissions, "employees.manage");

  const db = await getDb();
  const employee = await getEmployee(db, id);
  if (!employee) notFound();

  const [week, month, leaves, currency] = await Promise.all([
    getEmployeeWeekShifts(db, employee.id),
    getEmployeeMonthSummary(db, employee.id),
    listLeaves(db, { employeeId: employee.id, pageSize: 10 }),
    getCurrency(db),
  ]);
  const money = currencyLabel(currency);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">{employee.fullName}</h1>
            <span className="badge badge-gray" dir="ltr">
              {employee.code}
            </span>
            <span className="badge badge-blue">{employmentTypeLabel(employee.employmentType)}</span>
            {employee.isActive ? (
              <span className="badge badge-green">فعال</span>
            ) : (
              <span className="badge badge-red">غیرفعال</span>
            )}
          </div>
          <p className="muted">
            {employee.position}
            {employee.department ? ` · ${employee.department}` : ""}
            {employee.stationName ? ` · ایستگاه ${employee.stationName}` : ""}
          </p>
        </div>
        <div className="quick-links">
          {canManage && (
            <Link className="btn btn-primary" href={`/employees/${employee.id}/edit`}>
              ویرایش کارمند
            </Link>
          )}
          <Link className="btn btn-secondary" href={`/attendance/record?employeeId=${employee.id}`}>
            ثبت حضور
          </Link>
          <Link className="btn btn-secondary" href="/employees">
            بازگشت
          </Link>
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          کارمند ثبت شد.
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          کارمند ذخیره شد.
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات کارمند</h2>
        </div>
        <div className="employee-top">
          <div className="employee-photo">
            {employee.hasPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/employees/${employee.id}/photo`} alt={`عکس ${employee.fullName}`} />
            ) : (
              <span className="muted small">بدون عکس</span>
            )}
          </div>
          <dl className="kv employee-kv">
            <div>
              <dt>کد کارمند</dt>
              <dd dir="ltr" style={{ textAlign: "right" }}>
                {employee.code}
              </dd>
            </div>
            <div>
              <dt>کد ملی</dt>
              <dd dir="ltr">{employee.nationalId ?? "—"}</dd>
            </div>
            <div>
              <dt>تاریخ تولد</dt>
              <dd>{employee.birthDate ? formatJalaliDate(employee.birthDate) : "—"}</dd>
            </div>
            <div>
              <dt>تلفن</dt>
              <dd dir="ltr">{employee.phone ?? "—"}</dd>
            </div>
            <div>
              <dt>موبایل</dt>
              <dd dir="ltr">{employee.mobile ?? "—"}</dd>
            </div>
            <div>
              <dt>ایمیل</dt>
              <dd dir="ltr">{employee.email ?? "—"}</dd>
            </div>
            <div>
              <dt>سمت</dt>
              <dd>{employee.position}</dd>
            </div>
            <div>
              <dt>بخش</dt>
              <dd>{employee.department ?? "—"}</dd>
            </div>
            <div>
              <dt>ایستگاه کاری</dt>
              <dd>{employee.stationName ?? "—"}</dd>
            </div>
            <div>
              <dt>تاریخ استخدام</dt>
              <dd>{formatJalaliDate(employee.hireDate)}</dd>
            </div>
            <div>
              <dt>نوع همکاری</dt>
              <dd>{employmentTypeLabel(employee.employmentType)}</dd>
            </div>
            <div>
              <dt>مبلغ پایه ماهانه</dt>
              <dd>
                {employee.baseSalary !== null
                  ? formatPrice(employee.baseSalary, money)
                  : "— (ثبت نشده)"}
              </dd>
            </div>
            <div>
              <dt>شماره حساب / شبا</dt>
              <dd dir="ltr">{employee.bankAccount ?? "—"}</dd>
            </div>
            <div>
              <dt>کاربر سامانه</dt>
              <dd>
                {employee.userId && employee.userName ? (
                  <Link href={`/users/${employee.userId}`}>
                    {employee.userName} ({employee.userEmail})
                  </Link>
                ) : (
                  "— (وصل نیست)"
                )}
              </dd>
            </div>
            <div className="kv-wide">
              <dt>آدرس</dt>
              <dd className={employee.address ? "pre-line" : ""}>{employee.address ?? "—"}</dd>
            </div>
            <div className="kv-wide">
              <dt>توضیحات</dt>
              <dd className="pre-line">{employee.notes ?? "—"}</dd>
            </div>
            <div>
              <dt>ثبت</dt>
              <dd>{formatDateTime(employee.createdAt)}</dd>
            </div>
            <div>
              <dt>آخرین ویرایش</dt>
              <dd>{formatDateTime(employee.updatedAt)}</dd>
            </div>
          </dl>
        </div>

        {canManage && (
          <div className="sub-card">
            <h3 className="card-title">عکس کارمند</h3>
            <PhotoForm employeeId={employee.id} hasPhoto={employee.hasPhoto} />
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">شیفت هفته</h2>
          <span className="muted small">
            {toFa(week.weekStart)} تا {toFa(week.weekEnd)} ·{" "}
            <Link className="link" href={`/shifts?week=${week.weekStart}`}>
              تغییر در جدول هفته
            </Link>
          </span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>روز</th>
                <th>تاریخ</th>
                <th>شیفت</th>
              </tr>
            </thead>
            <tbody>
              {week.days.map((day) => (
                <tr key={day.weekday} className={day.weekday === 6 ? "weekend-row" : ""}>
                  <td>{weekdayLabel(day.weekday)}</td>
                  <td dir="ltr" style={{ textAlign: "right" }}>
                    {toFa(day.date)}
                  </td>
                  <td>
                    {day.shift ? (
                      <span className="badge shift-badge" style={shiftCellStyle(day.shift.color)}>
                        {day.shift.name} ({formatTimeDisplay(day.shift.startTime)} تا{" "}
                        {formatTimeDisplay(day.shift.endTime)})
                      </span>
                    ) : (
                      <span className="muted">تعطیل</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            خلاصه حضور این ماه
            <span className="badge badge-gray">
              {formatJalaliDate(month.from)} تا {formatJalaliDate(month.to)}
            </span>
          </h2>
          <span className="muted small">مرخصی‌های تأییدشده در تأخیر و اضافه‌کاری حساب نمی‌شوند.</span>
        </div>
        <div className="stats">
          <div className="card stat">
            <span className="stat-label">روزهای حاضر</span>
            <strong className="stat-value">{toPersianDigits(month.row.presentDays)}</strong>
            {month.row.missionDays > 0 && (
              <span className="muted small">{toPersianDigits(month.row.missionDays)} روز مأموریت</span>
            )}
          </div>
          <div className="card stat">
            <span className="stat-label">روزهای غایب</span>
            <strong className="stat-value">{toPersianDigits(month.row.absentDays)}</strong>
          </div>
          <div className="card stat">
            <span className="stat-label">روزهای مرخصی</span>
            <strong className="stat-value">{toPersianDigits(month.row.leaveDays)}</strong>
          </div>
          <div className="card stat">
            <span className="stat-label">جمع ساعت کار</span>
            <strong className="stat-value">{formatMinutes(month.row.workedMinutes)}</strong>
          </div>
          <div className="card stat">
            <span className="stat-label">جمع تأخیر</span>
            <strong className="stat-value">{formatMinutes(month.row.lateMinutes)}</strong>
          </div>
          <div className="card stat">
            <span className="stat-label">جمع اضافه‌کاری</span>
            <strong className="stat-value">{formatMinutes(month.row.overtimeMinutes)}</strong>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            مرخصی‌ها
            <span className="badge badge-gray">{toPersianDigits(leaves.total)}</span>
          </h2>
          <Link className="link" href="/attendance/leaves">
            همه مرخصی‌ها
          </Link>
        </div>
        {leaves.items.length === 0 ? (
          <p className="muted">هنوز درخواست مرخصی برای این کارمند ثبت نشده است.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>نوع</th>
                  <th>از تاریخ</th>
                  <th>تا تاریخ</th>
                  <th>روز</th>
                  <th>وضعیت</th>
                  <th>بررسی‌کننده</th>
                  <th>توضیح</th>
                </tr>
              </thead>
              <tbody>
                {leaves.items.map((leave) => (
                  <tr key={leave.id}>
                    <td>{leaveTypeLabel(leave.type)}</td>
                    <td>{formatJalaliDate(leave.fromDate)}</td>
                    <td>{formatJalaliDate(leave.toDate)}</td>
                    <td>{toPersianDigits(leave.days)}</td>
                    <td>
                      <span className={leaveStatusBadgeClass(leave.status)}>
                        {leaveStatusLabel(leave.status)}
                      </span>
                    </td>
                    <td>
                      {leave.decidedByName ?? "—"}
                      {leave.decidedByName && leave.decidedAt ? ` · ${formatDateTime(leave.decidedAt)}` : ""}
                    </td>
                    <td>{leave.reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </div>
  );
}
