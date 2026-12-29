"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { actorFor, actorForAny } from "../auth/actor";
import { AppError } from "../auth/errors";
import * as service from "./service";
import { jobStatusLabel, orderStatusLabel } from "./status";
import * as tracking from "./tracking";
import { parseConvertJobsJson, parseOrderJobsJson } from "./validation";

export type ActionState = { error?: string; success?: string; warning?: string };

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

function revalidateOrders(): void {
  revalidatePath("/orders");
  revalidatePath("/orders/[id]", "page");
  revalidatePath("/jobs");
  revalidatePath("/");
}

function revalidateQuotes(): void {
  revalidatePath("/quotes");
  revalidatePath("/quotes/[id]", "page");
}

// ---------- orders ----------

export async function createOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("orders.manage");
  if ("error" in actor) return actor;

  let id: string;
  try {
    const db = await getDb();
    const created = await service.createManualOrder(db, actor.user, {
      customerId: text(formData, "customerId"),
      orderDate: text(formData, "orderDate"),
      deliveryDate: text(formData, "deliveryDate"),
      notes: text(formData, "notes"),
      jobs: parseOrderJobsJson(text(formData, "jobs")),
    });
    id = created.id;
  } catch (error) {
    return fail(error);
  }

  revalidateOrders();
  redirect(`/orders/${id}?created=1`);
}

export async function convertQuoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("orders.manage");
  if ("error" in actor) return actor;

  let id: string;
  try {
    const db = await getDb();
    const created = await service.convertQuoteToOrder(db, actor.user, text(formData, "quoteId"), {
      deliveryDate: text(formData, "deliveryDate"),
      notes: text(formData, "notes"),
      jobs: parseConvertJobsJson(text(formData, "jobs")),
    });
    id = created.id;
  } catch (error) {
    return fail(error);
  }

  revalidateOrders();
  revalidateQuotes();
  redirect(`/orders/${id}?converted=1`);
}

export async function changeJobStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorForAny(["orders.manage", "jobs.update_status"]);
  if ("error" in actor) return actor;

  const status = text(formData, "status");
  try {
    const db = await getDb();
    const result = await service.changeJobStatus(db, actor.user, text(formData, "jobId"), {
      status,
      note: text(formData, "note"),
    });
    revalidateOrders();
    return {
      success: result.orderChanged
        ? `وضعیت کار به «${jobStatusLabel(result.jobStatus)}» تغییر کرد. وضعیت سفارش: «${orderStatusLabel(result.orderStatus)}».`
        : `وضعیت کار به «${jobStatusLabel(result.jobStatus)}» تغییر کرد.`,
      warning: result.warning ?? undefined,
    };
  } catch (error) {
    return fail(error);
  }
}

// ---------- public tracking link ----------

export async function createTrackingLinkAction(formData: FormData): Promise<void> {
  const actor = await actorFor("orders.manage");
  if ("error" in actor) throw new AppError(actor.error ?? "شما به این کار دسترسی ندارید.");
  const orderId = text(formData, "orderId");
  const db = await getDb();
  await tracking.createOrderTrackingLink(db, actor.user, orderId);
  revalidatePath(`/orders/${orderId}`);
}

export async function revokeTrackingLinkAction(formData: FormData): Promise<void> {
  const actor = await actorFor("orders.manage");
  if ("error" in actor) throw new AppError(actor.error ?? "شما به این کار دسترسی ندارید.");
  const orderId = text(formData, "orderId");
  const db = await getDb();
  await tracking.revokeOrderTrackingLink(db, actor.user, orderId);
  revalidatePath(`/orders/${orderId}`);
}

export async function cancelOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("orders.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.cancelOrder(db, actor.user, text(formData, "orderId"));
    revalidateOrders();
    revalidateQuotes();
    return { success: "سفارش لغو شد." };
  } catch (error) {
    return fail(error);
  }
}
