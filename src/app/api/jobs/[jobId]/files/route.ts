import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { hasPermission } from "@/modules/auth/permissions";
import { getCurrentUser } from "@/modules/auth/session";
import * as files from "@/modules/files/service";
import { MAX_FILE_BYTES, formatFileSize, maxFileSizeLabel } from "@/modules/files/validation";

/**
 * Uploads a new version of a job file. Uses XMLHttpRequest from the page so
 * the browser can show upload progress. All checks happen again here.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  if (!hasPermission(user.permissions, "files.manage")) {
    return NextResponse.json({ error: "شما به این کار دسترسی ندارید." }, { status: 403 });
  }

  const { jobId } = await context.params;

  // Reject clearly oversized requests before reading the whole body.
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FILE_BYTES + 512 * 1024) {
    return NextResponse.json(
      { error: `حجم فایل بیشتر از سقف ${maxFileSizeLabel()} است.` },
      { status: 413 },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "فایل ارسال نشده است." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "اول یک فایل انتخاب کنید." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "فایل خالی است." }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      { error: `حجم فایل (${formatFileSize(file.size)}) بیشتر از سقف ${maxFileSizeLabel()} است.` },
      { status: 413 },
    );
  }

  try {
    const buffer = new Uint8Array(await file.arrayBuffer());
    const db = await getDb();
    const result = await files.addFileVersion(db, user, jobId, {
      fileName: file.name,
      size: file.size,
      buffer,
      kind: typeof form.get("kind") === "string" ? String(form.get("kind")) : "",
      description:
        typeof form.get("description") === "string" ? String(form.get("description")) : "",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error(error);
    return NextResponse.json(
      { error: "بارگذاری فایل انجام نشد. دوباره تلاش کنید." },
      { status: 500 },
    );
  }
}
