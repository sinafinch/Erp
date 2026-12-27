import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import { exportAttendanceCsv } from "@/modules/employees/service";

/** CSV of the attendance summary in a date range (from, to, employeeId, department). */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("برای گرفتن خروجی باید وارد شوید.", { status: 401 });
  }
  if (!hasPermission(user.permissions, "employees.view")) {
    return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const db = await getDb();
  try {
    const csv = await exportAttendanceCsv(db, {
      from: params.get("from") ?? "",
      to: params.get("to") ?? "",
      employeeId: params.get("employeeId") || undefined,
      department: params.get("department") || undefined,
    });
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="attendance.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.message, {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    console.error(error);
    return new Response("خطای غیرمنتظره رخ داد.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
