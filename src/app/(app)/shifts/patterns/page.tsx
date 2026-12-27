import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import { ShiftPatternForm } from "@/modules/employees/components/shift-pattern-form";
import { formatMinutes, formatTimeDisplay } from "@/modules/employees/attendance";
import { shiftCellStyle } from "@/modules/employees/format";
import { listShiftPatterns } from "@/modules/employees/service";

export const metadata: Metadata = { title: "الگوهای شیفت" };

export default async function ShiftPatternsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; updated?: string; deleted?: string; error?: string }>;
}) {
  const params = await searchParams;
  const actor = await requirePermission("employees.view");
  const canManage = hasPermission(actor.permissions, "employees.manage");
  const db = await getDb();
  const patterns = await listShiftPatterns(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">الگوهای شیفت</h1>
          <p className="muted">
            مثلاً صبح ۰۸:۰۰ تا ۱۶:۰۰، عصر ۱۶:۰۰ تا ۲۴:۰۰، شب ۲۴:۰۰ تا ۰۸:۰۰. شیفتی که پایانش بعد از
            شروع نباشد (مثل ۲۴ تا ۸) شیفت شب است و از نیمه‌شب می‌گذرد.
          </p>
        </div>
        <Link className="btn btn-secondary" href="/shifts">
          جدول هفته
        </Link>
      </header>

      <EmployeesNav active="patterns" canViewEmployees />

      {params.created && (
        <p className="alert alert-success" role="status">
          الگوی شیفت ثبت شد.
        </p>
      )}
      {params.updated && (
        <p className="alert alert-success" role="status">
          الگوی شیفت ذخیره شد.
        </p>
      )}
      {params.deleted && (
        <p className="alert alert-success" role="status">
          الگوی شیفت حذف شد.
        </p>
      )}
      {params.error && (
        <p className="alert alert-error" role="alert">
          {params.error}
        </p>
      )}

      {patterns.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز الگوی شیفتی ساخته نشده است.</p>
          <p className="muted">از فرم پایین اولین شیفت را بسازید.</p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>نام</th>
                  <th>شروع</th>
                  <th>پایان</th>
                  <th>طول شیفت</th>
                  <th>استراحت</th>
                  <th>نوع</th>
                  <th>رنگ</th>
                  <th>استفاده در هفته‌ها</th>
                  {canManage && <th />}
                </tr>
              </thead>
              <tbody>
                {patterns.map((pattern) => (
                  <tr key={pattern.id}>
                    <td>
                      <span className="badge shift-badge" style={shiftCellStyle(pattern.color)}>
                        {pattern.name}
                      </span>
                    </td>
                    <td dir="ltr">{formatTimeDisplay(pattern.startTime)}</td>
                    <td dir="ltr">{formatTimeDisplay(pattern.endTime)}</td>
                    <td>{formatMinutes(pattern.lengthMinutes)}</td>
                    <td>{formatMinutes(pattern.breakMinutes)}</td>
                    <td>
                      {pattern.isNight ? (
                        <span className="badge badge-blue">شبانه (گذر از نیمه‌شب)</span>
                      ) : (
                        <span className="badge badge-gray">روزانه</span>
                      )}
                    </td>
                    <td>
                      <span
                        className="color-dot"
                        style={{ backgroundColor: pattern.color }}
                        aria-label={pattern.color}
                      />
                      <span className="muted small" dir="ltr">
                        {pattern.color}
                      </span>
                    </td>
                    <td>{toPersianDigits(pattern.usageCount)}</td>
                    {canManage && (
                      <td>
                        <Link className="link" href={`/shifts/patterns/${pattern.id}/edit`}>
                          ویرایش
                        </Link>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {canManage && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">الگوی شیفت جدید</h2>
          </div>
          <ShiftPatternForm
            mode="create"
            initial={{ name: "", startTime: "08:00", endTime: "16:00", breakMinutes: "0", color: "#3b82f6" }}
          />
        </section>
      )}
    </div>
  );
}
