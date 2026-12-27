import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, formatJalaliDate, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { weekStartOf } from "@/modules/employees/attendance";
import { EmployeesNav } from "@/modules/employees/components/employees-nav";
import { WeekShiftsGrid } from "@/modules/employees/components/week-shifts-grid";
import { toFa } from "@/modules/employees/format";
import { getWeekShifts } from "@/modules/employees/service";
import { normalizeWeekStart } from "@/modules/employees/validation";

export const metadata: Metadata = { title: "شیفت‌های هفته" };

export default async function ShiftsPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const params = await searchParams;
  const actor = await requirePermission("employees.view");
  const canManage = hasPermission(actor.permissions, "employees.manage");

  const db = await getDb();
  const currentWeek = weekStartOf(todayIsoDate());
  const weekStart = normalizeWeekStart(params.week) || currentWeek;
  const view = await getWeekShifts(db, { weekStart });

  const previous = addDaysIso(view.weekStart, -7);
  const next = addDaysIso(view.weekStart, 7);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">شیفت‌های هفته</h1>
          <p className="muted">
            برنامه هفته {formatJalaliDate(view.weekStart)} تا {formatJalaliDate(view.weekEnd)} — برای هر
            کارمند در هر روز یک شیفت یا «تعطیل».
          </p>
        </div>
        {canManage && (
          <Link className="btn btn-secondary" href="/shifts/patterns">
            الگوهای شیفت
          </Link>
        )}
      </header>

      <EmployeesNav active="week" canViewEmployees />

      <div className="quick-links">
        <Link className="btn btn-secondary btn-small" href={`/shifts?week=${previous}`}>
          هفته قبل
        </Link>
        <Link className="btn btn-secondary btn-small" href={`/shifts?week=${currentWeek}`}>
          هفته جاری
        </Link>
        <Link className="btn btn-secondary btn-small" href={`/shifts?week=${next}`}>
          هفته بعد
        </Link>
        <span className="muted small">
          هفته از شنبه شروع می‌شود ({toFa(view.weekStart)}).
        </span>
      </div>

      <WeekShiftsGrid
        weekStart={view.weekStart}
        weekEnd={view.weekEnd}
        days={view.days}
        shifts={view.shifts}
        rows={view.rows}
        previousWeekCount={view.previousWeekCount}
        canManage={canManage}
      />
    </div>
  );
}
