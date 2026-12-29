"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { actorFor, actorForAny } from "../auth/actor";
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

function revalidateInventory(itemId?: string): void {
  revalidatePath("/inventory");
  revalidatePath("/inventory/transactions");
  revalidatePath("/inventory/items/[id]", "page");
  revalidatePath("/inventory/warehouses");
  revalidatePath("/inventory/new");
  revalidatePath("/inventory/new/batch");
  revalidatePath("/catalog");
  revalidatePath("/catalog/[id]", "page");
  revalidatePath("/");
  if (itemId) revalidatePath(`/inventory/items/${itemId}`);
}

// ---------- warehouses ----------

export async function createWarehouseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.createWarehouse(db, actor.user, {
      name: text(formData, "name"),
      description: text(formData, "description"),
    });
    revalidateInventory();
  } catch (error) {
    return fail(error);
  }
  redirect("/inventory/warehouses?created=1");
}

export async function updateWarehouseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.updateWarehouse(db, actor.user, text(formData, "warehouseId"), {
      name: text(formData, "name"),
      description: text(formData, "description"),
    });
    revalidateInventory();
  } catch (error) {
    return fail(error);
  }
  redirect("/inventory/warehouses?updated=1");
}

export async function toggleWarehouseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  const active = text(formData, "active") === "1";
  try {
    const db = await getDb();
    await service.setWarehouseActive(db, actor.user, text(formData, "warehouseId"), active);
    revalidateInventory();
    return { success: active ? "انبار فعال شد." : "انبار غیرفعال شد." };
  } catch (error) {
    return fail(error);
  }
}

// ---------- transactions ----------

/** Records one transaction (in, out, return or adjust). The user needs inventory.manage, or inventory.issue for «out». */
export async function createTransactionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorForAny(["inventory.manage", "inventory.issue"]);
  if ("error" in actor) return actor;

  let itemId: string;
  try {
    const db = await getDb();
    const created = await service.createTransaction(db, actor.user, {
      itemId: text(formData, "itemId"),
      warehouseId: text(formData, "warehouseId"),
      type: text(formData, "type"),
      quantity: text(formData, "quantity"),
      countedQuantity: text(formData, "countedQuantity"),
      occurredOn: text(formData, "occurredOn"),
      note: text(formData, "note"),
      orderId: text(formData, "orderId"),
      jobId: text(formData, "jobId"),
    });
    itemId = created.itemId;
    revalidateInventory(itemId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/inventory/items/${itemId}?created=1`);
}

export async function reverseTransactionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const reversed = await service.reverseTransaction(
      db,
      actor.user,
      text(formData, "transactionId"),
      text(formData, "note"),
    );
    revalidateInventory(reversed.itemId);
    return { success: "گردش معکوس ثبت شد و موجودی برگشت." };
  } catch (error) {
    return fail(error);
  }
}


/** Records several rows of the batch page in one transaction. All rows are saved or none. */
export async function createTransactionsBatchAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorForAny(["inventory.manage", "inventory.issue"]);
  if ("error" in actor) return actor;

  const items = formData.getAll("itemId").map((value) => String(value ?? ""));
  const warehouses = formData.getAll("warehouseId").map((value) => String(value ?? ""));
  const types = formData.getAll("type").map((value) => String(value ?? ""));
  const quantities = formData.getAll("quantity").map((value) => String(value ?? ""));
  const counted = formData.getAll("countedQuantity").map((value) => String(value ?? ""));
  const notes = formData.getAll("note").map((value) => String(value ?? ""));
  const occurredOn = text(formData, "occurredOn");

  let count: number;
  try {
    const db = await getDb();
    const rows = items.map((itemId, index) => ({
      itemId,
      warehouseId: warehouses[index] ?? "",
      type: types[index] ?? "",
      quantity: types[index] === "adjust" ? "" : (quantities[index] ?? ""),
      countedQuantity: types[index] === "adjust" ? (counted[index] ?? "") : "",
      occurredOn,
      note: notes[index] ?? "",
    }));
    const result = await service.createTransactionsBatch(db, actor.user, rows);
    count = result.count;
    revalidateInventory();
    for (const itemId of result.itemIds) revalidatePath(`/inventory/items/${itemId}`);
  } catch (error) {
    return fail(error);
  }
  redirect(`/inventory/new/batch?done=${count}`);
}

// ---------- stock counts (انبارگردانی) ----------

export async function createStockCountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  let id = "";
  try {
    const db = await getDb();
    const created = await service.createStockCount(db, actor.user, {
      warehouseId: text(formData, "warehouseId"),
      countedOn: text(formData, "countedOn"),
      note: text(formData, "note"),
    });
    id = created.id;
    revalidatePath("/inventory/counts");
    revalidateInventory();
  } catch (error) {
    return fail(error);
  }
  redirect(`/inventory/counts/${id}`);
}

export async function saveStockCountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  const countId = text(formData, "countId");
  const entries: Array<{ itemId: string; counted: string }> = [];
  for (const key of formData.keys()) {
    if (key.startsWith("item_")) {
      entries.push({ itemId: key.slice(5), counted: text(formData, key) });
    }
  }
  if (entries.length === 0) return { error: "کالایی برای ذخیره پیدا نشد." };

  try {
    const db = await getDb();
    await service.saveStockCount(db, actor.user, countId, entries);
    revalidatePath(`/inventory/counts/${countId}`);
    revalidatePath("/inventory/counts");
  } catch (error) {
    return fail(error);
  }
  return { success: "مقادیر شمارش ذخیره شد." };
}

export async function applyStockCountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("inventory.manage");
  if ("error" in actor) return actor;

  const countId = text(formData, "countId");
  try {
    const db = await getDb();
    const result = await service.applyStockCount(db, actor.user, countId);
    revalidatePath(`/inventory/counts/${countId}`);
    revalidatePath("/inventory/counts");
    revalidateInventory();
    return {
      success:
        result.adjusted > 0
          ? `انبارگردانی اعمال شد؛ ${toPersianDigits(result.adjusted)} کالا اصلاح شد${
              result.unchanged > 0 ? ` و ${toPersianDigits(result.unchanged)} کالا تغییری نداشت` : ""
            }.`
          : "انبارگردانی اعمال شد؛ موجودی هیچ کالایی با شمارش فرق نداشت.",
    };
  } catch (error) {
    return fail(error);
  }
}
