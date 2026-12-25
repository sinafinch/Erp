import { count } from "drizzle-orm";
import {
  createUser,
  ensureDefaultRoles,
  getRoleByKey,
} from "../modules/auth/service";
import { SYSTEM_ROLE_KEYS } from "../modules/auth/permissions";
import { users } from "../modules/auth/schema";
import { ensureDefaultCatalog } from "../modules/catalog/service";
import { ensureDefaultCustomerTags } from "../modules/customers/service";
import type { Db } from "./client";

export type SeedOptions = {
  adminName: string;
  adminEmail: string;
  adminPassword: string;
};

/**
 * Seeds default roles and, when there are no users yet, the first admin user.
 * Safe to run more than once.
 */
export async function seed(db: Db, options: SeedOptions): Promise<string[]> {
  const messages = await ensureDefaultRoles(db);
  messages.push(...(await ensureDefaultCustomerTags(db)));
  messages.push(...(await ensureDefaultCatalog(db)));

  const [row] = await db.select({ n: count() }).from(users);
  if (Number(row?.n ?? 0) > 0) {
    messages.push("کاربر از قبل وجود دارد. کاربر جدیدی ساخته نشد.");
    return messages;
  }

  const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
  if (!adminRole) throw new Error("Admin role was not created.");

  await createUser(db, {
    fullName: options.adminName,
    email: options.adminEmail,
    password: options.adminPassword,
    roleId: adminRole.id,
  });
  messages.push(`کاربر مدیر با ایمیل ${options.adminEmail} ساخته شد.`);
  return messages;
}
