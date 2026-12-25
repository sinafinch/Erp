"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { actorFor } from "../auth/actor";
import { AppError } from "../auth/errors";
import { setShopInfo, setShopLogo, setVatConfig } from "../settings/service";
import * as service from "./service";
import { parseQuoteLinesJson, quoteStatusLabel, type QuoteFormRaw } from "./validation";

export type ActionState = { error?: string; success?: string };

const GENERIC_ERROR = "خطای غیرمنتظره رخ داد. دوباره تلاش کنید.";
const MAX_LOGO_BYTES = 300 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

function fail(error: unknown): ActionState {
  if (error instanceof AppError) return { error: error.message };
  console.error(error);
  return { error: GENERIC_ERROR };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function readQuoteForm(formData: FormData): QuoteFormRaw {
  return {
    customerId: text(formData, "customerId"),
    priceListId: text(formData, "priceListId"),
    issueDate: text(formData, "issueDate"),
    validUntil: text(formData, "validUntil"),
    notes: text(formData, "notes"),
    discountType: text(formData, "discountType"),
    discountValue: text(formData, "discountValue"),
    lines: parseQuoteLinesJson(text(formData, "lines")),
  };
}

function revalidateQuotes(): void {
  revalidatePath("/quotes");
  revalidatePath("/quotes/[id]", "page");
  revalidatePath("/");
}

function revalidateSettings(): void {
  revalidatePath("/settings");
  revalidateQuotes();
}

// ---------- quotes ----------

export async function createQuoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  let id: string;
  try {
    const db = await getDb();
    const created = await service.createQuote(db, actor.user, readQuoteForm(formData));
    id = created.id;
  } catch (error) {
    return fail(error);
  }

  revalidateQuotes();
  redirect(`/quotes/${id}?created=1`);
}

export async function updateQuoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.updateQuote(db, actor.user, text(formData, "id"), readQuoteForm(formData));
    revalidateQuotes();
    return { success: "پیش‌فاکتور ذخیره شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function changeQuoteStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  const status = text(formData, "status");
  try {
    const db = await getDb();
    await service.changeQuoteStatus(db, actor.user, text(formData, "id"), status);
    revalidateQuotes();
    return { success: `وضعیت به «${quoteStatusLabel(status)}» تغییر کرد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function duplicateQuoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  let id: string;
  try {
    const db = await getDb();
    const copy = await service.duplicateQuote(db, actor.user, text(formData, "id"));
    id = copy.id;
  } catch (error) {
    return fail(error);
  }

  revalidateQuotes();
  redirect(`/quotes/${id}?copied=1`);
}

// ---------- settings ----------

export async function updateVatAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await setVatConfig(db, actor.user.id, {
      enabled: formData.get("enabled") === "on",
      rate: text(formData, "rate"),
    });
    revalidateSettings();
    return { success: "تنظیمات مالیات ذخیره شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function updateShopAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await setShopInfo(db, actor.user.id, {
      name: text(formData, "name"),
      address: text(formData, "address"),
      phone: text(formData, "phone"),
    });
    revalidateSettings();
    return { success: "اطلاعات سربرگ ذخیره شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function uploadLogoAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;

  try {
    const file = formData.get("logo");
    if (!(file instanceof File) || file.size === 0) {
      throw new AppError("اول یک فایل لوگو انتخاب کنید.");
    }
    if (!LOGO_TYPES.includes(file.type)) {
      throw new AppError("لوگو باید تصویر PNG، JPEG یا WebP باشد.");
    }
    if (file.size > MAX_LOGO_BYTES) {
      throw new AppError("حجم لوگو باید کمتر از ۳۰۰ کیلوبایت باشد.");
    }

    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    const db = await getDb();
    await setShopLogo(db, actor.user.id, `data:${file.type};base64,${base64}`);
    revalidateSettings();
    return { success: "لوگو ذخیره شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function removeLogoAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("quotes.manage");
  if ("error" in actor) return actor;
  void formData;

  try {
    const db = await getDb();
    await setShopLogo(db, actor.user.id, null);
    revalidateSettings();
    return { success: "لوگو حذف شد." };
  } catch (error) {
    return fail(error);
  }
}
