import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { deleteShiftPatternAction } from "@/modules/employees/actions";
import { ShiftPatternForm } from "@/modules/employees/components/shift-pattern-form";
import { getShiftPattern } from "@/modules/employees/service";

export const metadata: Metadata = { title: "ویرایش الگوی شیفت" };

export default async function EditShiftPatternPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("employees.manage");
  const { id } = await params;
  const db = await getDb();
  const pattern = await getShiftPattern(db, id);
  if (!pattern) notFound();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش الگوی شیفت «{pattern.name}»</h1>
          <p className="muted">تغییر ساعت‌ها روی شیفت‌های آینده اثر دارد؛ حضورهای ثبت‌شده قبلی عوض نمی‌شوند.</p>
        </div>
        <Link className="btn btn-secondary" href="/shifts/patterns">
          بازگشت
        </Link>
      </header>

      <section className="card">
        <ShiftPatternForm
          mode="edit"
          shiftId={pattern.id}
          initial={{
            name: pattern.name,
            startTime: pattern.startTime,
            endTime: pattern.endTime,
            breakMinutes: String(pattern.breakMinutes),
            color: pattern.color,
          }}
        />
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">حذف الگوی شیفت</h2>
          <span className="muted small">
            فقط وقتی حذف می‌شود که در هیچ هفته‌ای استفاده نشده باشد (استفاده فعلی: {pattern.usageCount}).
          </span>
        </div>
        <form action={deleteShiftPatternAction}>
          <input type="hidden" name="shiftId" value={pattern.id} />
          <button
            type="submit"
            className="btn btn-danger"
            disabled={pattern.usageCount > 0}
            title={pattern.usageCount > 0 ? "این شیفت در تخصیص هفته‌ها استفاده شده است" : undefined}
          >
            حذف الگوی شیفت
          </button>
        </form>
      </section>
    </div>
  );
}
