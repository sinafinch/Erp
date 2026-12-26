"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { actorFor } from "../auth/actor";
import { AppError } from "../auth/errors";
import * as service from "./service";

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

function readCustomerInput(formData: FormData) {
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
    postalCode: text(formData, "postalCode"),
    paymentTermsDays: text(formData, "paymentTermsDays"),
    notes: text(formData, "notes"),
    isActive: formData.get("isActive") === "on",
    tagIds: formData
      .getAll("tagIds")
      .filter((value): value is string => typeof value === "string"),
    newTagName: text(formData, "newTagName"),
  };
}

function revalidateCustomers(customerId?: string): void {
  revalidatePath("/customers");
  revalidatePath("/customers/tags");
  revalidatePath("/");
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

// ---------- customers ----------

export async function createCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  let customerId: string;
  try {
    const db = await getDb();
    const result = await service.createCustomer(db, actor.user, readCustomerInput(formData));
    customerId = result.id;
  } catch (error) {
    return fail(error);
  }

  revalidateCustomers(customerId);
  redirect(`/customers/${customerId}?created=1`);
}

export async function updateCustomerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  const id = text(formData, "id");
  try {
    const db = await getDb();
    const result = await service.updateCustomer(db, actor.user, id, readCustomerInput(formData));
    revalidateCustomers(id);
    return {
      success: result.changes.length > 0 ? "تغییرات ذخیره شد." : "تغییری برای ذخیره نبود.",
      warning: result.warnings[0],
    };
  } catch (error) {
    return fail(error);
  }
}

// ---------- contacts ----------

export async function addContactAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  const customerId = text(formData, "customerId");
  try {
    const db = await getDb();
    const contact = await service.addContact(db, actor.user, customerId, {
      name: text(formData, "name"),
      position: text(formData, "position"),
      phone: text(formData, "phone"),
      email: text(formData, "email"),
    });
    revalidateCustomers(customerId);
    return { success: `مخاطب «${contact.name}» اضافه شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function updateContactAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  const customerId = text(formData, "customerId");
  const contactId = text(formData, "contactId");
  try {
    const db = await getDb();
    const result = await service.updateContact(db, actor.user, customerId, contactId, {
      name: text(formData, "name"),
      position: text(formData, "position"),
      phone: text(formData, "phone"),
      email: text(formData, "email"),
    });
    revalidateCustomers(customerId);
    return {
      success: result.changes.length > 0 ? "تغییرات مخاطب ذخیره شد." : "تغییری برای ذخیره نبود.",
    };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteContactAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  const customerId = text(formData, "customerId");
  const contactId = text(formData, "contactId");
  try {
    const db = await getDb();
    await service.deleteContact(db, actor.user, customerId, contactId);
  } catch (error) {
    return fail(error);
  }
  revalidateCustomers(customerId);
  redirect(`/customers/${customerId}`);
}

// ---------- tags ----------

export async function createTagAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const tag = await service.createTag(db, text(formData, "name"));
    revalidateCustomers();
    return { success: `برچسب «${tag.name}» ساخته شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteTagAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("customers.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.deleteTag(db, text(formData, "id"));
    revalidateCustomers();
    return { success: "برچسب حذف شد." };
  } catch (error) {
    return fail(error);
  }
}
