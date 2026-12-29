"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { AppError } from "./errors";
import { hasPermission, type PermissionKey } from "./permissions";
import { getCurrentUser, SESSION_COOKIE, sessionCookieOptions } from "./session";
import * as service from "./service";
import type { SessionUser } from "./service";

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

function checked(formData: FormData, name: string): boolean {
  const value = formData.get(name);
  return value === "on" || value === "true" || value === "1";
}

/** Returns the signed-in user, or an error when the permission is missing. */
async function actorFor(
  permission: PermissionKey,
): Promise<{ user: SessionUser } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!hasPermission(user.permissions, permission)) {
    return { error: "شما به این کار دسترسی ندارید." };
  }
  return { user };
}

// ---------- login / logout ----------

export async function loginAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = text(formData, "email");
  const password = text(formData, "password");
  if (!email.trim() || !password) {
    return { error: "ایمیل و رمز عبور را وارد کنید." };
  }

  let token: string;
  try {
    const db = await getDb();
    ({ token } = await service.login(db, email, password));
  } catch (error) {
    return fail(error);
  }

  const store = await cookies();
  store.set(SESSION_COOKIE, token, await sessionCookieOptions());
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    try {
      await service.logout(await getDb(), token);
    } catch (error) {
      console.error(error);
    }
  }
  store.delete(SESSION_COOKIE);
  redirect("/login");
}

// ---------- users ----------

export async function createUserAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("users.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const user = await service.createUser(db, {
      fullName: text(formData, "fullName"),
      email: text(formData, "email"),
      password: text(formData, "password"),
      roleId: text(formData, "roleId"),
    });
    revalidatePath("/users");
    revalidatePath("/");
    return { success: `کاربر «${user.fullName}» ساخته شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function updateUserAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("users.manage");
  if ("error" in actor) return actor;

  const id = text(formData, "id");
  try {
    const db = await getDb();
    const updated = await service.updateUser(db, actor.user.id, {
      id,
      fullName: text(formData, "fullName"),
      roleId: text(formData, "roleId"),
      isActive: checked(formData, "isActive"),
      newPassword: text(formData, "newPassword") || undefined,
    });
    revalidatePath("/users");
    revalidatePath(`/users/${id}`);
    revalidatePath("/");
    return { success: `تغییرات «${updated.fullName}» ذخیره شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteUserAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("users.manage");
  if ("error" in actor) return actor;

  const id = text(formData, "id");
  try {
    const db = await getDb();
    await service.deleteUser(db, actor.user.id, id);
  } catch (error) {
    return fail(error);
  }
  revalidatePath("/users");
  revalidatePath("/");
  redirect("/users?deleted=1");
}

// ---------- roles ----------

function readPermissions(formData: FormData): string[] {
  return formData
    .getAll("permissions")
    .filter((value): value is string => typeof value === "string");
}

export async function createRoleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("roles.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const role = await service.createRole(db, {
      name: text(formData, "name"),
      description: text(formData, "description"),
      permissions: readPermissions(formData),
    });
    revalidatePath("/roles");
    revalidatePath("/");
    return { success: `نقش «${role.name}» ساخته شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function updateRoleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("roles.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const role = await service.updateRole(db, text(formData, "id"), {
      name: text(formData, "name"),
      description: text(formData, "description"),
      permissions: readPermissions(formData),
    });
    revalidatePath("/roles");
    revalidatePath("/");
    return { success: `نقش «${role.name}» ذخیره شد.` };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteRoleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("roles.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.deleteRole(db, text(formData, "id"));
  } catch (error) {
    return fail(error);
  }
  revalidatePath("/roles");
  revalidatePath("/");
  return { success: "نقش حذف شد." };
}

// ---------- own account ----------

export async function changePasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const currentPassword = text(formData, "currentPassword");
  const newPassword = text(formData, "newPassword");
  const confirmPassword = text(formData, "confirmPassword");

  if (!currentPassword || !newPassword) {
    return { error: "همه فیلدها را پر کنید." };
  }
  if (newPassword !== confirmPassword) {
    return { error: "رمز جدید و تکرار آن یکسان نیستند." };
  }

  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;

  try {
    const db = await getDb();
    await service.changeOwnPassword(db, user.id, currentPassword, newPassword, token);
  } catch (error) {
    return fail(error);
  }
  return { success: "رمز عبور عوض شد. نشستهای دیگر شما بسته شدند." };
}
