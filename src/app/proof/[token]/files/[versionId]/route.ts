import { getDb } from "@/db/client";
import { AppError } from "@/modules/auth/errors";
import { getPublicProofFile } from "@/modules/files/service";

/** Serves one proof file of the job behind a valid public review link. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string; versionId: string }> },
): Promise<Response> {
  const { token, versionId } = await context.params;
  try {
    const db = await getDb();
    const file = await getPublicProofFile(db, token, versionId);
    const data = new Uint8Array(file.data);
    return new Response(data, {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(file.sizeBytes),
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return new Response(error.message, { status: 404 });
    }
    throw error;
  }
}
