import { getDb } from "@/db/client";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import { exportStockCsv } from "@/modules/inventory/service";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("برای گرفتن خروجی باید وارد شوید.", { status: 401 });
  }
  if (!hasPermission(user.permissions, "inventory.view")) {
    return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
  }

  const warehouseId = new URL(request.url).searchParams.get("warehouse") ?? "";
  const db = await getDb();
  const csv = await exportStockCsv(db, { warehouseId: warehouseId || undefined });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="inventory-stock.csv"',
      "Cache-Control": "no-store",
    },
  });
}
