import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { decideLeaveAction } from "@/modules/employees/actions";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import { LeaveForm } from "@/modules/employees/components/leave-form";
import { leaveStatusBadgeClass } from "@/modules/employees/format";
import { listEmployeeOptions, listLeaves, type LeaveListParams } from "@/modules/employees/service";
import { LEAVE_STATUSES, leaveStatusLabel, leaveTypeLabel } from "@/modules/employees/validation";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "مرخصی‌ها" };

type SearchParams = {
  employeeId?: string;
  status?: string;
  page?: string;
  decided?: string;
  error?: string;
};

function buildHref(params: SearchParams, page: number): string {
  const sp = new URLSearchParams();
  if (params.employeeId) sp.set("employeeId", params.employeeId);
  if (params.status) sp.set("status", params.status);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/attendance/leaves?${qs}` : "/attendance/leaves";
}

export default async function LeavesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const actor = await requireUser();
  const canViewEmployees = hasPermission(actor.permissions, "employees.view");
  const canRecord = hasPermission(actor.permissions, "attendance.record");
  const canDecide = hasPermission(actor.permissions, "employees.manage");
  if (!canViewEmployees && !canRecord) notFound();

  const db = await getDb();
  const query: LeaveListParams = {
    employeeId: params.employeeId ?? "",
    status: params.status ?? "",
    page: Number(params.page ?? "1") || 1,
  };
  const [list, employees] = await Promise.all([listLeaves(db, query), listEmployeeOptions(db)]);
  const today = todayIsoDate();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">مرخصی‌ها</h1>
          <p className="muted">
            ثبت درخواست مرخصی و تأیید یا رد آن. روزهای مرخصی تأییدشده در نمای حضور «مرخصی» نشان داده
            می‌شوند و در تأخیر و اضافه‌کاری حساب نمی‌شوند.
          </p>
        </div>
      </header>

      <EmployeesNav active="leaves" canViewEmployees={canViewEmployees} />

      {params.decided === "approved" && (
        <p className="alert alert-success" role="status">
          مرخصی تأیید شد.
        </p>
      )}
      {params.decided === "rejected" && (
        <p className="alert alert-success" role="status">
          مرخصی رد شد.
        </p>
      )}
      {params.error && (
        <p className="alert alert-error" role="alert">
          {params.error}
        </p>
      )}

      {canRecord && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">ثبت درخواست مرخصی</h2>
            <span className="muted small">درخواست تا تأیید مدیر در وضعیت «در انتظار» است.</span>
          </div>
          <LeaveForm employees={employees} today={today} />
        </section>
      )}

      <form className="card filters" method="get" action="/attendance/leaves">
        <label className="field">
          <span>کارمند</span>
          <select className="input" name="employeeId" defaultValue={params.employeeId ?? ""}>
            <option value="">همه کارمندان</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.fullName} ({employee.code})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={params.status ?? ""}>
            <option value="">همه وضعیت‌ها</option>
            {LEAVE_STATUSES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            فیلتر
          </button>
          <Link className="btn btn-secondary" href="/attendance/leaves">
            پاک کردن
          </Link>
        </div>
      </form>

      {list.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">درخواست مرخصی‌ای پیدا نشد.</p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کارمند</th>
                  <th>نوع</th>
                  <th>از تاریخ</th>
                  <th>تا تاریخ</th>
                  <th>روز</th>
                  <th>وضعیت</th>
                  <th>ثبت‌کننده</th>
                  <th>تأییدکننده</th>
                  <th>توضیح</th>
                  {canDecide && <th>تصمیم</th>}
                </tr>
              </thead>
              <tbody>
                {list.items.map((leave) => (
                  <tr key={leave.id}>
                    <td>
                      <Link className="link" href={`/employees/${leave.employeeId}`}>
                        {leave.employeeName}
                      </Link>
                      <div className="muted small">
                        {leave.employeeCode}
                        {leave.department ? ` · ${leave.department}` : ""}
                      </div>
                    </td>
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
                      {leave.createdByName ?? "—"}
                      <div className="muted small">{formatDateTime(leave.createdAt)}</div>
                    </td>
                    <td>
                      {leave.decidedByName ?? "—"}
                      {leave.decidedByName && leave.decidedAt ? (
                        <div className="muted small">{formatDateTime(leave.decidedAt)}</div>
                      ) : null}
                    </td>
                    <td>{leave.reason ?? "—"}</td>
                    {canDecide && (
                      <td>
                        {leave.status === "pending" ? (
                          <div className="quick-links">
                            <form action={decideLeaveAction}>
                              <input type="hidden" name="leaveId" value={leave.id} />
                              <input type="hidden" name="decision" value="approved" />
                              <button className="btn btn-primary btn-small" type="submit">
                                تأیید
                              </button>
                            </form>
                            <form action={decideLeaveAction}>
                              <input type="hidden" name="leaveId" value={leave.id} />
                              <input type="hidden" name="decision" value="rejected" />
                              <button className="btn btn-danger btn-small" type="submit">
                                رد
                              </button>
                            </form>
                          </div>
                        ) : (
                          <span className="muted small">بررسی شده</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {list.totalPages > 1 && (
        <nav className="pagination" aria-label="صفحه‌ها">
          {list.page > 1 && (
            <Link className="btn btn-secondary btn-small" href={buildHref(params, list.page - 1)}>
              قبلی
            </Link>
          )}
          <span className="muted small">
            صفحه {toPersianDigits(list.page)} از {toPersianDigits(list.totalPages)} —{" "}
            {toPersianDigits(list.total)} درخواست
          </span>
          {list.page < list.totalPages && (
            <Link className="btn btn-secondary btn-small" href={buildHref(params, list.page + 1)}>
              بعدی
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
