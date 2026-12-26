import { getDb } from "@/db/client";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import { exportTransactionsCsv } from "@/modules/inventory/service";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("برای گرفتن خروجی باید وارد شوید.", { status: 401 });
  }
  if (!hasPermission(user.permissions, "inventory.view")) {
    return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const db = await getDb();
  const csv = await exportTransactionsCsv(db, {
    warehouseId: params.get("warehouse") || undefined,
    type: params.get("type") || undefined,
  });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="inventory-transactions.csv"',
      "Cache-Control": "no-store",
    },
  });
}
