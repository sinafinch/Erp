"use server";

import { getDb } from "@/db/client";
import { AppError } from "../auth/errors";
import * as service from "./service";

export type PublicActionState = { error?: string; success?: string };

const GENERIC_ERROR = "خطای غیرمنتظره رخ داد. دوباره تلاش کنید.";

function fail(error: unknown): PublicActionState {
  if (error instanceof AppError) return { error: error.message };
  console.error(error);
  return { error: GENERIC_ERROR };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Customer approves the sample through the public link (no sign-in). */
export async function publicApproveProofAction(
  _prev: PublicActionState,
  formData: FormData,
): Promise<PublicActionState> {
  try {
    const db = await getDb();
    await service.publicApproveProof(
      db,
      text(formData, "token"),
      text(formData, "note"),
    );
    return { success: "نمونه تأیید شد. چاپخانه از تأیید شما باخبر شد." };
  } catch (error) {
    return fail(error);
  }
}

/** Customer rejects the sample through the public link with a required note. */
export async function publicRejectProofAction(
  _prev: PublicActionState,
  formData: FormData,
): Promise<PublicActionState> {
  try {
    const db = await getDb();
    const result = await service.publicRejectProof(
      db,
      text(formData, "token"),
      text(formData, "note"),
    );
    return {
      success: result.resetJobStatus
        ? "رد نمونه ثبت شد. چاپخانه نسخه‌ی جدید را آماده می‌کند."
        : "رد نمونه ثبت شد. چاپخانه نسخه‌ی جدید را آماده می‌کند.",
    };
  } catch (error) {
    return fail(error);
  }
}
