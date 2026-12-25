import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import { exportPricesCsv } from "@/modules/catalog/service";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("برای گرفتن خروجی باید وارد شوید.", { status: 401 });
  }
  if (!hasPermission(user.permissions, "catalog.view")) {
    return new Response("شما به این بخش دسترسی ندارید.", { status: 403 });
  }

  const listId = request.nextUrl.searchParams.get("list")?.trim() || undefined;
  const db = await getDb();

  let csv: string;
  try {
    csv = await exportPricesCsv(db, listId);
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.message, { status: 404 });
    }
    throw error;
  }

  const filename = listId ? `price-list-${listId}.csv` : "price-list-default.csv";
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
