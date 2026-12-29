"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { actorFor } from "../auth/actor";
import { AppError } from "../auth/errors";
import type { ImportSummary, ItemImportPreview, PriceImportPreview } from "./import";
import * as importService from "./import";
import * as service from "./service";

export type ActionState = {
  error?: string;
  success?: string;
  itemPreview?: ItemImportPreview;
  pricePreview?: PriceImportPreview;
  summary?: ImportSummary;
};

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

function readItemInput(formData: FormData) {
  return {
    code: text(formData, "code"),
    name: text(formData, "name"),
    categoryId: text(formData, "categoryId"),
    unit: text(formData, "unit"),
    basePrice: text(formData, "basePrice"),
    description: text(formData, "description"),
    paperType: text(formData, "paperType"),
    grammage: text(formData, "grammage"),
    paperSize: text(formData, "paperSize"),
    workType: text(formData, "workType"),
    trackInventory: formData.get("trackInventory") === "on",
    minStock: text(formData, "minStock"),
    isActive: formData.get("isActive") === "on",
  };
}

function revalidateCatalog(): void {
  revalidatePath("/catalog");
  revalidatePath("/catalog/categories");
  revalidatePath("/catalog/prices");
  revalidatePath("/catalog/settings");
  revalidatePath("/catalog/[id]", "page");
  revalidatePath("/catalog/prices/[id]", "page");
  revalidatePath("/");
}

// ---------- items ----------

export async function createItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  let itemId: string;
  try {
    const db = await getDb();
    const created = await service.createItem(db, actor.user, readItemInput(formData));
    itemId = created.id;
  } catch (error) {
    return fail(error);
  }

  revalidateCatalog();
  redirect(`/catalog/${itemId}?created=1`);
}

export async function updateItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  const id = text(formData, "id");
  try {
    const db = await getDb();
    const result = await service.updateItem(db, actor.user, id, readItemInput(formData));
    revalidateCatalog();
    if (result.changes.length === 0) return { success: "تغییری برای ذخیره نبود." };
    return {
      success: result.priceChanged
        ? "تغییرات و قیمت جدید ذخیره شد و در تاریخچه ثبت شد."
        : "تغییرات ذخیره شد.",
    };
  } catch (error) {
    return fail(error);
  }
}

// ---------- categories ----------

export async function createCategoryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const category = await service.createCategory(db, {
      name: text(formData, "name"),
      kind: text(formData, "kind"),
      description: text(formData, "description"),
    });
    revalidateCatalog();
    return { success: `دسته «${category.name}» ساخته شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function updateCategoryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const category = await service.updateCategory(db, text(formData, "id"), {
      name: text(formData, "name"),
      kind: text(formData, "kind"),
      description: text(formData, "description"),
    });
    revalidateCatalog();
    return { success: `دسته «${category.name}» ذخیره شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteCategoryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.deleteCategory(db, text(formData, "id"));
    revalidateCatalog();
    return { success: "دسته حذف شد." };
  } catch (error) {
    return fail(error);
  }
}

// ---------- price lists ----------

export async function createPriceListAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const list = await service.createPriceList(db, {
      name: text(formData, "name"),
      description: text(formData, "description"),
    });
    revalidateCatalog();
    return { success: `لیست «${list.name}» ساخته شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function updatePriceListAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const list = await service.updatePriceList(db, text(formData, "id"), {
      name: text(formData, "name"),
      description: text(formData, "description"),
    });
    revalidateCatalog();
    return { success: `لیست «${list.name}» ذخیره شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function deletePriceListAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.deletePriceList(db, text(formData, "id"));
  } catch (error) {
    return fail(error);
  }
  revalidateCatalog();
  redirect("/catalog/prices");
}

// ---------- prices ----------

export async function setPriceItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const result = await service.setPriceListItem(
      db,
      actor.user,
      text(formData, "priceListId"),
      text(formData, "itemId"),
      text(formData, "price"),
    );
    revalidateCatalog();
    return { success: result.changed ? "قیمت ذخیره شد." : "قیمت عوض نشد." };
  } catch (error) {
    return fail(error);
  }
}

export async function removePriceItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.removePriceListItem(
      db,
      actor.user,
      text(formData, "priceListId"),
      text(formData, "itemId"),
    );
    revalidateCatalog();
    return { success: "قیمت این لیست حذف شد. قیمت پایه اعمال می‌شود." };
  } catch (error) {
    return fail(error);
  }
}

// ---------- settings ----------

export async function setCurrencyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.setCurrency(db, actor.user, text(formData, "currency"));
    revalidateCatalog();
    return { success: "واحد پول ذخیره شد." };
  } catch (error) {
    return fail(error);
  }
}


// ---------- CSV import ----------

function revalidateImport(): void {
  revalidatePath("/catalog");
  revalidatePath("/catalog/import");
  revalidatePath("/catalog/prices");
  revalidatePath("/catalog/prices/[id]", "page");
  revalidatePath("/catalog/new");
  revalidatePath("/");
}

/** Checks an items CSV and shows a preview; nothing is saved. */
export async function previewItemsImportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;
  try {
    const db = await getDb();
    const itemPreview = await importService.previewItemsImport(db, text(formData, "csvText"));
    if (itemPreview.totalRows === 0) return { error: "فایل CSV سطر داده ندارد." };
    return { itemPreview };
  } catch (error) {
    return fail(error);
  }
}

/** Saves the valid rows of an items CSV. */
export async function commitItemsImportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;
  try {
    const db = await getDb();
    const summary = await importService.commitItemsImport(db, actor.user, text(formData, "csvText"));
    revalidateImport();
    return {
      success: `ایمپورت کالاها انجام شد: ${summary.created} کالای جدید، ${summary.updated} کالای به‌روزشده${summary.unchanged > 0 ? `، ${summary.unchanged} بدون تغییر` : ""}${summary.failed > 0 ? `، ${summary.failed} سطر نامعتبر` : ""}.`,
      summary,
    };
  } catch (error) {
    return fail(error);
  }
}

/** Checks a price list CSV and shows a preview; nothing is saved. */
export async function previewPricesImportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;
  try {
    const db = await getDb();
    const pricePreview = await importService.previewPricesImport(
      db,
      text(formData, "priceListId"),
      text(formData, "csvText"),
    );
    return { pricePreview };
  } catch (error) {
    return fail(error);
  }
}

/** Saves the valid rows of a price list CSV. */
export async function commitPricesImportAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("catalog.manage");
  if ("error" in actor) return actor;
  try {
    const db = await getDb();
    const summary = await importService.commitPricesImport(
      db,
      actor.user,
      text(formData, "priceListId"),
      text(formData, "csvText"),
    );
    revalidateImport();
    return {
      success: `ایمپورت قیمت‌ها انجام شد: ${summary.updated} قیمت ثبت یا عوض شد${summary.unchanged > 0 ? `، ${summary.unchanged} قیمت بدون تغییر` : ""}${summary.failed > 0 ? `، ${summary.failed} سطر نامعتبر` : ""}.`,
      summary,
    };
  } catch (error) {
    return fail(error);
  }
}
