"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { actorFor, actorForAny } from "../auth/actor";
import { AppError } from "../auth/errors";
import * as service from "./service";
import { parseInvoiceLinesJson } from "./validation";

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

function revalidatePurchasing(invoiceId?: string, itemIds: string[] = []): void {
  revalidatePath("/purchasing");
  revalidatePath("/purchasing/new");
  revalidatePath("/purchasing/reports");
  revalidatePath("/purchasing/suggestions");
  revalidatePath("/purchasing/suppliers");
  revalidatePath("/purchasing/suppliers/[id]", "page");
  revalidatePath("/purchasing/[id]", "page");
  revalidatePath("/inventory");
  revalidatePath("/inventory/transactions");
  revalidatePath("/inventory/items/[id]", "page");
  revalidatePath("/catalog");
  revalidatePath("/");
  if (invoiceId) revalidatePath(`/purchasing/${invoiceId}`);
  for (const itemId of itemIds) revalidatePath(`/inventory/items/${itemId}`);
}

// ---------- suppliers ----------

function supplierRaw(formData: FormData) {
  return {
    type: text(formData, "type"),
    name: text(formData, "name"),
    economicCode: text(formData, "economicCode"),
    contactPerson: text(formData, "contactPerson"),
    phone: text(formData, "phone"),
    mobile: text(formData, "mobile"),
    email: text(formData, "email"),
    city: text(formData, "city"),
    address: text(formData, "address"),
    paymentTerms: text(formData, "paymentTerms"),
    notes: text(formData, "notes"),
    isActive: formData.getAll("isActive").includes("1"),
    itemIds: formData
      .getAll("itemIds")
      .filter((value): value is string => typeof value === "string" && value !== ""),
  };
}

export async function createSupplierAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("purchasing.manage");
  if ("error" in actor) return actor;

  let supplierId: string;
  try {
    const db = await getDb();
    const created = await service.createSupplier(db, actor.user, supplierRaw(formData));
    supplierId = created.id;
    revalidatePurchasing();
  } catch (error) {
    return fail(error);
  }
  redirect(`/purchasing/suppliers/${supplierId}?created=1`);
}

export async function updateSupplierAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("purchasing.manage");
  if ("error" in actor) return actor;

  const supplierId = text(formData, "supplierId");
  try {
    const db = await getDb();
    await service.updateSupplier(db, actor.user, supplierId, supplierRaw(formData));
    revalidatePurchasing();
  } catch (error) {
    return fail(error);
  }
  redirect(`/purchasing/suppliers/${supplierId}?updated=1`);
}

// ---------- purchase invoices ----------

function invoiceRaw(formData: FormData) {
  return {
    supplierId: text(formData, "supplierId"),
    supplierInvoiceNumber: text(formData, "supplierInvoiceNumber"),
    invoiceDate: text(formData, "invoiceDate"),
    warehouseId: text(formData, "warehouseId"),
    notes: text(formData, "notes"),
    discountAmount: text(formData, "discountAmount"),
    taxRate: text(formData, "taxRate"),
    lines: parseInvoiceLinesJson(text(formData, "lines")),
  };
}

export async function createInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("purchasing.manage");
  if ("error" in actor) return actor;

  let invoiceId: string;
  try {
    const db = await getDb();
    const created = await service.createPurchaseInvoice(db, actor.user, invoiceRaw(formData));
    invoiceId = created.id;
    revalidatePurchasing();
  } catch (error) {
    return fail(error);
  }
  redirect(`/purchasing/${invoiceId}?created=1`);
}

export async function updateInvoiceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("purchasing.manage");
  if ("error" in actor) return actor;

  const invoiceId = text(formData, "invoiceId");
  try {
    const db = await getDb();
    await service.updatePurchaseInvoice(db, actor.user, invoiceId, invoiceRaw(formData));
    revalidatePurchasing(invoiceId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/purchasing/${invoiceId}?updated=1`);
}

export async function changePurchaseStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorForAny(["purchasing.manage", "purchasing.receive"]);
  if ("error" in actor) return actor;

  const invoiceId = text(formData, "invoiceId");
  try {
    const db = await getDb();
    const status = await service.changePurchaseStatus(db, actor.user, invoiceId, text(formData, "status"), {
      note: text(formData, "note"),
      receivedDate: text(formData, "receivedDate"),
    });
    revalidatePurchasing(invoiceId);
    return { success: `وضعیت فاکتور ثبت شد.` };
  } catch (error) {
    return fail(error);
  }
}


/** Creates a draft purchase invoice from one row of the purchase suggestions page. */
export async function createSuggestedPurchaseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("purchasing.manage");
  if ("error" in actor) return actor;

  let invoiceId: string;
  try {
    const db = await getDb();
    const created = await service.createPurchaseFromSuggestion(db, actor.user, {
      itemId: text(formData, "itemId"),
      supplierId: text(formData, "supplierId"),
      quantity: text(formData, "quantity"),
      unitPrice: text(formData, "unitPrice"),
    });
    invoiceId = created.id;
    revalidatePurchasing(invoiceId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/purchasing/${invoiceId}`);
}
