"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { actorFor, actorForAny } from "../auth/actor";
import { AppError } from "../auth/errors";
import * as service from "./service";
import { parseInvoiceLinesJson, type InvoiceFormRaw } from "./validation";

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

function revalidateInvoicing(invoiceId?: string, customerId?: string, orderId?: string): void {
  revalidatePath("/invoicing");
  revalidatePath("/invoicing/new");
  revalidatePath("/invoicing/reports");
  revalidatePath("/payments");
  revalidatePath("/");
  if (invoiceId) revalidatePath(`/invoicing/${invoiceId}`);
  if (customerId) revalidatePath(`/customers/${customerId}/account`);
  if (orderId) revalidatePath(`/orders/${orderId}`);
}

function invoiceRaw(formData: FormData): InvoiceFormRaw {
  return {
    customerId: text(formData, "customerId"),
    issueDate: text(formData, "issueDate"),
    dueDate: text(formData, "dueDate"),
    orderId: text(formData, "orderId"),
    jobId: text(formData, "jobId"),
    notes: text(formData, "notes"),
    discountAmount: text(formData, "discountAmount"),
    taxRate: text(formData, "taxRate"),
    lines: parseInvoiceLinesJson(text(formData, "lines")),
  };
}

// ---------- invoices ----------

export async function createInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("invoicing.manage");
  if ("error" in actor) return actor;

  let invoiceId: string;
  try {
    const db = await getDb();
    const created = await service.createInvoice(db, actor.user, invoiceRaw(formData));
    invoiceId = created.id;
    revalidateInvoicing(invoiceId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/invoicing/${invoiceId}?created=1`);
}

export async function updateInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("invoicing.manage");
  if ("error" in actor) return actor;

  const invoiceId = text(formData, "invoiceId");
  try {
    const db = await getDb();
    await service.updateInvoice(db, actor.user, invoiceId, invoiceRaw(formData));
    revalidateInvoicing(invoiceId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/invoicing/${invoiceId}?updated=1`);
}

export async function createInvoiceFromOrderAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("invoicing.manage");
  if ("error" in actor) return actor;

  const orderId = text(formData, "orderId");
  const raw = invoiceRaw(formData);
  let invoiceId: string;
  try {
    const db = await getDb();
    const created = await service.createInvoiceFromOrder(db, actor.user, orderId, {
      issueDate: raw.issueDate,
      dueDate: raw.dueDate,
      notes: raw.notes,
      discountAmount: raw.discountAmount,
      taxRate: raw.taxRate,
      lines: raw.lines,
    });
    invoiceId = created.id;
    revalidateInvoicing(invoiceId, undefined, orderId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/invoicing/${invoiceId}?created=1&fromOrder=1`);
}

export async function changeInvoiceStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("invoicing.manage");
  if ("error" in actor) return actor;

  const invoiceId = text(formData, "invoiceId");
  try {
    const db = await getDb();
    const status = await service.changeInvoiceStatus(db, actor.user, invoiceId, text(formData, "status"), {
      note: text(formData, "note"),
    });
    revalidateInvoicing(invoiceId);
    return { success: status === "issued" ? "صورت‌حساب صادر شد." : "صورت‌حساب لغو شد." };
  } catch (error) {
    return fail(error);
  }
}

// ---------- payments ----------

export async function recordPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("payments.receive");
  if ("error" in actor) return actor;

  const invoiceId = text(formData, "invoiceId");
  try {
    const db = await getDb();
    const result = await service.recordPayment(db, actor.user, invoiceId, {
      amount: text(formData, "amount"),
      paidOn: text(formData, "paidOn"),
      method: text(formData, "method"),
      reference: text(formData, "reference"),
      chequeDueDate: text(formData, "chequeDueDate"),
      notes: text(formData, "notes"),
    });
    revalidateInvoicing(invoiceId);
    return {
      success:
        result.remaining > 0
          ? `پرداخت ثبت شد. مانده صورت‌حساب: ${result.remaining}`
          : "پرداخت ثبت شد و صورت‌حساب کامل پرداخت شد.",
    };
  } catch (error) {
    return fail(error);
  }
}

export async function returnPaymentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorForAny(["payments.receive", "invoicing.manage"]);
  if ("error" in actor) return actor;

  const paymentId = text(formData, "paymentId");
  try {
    const db = await getDb();
    await service.returnPayment(db, actor.user, paymentId, {
      returnedOn: text(formData, "returnedOn"),
      note: text(formData, "note"),
    });
    revalidateInvoicing();
    return { success: "پرداخت برگشت خورد و مانده دوباره حساب شد." };
  } catch (error) {
    return fail(error);
  }
}
