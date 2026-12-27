import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { getCurrentUser } from "@/modules/auth/session";
import * as employeeSvc from "@/modules/employees/service";

/** Shows the employee photo. Needs a session with employees.view. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const { id } = await context.params;
  try {
    const db = await getDb();
    const photo = await employeeSvc.getEmployeePhoto(db, user, id);
    if (!photo) {
      return new Response("عکسی برای این کارمند ثبت نشده است.", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const body = new Uint8Array(photo.data);
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": photo.mime,
        "Content-Length": String(body.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.message, {
        status: 403,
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
