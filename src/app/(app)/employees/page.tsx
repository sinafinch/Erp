import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import {
  countPendingLeaves,
  getEmployeeStats,
  listDepartmentSuggestions,
  listEmployees,
  type EmployeeListParams,
} from "@/modules/employees/service";
import { employmentTypeLabel } from "@/modules/employees/validation";

export const metadata: Metadata = { title: "کارمندان" };

type SearchParams = {
  q?: string;
  department?: string;
  status?: string;
  page?: string;
  created?: string;
  updated?: string;
};

function buildHref(params: SearchParams, page: number): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.department) sp.set("department", params.department);
  if (params.status) sp.set("status", params.status);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `/employees?${qs}` : "/employees";
}

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const actor = await requirePermission("employees.view");
  const canManage = hasPermission(actor.permissions, "employees.manage");

  const db = await getDb();
  const query: EmployeeListParams = {
    q: params.q ?? "",
    department: params.department ?? "",
    status: params.status ?? "",
    page: Number(params.page ?? "1") || 1,
  };
  const [list, stats, departments, pendingLeaves] = await Promise.all([
    listEmployees(db, query),
    getEmployeeStats(db),
    listDepartmentSuggestions(db),
    countPendingLeaves(db),
  ]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کارمندان</h1>
          <p className="muted">پرونده کارمندان، شیفت هفتگی، حضور و مرخصی‌ها.</p>
        </div>
        {canManage && (
          <Link className="btn btn-primary" href="/employees/new">
            کارمند جدید
          </Link>
        )}
      </header>

      <EmployeesNav active="employees" canViewEmployees />

      {params.created && (
        <p className="alert alert-success" role="status">
          کارمند ثبت شد.
        </p>
      )}

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">کل کارمندان</span>
          <strong className="stat-value">{toPersianDigits(stats.total)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">کارمندان فعال</span>
          <strong className="stat-value">{toPersianDigits(stats.active)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">غیرفعال</span>
          <strong className="stat-value">{toPersianDigits(stats.inactive)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">مرخصی‌های در انتظار</span>
          <strong className={pendingLeaves > 0 ? "stat-value stat-danger" : "stat-value"}>
            {toPersianDigits(pendingLeaves)}
          </strong>
        </div>
      </div>

      <form className="card filters" method="get" action="/employees">
        <label className="field">
          <span>جستجو (نام، کد، کد ملی، موبایل، سمت، بخش)</span>
          <input className="input" name="q" defaultValue={params.q ?? ""} placeholder="مثلاً EMP-0001 یا مریم" />
        </label>
        <label className="field">
          <span>بخش</span>
          <select className="input" name="department" defaultValue={params.department ?? ""}>
            <option value="">همه بخش‌ها</option>
            {departments.map((department) => (
              <option key={department} value={department}>
                {department}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={params.status ?? ""}>
            <option value="">همه</option>
            <option value="active">فعال</option>
            <option value="inactive">غیرفعال</option>
          </select>
        </label>
        <div className="filter-actions">
          <button className="btn btn-primary" type="submit">
            جستجو
          </button>
          <Link className="btn btn-secondary" href="/employees">
            پاک کردن
          </Link>
        </div>
      </form>

      {list.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">کارمندی پیدا نشد.</p>
          <p className="muted">
            {params.q || params.department || params.status
              ? "فیلترها را عوض کنید."
              : "اولین کارمند را ثبت کنید."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>نام و نام خانوادگی</th>
                  <th>سمت</th>
                  <th>بخش</th>
                  <th>موبایل</th>
                  <th>همکاری</th>
                  <th>ایستگاه کاری</th>
                  <th>کاربر سامانه</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((employee) => (
                  <tr key={employee.id}>
                    <td dir="ltr">{employee.code}</td>
                    <td>
                      <Link className="link" href={`/employees/${employee.id}`}>
                        {employee.fullName}
                      </Link>
                    </td>
                    <td>{employee.position}</td>
                    <td>{employee.department ?? "—"}</td>
                    <td dir="ltr">{employee.mobile ?? "—"}</td>
                    <td>{employmentTypeLabel(employee.employmentType)}</td>
                    <td>{employee.stationName ?? "—"}</td>
                    <td>{employee.userName ?? "—"}</td>
                    <td>
                      {employee.isActive ? (
                        <span className="badge badge-green">فعال</span>
                      ) : (
                        <span className="badge badge-red">غیرفعال</span>
                      )}
                    </td>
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
            {toPersianDigits(list.total)} کارمند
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
