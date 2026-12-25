import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { getCurrentUser } from "@/modules/auth/session";
import * as files from "@/modules/files/service";

/**
 * Downloads one file version. There is no public link: the session and the
 * files.view permission are checked on every request.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ versionId: string }> },
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const { versionId } = await context.params;

  try {
    const db = await getDb();
    const payload = await files.getFileForDownload(db, user, versionId);

    const dot = payload.fileName.lastIndexOf(".");
    const ext = dot > 0 ? payload.fileName.slice(dot).replace(/[^A-Za-z0-9.]/g, "") : "";
    const asciiName = `file-v${payload.version}${ext}`;
    const body = new Uint8Array(payload.data);

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": payload.mimeType,
        "Content-Length": String(body.byteLength),
        "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(payload.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      const forbidden = error.message.includes("دسترسی");
      return new Response(error.message, {
        status: forbidden ? 403 : 404,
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
