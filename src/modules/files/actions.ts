"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { actorFor } from "../auth/actor";
import { AppError } from "../auth/errors";
import * as service from "./service";

export type ActionState = { error?: string; success?: string };

const GENERIC_ERROR = "خطای غیرمنتظره رخ داد. دوباره تلاش کنید.";

function fail(error: unknown): ActionState {
  if (error instanceof AppError) return { error: error.message };
  console.error(error);
  return { error: GENERIC_ERROR };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateFiles(): void {
  revalidatePath("/files/pending");
  revalidatePath("/jobs/[id]/files", "page");
  revalidatePath("/orders/[id]", "page");
  revalidatePath("/orders");
  revalidatePath("/jobs");
  revalidatePath("/");
}

/** Marks one file version as the approved version of its file. */
export async function approveVersionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("prepress.approve");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.approveFileVersion(db, actor.user, text(formData, "versionId"));
    revalidateFiles();
    return { success: "این نسخه به‌عنوان نسخه‌ی تأییدشده علامت خورد." };
  } catch (error) {
    return fail(error);
  }
}

/** Sends the sample to the customer. */
export async function sendProofAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("prepress.approve");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.sendProof(db, actor.user, text(formData, "jobId"), text(formData, "note"));
    revalidateFiles();
    return { success: "نمونه برای مشتری فرستاده شد." };
  } catch (error) {
    return fail(error);
  }
}

/** Marks the sample as approved by the customer. */
export async function approveProofAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("prepress.approve");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.approveProof(db, actor.user, text(formData, "jobId"), text(formData, "note"));
    revalidateFiles();
    return { success: "نمونه تأیید شد." };
  } catch (error) {
    return fail(error);
  }
}

/** Rejects the sample with a required note; the job goes back to «در انتظار». */
export async function rejectProofAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("prepress.approve");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const result = await service.rejectProof(
      db,
      actor.user,
      text(formData, "jobId"),
      text(formData, "note"),
    );
    revalidateFiles();
    return {
      success: result.resetJobStatus
        ? "نمونه رد شد و کار به «در انتظار» برگشت."
        : "نمونه رد شد و کار در انتظار نسخه‌ی جدید است.",
    };
  } catch (error) {
    return fail(error);
  }
}
