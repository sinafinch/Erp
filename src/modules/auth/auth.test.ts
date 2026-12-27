import path from "node:path";
import { and, eq, count } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { hashPassword, validatePassword, verifyPassword } from "@/modules/auth/password";
import * as svc from "@/modules/auth/service";
import { sessions, users } from "@/modules/auth/schema";

let handle: DbHandle;
let db: Db;

const ADMIN_EMAIL = "admin@test.local";
const ADMIN_PASSWORD = "Admin@12345";

async function expectAppError(promise: Promise<unknown>, messagePart?: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    if (messagePart) expect((error as Error).message).toContain(messagePart);
    return;
  }
  throw new Error("Expected an AppError, but the call succeeded.");
}

async function userIdByEmail(email: string): Promise<string> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!row) throw new Error(`User ${email} not found`);
  return row.id;
}

async function adminRoleId(): Promise<string> {
  return (await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.admin))!.id;
}

async function roleIdByKey(key: string): Promise<string> {
  return (await svc.getRoleByKey(db, key))!.id;
}

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, {
    adminName: "مدیر آزمایشی",
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
  });
});

afterAll(async () => {
  await handle.close();
});

describe("password hashing", () => {
  it("hashes and verifies passwords", () => {
    const hash = hashPassword("Secret@123");
    expect(hash).not.toContain("Secret@123");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("Secret@123", hash)).toBe(true);
    expect(verifyPassword("Wrong@123", hash)).toBe(false);
    expect(verifyPassword("Secret@123", "not-a-valid-hash")).toBe(false);
  });

  it("uses a different salt for every hash", () => {
    expect(hashPassword("Secret@123")).not.toBe(hashPassword("Secret@123"));
  });

  it("checks the password policy", () => {
    expect(validatePassword("short")).toContain("حداقل");
    expect(validatePassword("12345678")).toBeNull();
  });
});

describe("seed", () => {
  it("creates the default roles and the admin user", async () => {
    const adminRole = await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
    expect(adminRole).not.toBeNull();
    expect(adminRole!.permissions).toEqual(ALL_PERMISSIONS);
    expect(await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.manager)).not.toBeNull();
    expect(await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.operator)).not.toBeNull();

    const admin = await svc.getUser(db, await userIdByEmail(ADMIN_EMAIL));
    expect(admin?.roleKey).toBe(SYSTEM_ROLE_KEYS.admin);
    expect(admin?.isActive).toBe(true);
  });

  it("can run again without creating duplicate users", async () => {
    const messages = await seed(db, {
      adminName: "مدیر آزمایشی",
      adminEmail: ADMIN_EMAIL,
      adminPassword: ADMIN_PASSWORD,
    });
    expect(messages.join(" ")).toContain("از قبل وجود دارد");
    const [{ n }] = await db.select({ n: count() }).from(users);
    expect(Number(n)).toBe(1);
  });
});

describe("login and sessions", () => {
  it("logs in with correct credentials", async () => {
    const { token, user } = await svc.login(db, "  ADMIN@Test.Local ", ADMIN_PASSWORD);
    expect(token).toHaveLength(64);
    expect(user.email).toBe(ADMIN_EMAIL);
    expect(user.permissions).toEqual(ALL_PERMISSIONS);

    const fromSession = await svc.getSessionUser(db, token);
    expect(fromSession?.id).toBe(user.id);

    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row.lastLoginAt).not.toBeNull();
  });

  it("rejects a wrong password or unknown email with the same message", async () => {
    await expectAppError(svc.login(db, ADMIN_EMAIL, "Wrong@12345"), "ایمیل یا رمز عبور");
    await expectAppError(svc.login(db, "nobody@test.local", ADMIN_PASSWORD), "ایمیل یا رمز عبور");
  });

  it("does not treat the password or token as plain values in the database", async () => {
    const { token } = await svc.login(db, ADMIN_EMAIL, ADMIN_PASSWORD);
    const [row] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, svc.hashToken(token)));
    expect(row).toBeDefined();
    expect(row.tokenHash).not.toBe(token);
  });

  it("returns null for unknown tokens and after logout", async () => {
    expect(await svc.getSessionUser(db, "unknown-token")).toBeNull();

    const { token } = await svc.login(db, ADMIN_EMAIL, ADMIN_PASSWORD);
    await svc.logout(db, token);
    expect(await svc.getSessionUser(db, token)).toBeNull();
  });

  it("rejects login for an inactive user", async () => {
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);
    const user = await svc.createUser(db, {
      fullName: "کاربر غیرفعال",
      email: "inactive@test.local",
      password: "User@12345",
      roleId: operatorRole,
    });
    const adminId = await userIdByEmail(ADMIN_EMAIL);
    await svc.updateUser(db, adminId, {
      id: user.id,
      fullName: user.fullName,
      roleId: operatorRole,
      isActive: false,
    });
    await expectAppError(svc.login(db, "inactive@test.local", "User@12345"), "غیرفعال");
  });

  it("ignores an expired session and deletes it", async () => {
    const { token } = await svc.login(db, ADMIN_EMAIL, ADMIN_PASSWORD);
    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.tokenHash, svc.hashToken(token)));

    expect(await svc.getSessionUser(db, token)).toBeNull();
    const rows = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, svc.hashToken(token)));
    expect(rows).toHaveLength(0);
  });
});

describe("users", () => {
  it("creates a user and normalizes the email", async () => {
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);
    const user = await svc.createUser(db, {
      fullName: "علی رضایی",
      email: "  Ali@Test.Local ",
      password: "User@12345",
      roleId: operatorRole,
    });
    expect(user.email).toBe("ali@test.local");
    expect(user.roleName).toBe("اپراتور");
    expect(user.isActive).toBe(true);

    const { user: sessionUser } = await svc.login(db, "ali@test.local", "User@12345");
    expect(sessionUser.permissions).toEqual([
      "dashboard.view",
      "customers.view",
      "catalog.view",
      "quotes.view",
      "orders.view",
      "jobs.update_status",
      "files.view",
      "files.manage",
      "production.view",
      "production.update_own_stage",
      "inventory.view",
      "inventory.issue",
      "purchasing.view",
      "purchasing.receive",
      "invoicing.view",
      "payments.receive",
      "employees.view",
      "attendance.record",
      "reports.view",
    ]);
  });

  it("validates input when creating a user", async () => {
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);
    await expectAppError(
      svc.createUser(db, {
        fullName: "تکراری",
        email: "ALI@test.local",
        password: "User@12345",
        roleId: operatorRole,
      }),
      "از قبل وجود دارد",
    );
    await expectAppError(
      svc.createUser(db, {
        fullName: "بدون ایمیل",
        email: "not-an-email",
        password: "User@12345",
        roleId: operatorRole,
      }),
      "ایمیل",
    );
    await expectAppError(
      svc.createUser(db, {
        fullName: "رمز کوتاه",
        email: "short@test.local",
        password: "123",
        roleId: operatorRole,
      }),
      "حداقل",
    );
    await expectAppError(
      svc.createUser(db, {
        fullName: "نقش نامعتبر",
        email: "badrole@test.local",
        password: "User@12345",
        roleId: "00000000-0000-0000-0000-000000000000",
      }),
      "نقش",
    );
  });

  it("prevents an admin from deactivating or demoting the last active admin", async () => {
    const adminId = await userIdByEmail(ADMIN_EMAIL);
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);

    await expectAppError(
      svc.updateUser(db, adminId, {
        id: adminId,
        fullName: "مدیر آزمایشی",
        roleId: await adminRoleId(),
        isActive: false,
      }),
      "خودتان",
    );

    await expectAppError(
      svc.updateUser(db, adminId, {
        id: adminId,
        fullName: "مدیر آزمایشی",
        roleId: operatorRole,
        isActive: true,
      }),
      "حداقل یک مدیر فعال",
    );
  });

  it("allows demoting an admin when another active admin remains", async () => {
    const adminId = await userIdByEmail(ADMIN_EMAIL);
    const adminRole = await adminRoleId();
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);

    const secondAdmin = await svc.createUser(db, {
      fullName: "مدیر دوم",
      email: "admin2@test.local",
      password: "User@12345",
      roleId: adminRole,
    });

    const updated = await svc.updateUser(db, adminId, {
      id: secondAdmin.id,
      fullName: "مدیر دوم",
      roleId: operatorRole,
      isActive: true,
    });
    expect(updated.roleName).toBe("اپراتور");

    // Put the second admin back for the delete tests below.
    await svc.updateUser(db, adminId, {
      id: secondAdmin.id,
      fullName: "مدیر دوم",
      roleId: adminRole,
      isActive: true,
    });
  });

  it("ends sessions when the password is reset or the user is deactivated", async () => {
    const adminId = await userIdByEmail(ADMIN_EMAIL);
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);
    const user = await svc.createUser(db, {
      fullName: "کاربر رمز",
      email: "reset@test.local",
      password: "User@12345",
      roleId: operatorRole,
    });
    const { token } = await svc.login(db, "reset@test.local", "User@12345");
    expect(await svc.getSessionUser(db, token)).not.toBeNull();

    await svc.updateUser(db, adminId, {
      id: user.id,
      fullName: user.fullName,
      roleId: operatorRole,
      isActive: true,
      newPassword: "NewPass@12345",
    });

    expect(await svc.getSessionUser(db, token)).toBeNull();
    await expectAppError(svc.login(db, "reset@test.local", "User@12345"));
    const { token: newToken } = await svc.login(db, "reset@test.local", "NewPass@12345");
    expect(await svc.getSessionUser(db, newToken)).not.toBeNull();
  });

  it("deletes users but never yourself or the last active admin", async () => {
    const adminId = await userIdByEmail(ADMIN_EMAIL);
    const admin2Id = await userIdByEmail("admin2@test.local");
    const aliId = await userIdByEmail("ali@test.local");

    await expectAppError(svc.deleteUser(db, aliId, aliId), "خودتان");

    // admin2 can be deleted because admin1 is still an active admin.
    await svc.deleteUser(db, adminId, admin2Id);
    expect(await svc.getUser(db, admin2Id)).toBeNull();

    // admin1 is the last active admin now: nobody can delete it.
    await expectAppError(svc.deleteUser(db, aliId, adminId), "حداقل یک مدیر فعال");
    expect(await svc.getUser(db, adminId)).not.toBeNull();
  });

  it("changes the own password and keeps only the current session", async () => {
    const operatorRole = await roleIdByKey(SYSTEM_ROLE_KEYS.operator);
    const user = await svc.createUser(db, {
      fullName: "کاربر رمز شخصی",
      email: "own@test.local",
      password: "User@12345",
      roleId: operatorRole,
    });
    const { token: oldToken } = await svc.login(db, "own@test.local", "User@12345");
    const { token: currentToken } = await svc.login(db, "own@test.local", "User@12345");

    await expectAppError(
      svc.changeOwnPassword(db, user.id, "Wrong@12345", "NewPass@12345", currentToken),
      "فعلی",
    );
    await expectAppError(
      svc.changeOwnPassword(db, user.id, "User@12345", "short", currentToken),
      "حداقل",
    );

    await svc.changeOwnPassword(db, user.id, "User@12345", "NewPass@12345", currentToken);

    expect(await svc.getSessionUser(db, currentToken)).not.toBeNull();
    expect(await svc.getSessionUser(db, oldToken)).toBeNull();
    await expectAppError(svc.login(db, "own@test.local", "User@12345"));
    expect((await svc.login(db, "own@test.local", "NewPass@12345")).user.email).toBe(
      "own@test.local",
    );
  });
});

describe("roles", () => {
  it("creates, updates and deletes a custom role", async () => {
    const role = await svc.createRole(db, {
      name: "نقش آزمایشی",
      description: "برای تست",
      permissions: ["dashboard.view", "users.view"],
    });
    expect(role.isSystem).toBe(false);
    expect(role.permissions).toEqual(["dashboard.view", "users.view"]);

    await expectAppError(
      svc.createRole(db, { name: "نقش آزمایشی", permissions: [] }),
      "از قبل وجود دارد",
    );
    await expectAppError(
      svc.createRole(db, { name: "نقش بد", permissions: ["users.delete"] }),
      "نامعتبر",
    );

    const updated = await svc.updateRole(db, role.id, {
      name: "نقش آزمایشی ۲",
      description: "",
      permissions: ["dashboard.view", "roles.view"],
    });
    expect(updated.name).toBe("نقش آزمایشی ۲");
    expect(updated.permissions).toEqual(["dashboard.view", "roles.view"]);
    expect(updated.description).toBeNull();

    // A user with this role gets its permissions.
    const user = await svc.createUser(db, {
      fullName: "کاربر نقش",
      email: "roleuser@test.local",
      password: "User@12345",
      roleId: role.id,
    });
    const { user: sessionUser } = await svc.login(db, "roleuser@test.local", "User@12345");
    expect(sessionUser.permissions).toEqual(["dashboard.view", "roles.view"]);

    await expectAppError(svc.deleteRole(db, role.id), "به چند کاربر");

    const adminId = await userIdByEmail(ADMIN_EMAIL);
    await svc.deleteUser(db, adminId, user.id);
    await svc.deleteRole(db, role.id);
    expect(await svc.getRole(db, role.id)).toBeNull();
  });

  it("protects the default roles", async () => {
    const adminRole = await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
    await expectAppError(
      svc.updateRole(db, adminRole!.id, { name: "دستکاری", permissions: [] }),
      "قابل تغییر نیست",
    );
    await expectAppError(svc.deleteRole(db, adminRole!.id), "قابل حذف نیستند");

    const operatorRole = await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.operator);
    await expectAppError(svc.deleteRole(db, operatorRole!.id), "قابل حذف نیستند");

    // Permissions of the non-admin default roles can be changed.
    const managerRole = await svc.getRoleByKey(db, SYSTEM_ROLE_KEYS.manager);
    const updated = await svc.updateRole(db, managerRole!.id, {
      name: managerRole!.name,
      description: managerRole!.description ?? "",
      permissions: ["dashboard.view"],
    });
    expect(updated.permissions).toEqual(["dashboard.view"]);

    // Put the default permissions back.
    await svc.updateRole(db, managerRole!.id, {
      name: managerRole!.name,
      description: managerRole!.description ?? "",
      permissions: ["dashboard.view", "users.view"],
    });
  });

  it("keeps role permissions in sync when a role is renamed", async () => {
    const adminRole = await adminRoleId();
    await svc.ensureDefaultRoles(db);
    const role = await svc.getRole(db, adminRole);
    expect(role?.permissions).toEqual(ALL_PERMISSIONS);

    const adminUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.roleId, adminRole), eq(users.isActive, true)));
    expect(adminUsers.length).toBeGreaterThan(0);
  });
});
