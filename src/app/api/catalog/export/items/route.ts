import { getDb } from "@/db/client";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import { exportItemsCsv } from "@/modules/catalog/service";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("برای گرفتن خروجی باید وارد شوید.", { status: 401 });
  }
  if (!hasPermission(user.permissions, "catalog.view")) {
    return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
  }

  const db = await getDb();
  const csv = await exportItemsCsv(db);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="catalog-items.csv"',
      "Cache-Control": "no-store",
    },
  });
}
