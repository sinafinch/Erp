import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, ne } from "drizzle-orm";
import type { Db } from "../../db/client";
import { AppError } from "./errors";
import { hashPassword, validatePassword, verifyPassword } from "./password";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLES,
  PERMISSION_KEYS,
  SYSTEM_ROLE_KEYS,
  type PermissionKey,
} from "./permissions";
import { rolePermissions, roles, sessions, users } from "./schema";

export const SESSION_TTL_DAYS = 7;

export type RoleSummary = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: PermissionKey[];
  userCount: number;
  createdAt: Date;
};

export type UserSummary = {
  id: string;
  fullName: string;
  email: string;
  roleId: string;
  roleName: string;
  roleKey: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
};

export type SessionUser = {
  id: string;
  fullName: string;
  email: string;
  roleId: string;
  roleKey: string;
  roleName: string;
  isActive: boolean;
  permissions: PermissionKey[];
};

type RoleRow = typeof roles.$inferSelect;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- helpers ----------

export function generateSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function cleanPermissions(input: readonly string[]): PermissionKey[] {
  const wanted = new Set<string>();
  for (const permission of input) {
    if (!PERMISSION_KEYS.has(permission)) {
      throw new AppError("دسترسی نامعتبر است.");
    }
    wanted.add(permission);
  }
  return ALL_PERMISSIONS.filter((p) => wanted.has(p));
}

function normalizeRoleName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 2) throw new AppError("نام نقش باید حداقل ۲ کاراکتر باشد.");
  if (trimmed.length > 120) throw new AppError("نام نقش خیلی بلند است.");
  return trimmed;
}

// ---------- roles ----------

async function buildRole(db: Db, row: RoleRow): Promise<RoleSummary> {
  const perms = await db
    .select({ permission: rolePermissions.permission })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, row.id));
  const [countRow] = await db
    .select({ n: count() })
    .from(users)
    .where(eq(users.roleId, row.id));
  const granted = new Set(perms.map((p) => p.permission));
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    permissions: ALL_PERMISSIONS.filter((p) => granted.has(p)),
    userCount: Number(countRow?.n ?? 0),
    createdAt: row.createdAt,
  };
}

export async function getRole(db: Db, roleId: string): Promise<RoleSummary | null> {
  const [row] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  return row ? buildRole(db, row) : null;
}

export async function getRoleByKey(db: Db, key: string): Promise<RoleSummary | null> {
  const [row] = await db.select().from(roles).where(eq(roles.key, key)).limit(1);
  return row ? buildRole(db, row) : null;
}

export async function listRoles(db: Db): Promise<RoleSummary[]> {
  const rows = await db
    .select()
    .from(roles)
    .orderBy(desc(roles.isSystem), asc(roles.createdAt));
  return Promise.all(rows.map((row) => buildRole(db, row)));
}

export async function createRole(
  db: Db,
  input: { name: string; description?: string; permissions: string[] },
): Promise<RoleSummary> {
  const name = normalizeRoleName(input.name);
  const permissions = cleanPermissions(input.permissions ?? []);

  const duplicate = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.name, name))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("نقشی با این نام از قبل وجود دارد.");

  const key = `custom_${randomBytes(4).toString("hex")}`;
  const [created] = await db
    .insert(roles)
    .values({ key, name, description: input.description?.trim() || null, isSystem: false })
    .returning();

  if (permissions.length > 0) {
    await db
      .insert(rolePermissions)
      .values(permissions.map((permission) => ({ roleId: created.id, permission })));
  }
  return (await getRole(db, created.id))!;
}

export async function updateRole(
  db: Db,
  roleId: string,
  input: { name: string; description?: string; permissions: string[] },
): Promise<RoleSummary> {
  const [role] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role) throw new AppError("نقش پیدا نشد.");
  if (role.key === SYSTEM_ROLE_KEYS.admin) {
    throw new AppError("نقش «مدیر سیستم» قابل تغییر نیست.");
  }

  const name = normalizeRoleName(input.name);
  const permissions = cleanPermissions(input.permissions ?? []);

  const duplicate = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.name, name), ne(roles.id, roleId)))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("نقشی با این نام از قبل وجود دارد.");

  await db
    .update(roles)
    .set({ name, description: input.description?.trim() || null, updatedAt: new Date() })
    .where(eq(roles.id, roleId));

  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  if (permissions.length > 0) {
    await db
      .insert(rolePermissions)
      .values(permissions.map((permission) => ({ roleId, permission })));
  }
  return (await getRole(db, roleId))!;
}

export async function deleteRole(db: Db, roleId: string): Promise<void> {
  const [role] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role) throw new AppError("نقش پیدا نشد.");
  if (role.isSystem) throw new AppError("نقش‌های پیش‌فرض قابل حذف نیستند.");

  const [{ n }] = await db
    .select({ n: count() })
    .from(users)
    .where(eq(users.roleId, roleId));
  if (Number(n) > 0) {
    throw new AppError("این نقش به چند کاربر داده شده است. اول نقش آن کاربران را عوض کنید.");
  }

  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  await db.delete(roles).where(eq(roles.id, roleId));
}

// ---------- users ----------

async function assertRoleExists(db: Db, roleId: string): Promise<void> {
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role) throw new AppError("نقش انتخاب‌شده پیدا نشد.");
}

async function otherActiveAdminsExist(db: Db, excludeUserId: string): Promise<boolean> {
  const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
  if (!adminRole) return false;
  const [row] = await db
    .select({ n: count() })
    .from(users)
    .where(
      and(
        eq(users.roleId, adminRole.id),
        eq(users.isActive, true),
        ne(users.id, excludeUserId),
      ),
    );
  return Number(row?.n ?? 0) > 0;
}

export async function listUsers(db: Db): Promise<UserSummary[]> {
  return db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      roleId: users.roleId,
      roleName: roles.name,
      roleKey: roles.key,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .orderBy(asc(users.createdAt));
}

export async function getUser(db: Db, userId: string): Promise<UserSummary | null> {
  const [row] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      roleId: users.roleId,
      roleName: roles.name,
      roleKey: roles.key,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);
  return row ?? null;
}

export async function createUser(
  db: Db,
  input: { fullName: string; email: string; password: string; roleId: string },
): Promise<UserSummary> {
  const fullName = input.fullName.trim();
  if (fullName.length < 2) throw new AppError("نام و نام خانوادگی را کامل وارد کنید.");
  if (fullName.length > 120) throw new AppError("نام و نام خانوادگی خیلی بلند است.");

  const email = normalizeEmail(input.email);
  if (!EMAIL_RE.test(email)) throw new AppError("ایمیل معتبر نیست.");

  const passwordError = validatePassword(input.password);
  if (passwordError) throw new AppError(passwordError);

  await assertRoleExists(db, input.roleId);

  const duplicate = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (duplicate.length > 0) throw new AppError("کاربری با این ایمیل از قبل وجود دارد.");

  const [created] = await db
    .insert(users)
    .values({
      fullName,
      email,
      passwordHash: hashPassword(input.password),
      roleId: input.roleId,
    })
    .returning();

  return (await getUser(db, created.id))!;
}

export async function updateUser(
  db: Db,
  actorId: string,
  input: {
    id: string;
    fullName: string;
    roleId: string;
    isActive: boolean;
    newPassword?: string;
  },
): Promise<UserSummary> {
  const [target] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
  if (!target) throw new AppError("کاربر پیدا نشد.");

  const fullName = input.fullName.trim();
  if (fullName.length < 2) throw new AppError("نام و نام خانوادگی را کامل وارد کنید.");
  if (fullName.length > 120) throw new AppError("نام و نام خانوادگی خیلی بلند است.");

  await assertRoleExists(db, input.roleId);

  if (input.id === actorId && !input.isActive) {
    throw new AppError("نمی‌توانید حساب خودتان را غیرفعال کنید.");
  }

  const newPassword = input.newPassword?.trim() ? input.newPassword : undefined;
  let newPasswordHash: string | undefined;
  if (newPassword) {
    const passwordError = validatePassword(newPassword);
    if (passwordError) throw new AppError(passwordError);
    newPasswordHash = hashPassword(newPassword);
  }

  const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
  const wasActiveAdmin = target.isActive && target.roleId === adminRole?.id;
  const willBeActiveAdmin = input.isActive && input.roleId === adminRole?.id;
  if (wasActiveAdmin && !willBeActiveAdmin) {
    const another = await otherActiveAdminsExist(db, input.id);
    if (!another) {
      throw new AppError("حداقل یک مدیر فعال باید در سیستم بماند.");
    }
  }

  await db
    .update(users)
    .set({
      fullName,
      roleId: input.roleId,
      isActive: input.isActive,
      updatedAt: new Date(),
      ...(newPasswordHash ? { passwordHash: newPasswordHash } : {}),
    })
    .where(eq(users.id, input.id));

  // A deactivated user or a new password must end the user's other sessions.
  if (!input.isActive || newPasswordHash) {
    await db.delete(sessions).where(eq(sessions.userId, input.id));
  }

  return (await getUser(db, input.id))!;
}

export async function deleteUser(db: Db, actorId: string, userId: string): Promise<void> {
  if (actorId === userId) throw new AppError("نمی‌توانید حساب خودتان را حذف کنید.");

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) throw new AppError("کاربر پیدا نشد.");

  const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
  if (target.isActive && target.roleId === adminRole?.id) {
    const another = await otherActiveAdminsExist(db, userId);
    if (!another) throw new AppError("حداقل یک مدیر فعال باید در سیستم بماند.");
  }

  await db.delete(users).where(eq(users.id, userId));
}

export async function changeOwnPassword(
  db: Db,
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepToken?: string,
): Promise<void> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !user.isActive) throw new AppError("کاربر پیدا نشد.");

  if (!verifyPassword(currentPassword, user.passwordHash)) {
    throw new AppError("رمز عبور فعلی درست نیست.");
  }

  const passwordError = validatePassword(newPassword);
  if (passwordError) throw new AppError(passwordError);
  if (currentPassword === newPassword) {
    throw new AppError("رمز عبور جدید باید با رمز فعلی فرق داشته باشد.");
  }

  await db
    .update(users)
    .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
    .where(eq(users.id, userId));

  // End every other session of this user, but keep the current one.
  if (keepToken) {
    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashToken(keepToken))));
  } else {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  }
}

// ---------- login and sessions ----------

export async function getSessionUser(db: Db, token: string): Promise<SessionUser | null> {
  if (!token) return null;

  const [row] = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      fullName: users.fullName,
      email: users.email,
      isActive: users.isActive,
      roleId: roles.id,
      roleKey: roles.key,
      roleName: roles.name,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);

  if (!row) return null;

  if (row.expiresAt.getTime() <= Date.now() || !row.isActive) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }

  const granted = await db
    .select({ permission: rolePermissions.permission })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, row.roleId));
  const grantedSet = new Set(granted.map((p) => p.permission));

  return {
    id: row.userId,
    fullName: row.fullName,
    email: row.email,
    roleId: row.roleId,
    roleKey: row.roleKey,
    roleName: row.roleName,
    isActive: row.isActive,
    permissions: ALL_PERMISSIONS.filter((p) => grantedSet.has(p)),
  };
}

export async function login(
  db: Db,
  emailInput: string,
  password: string,
): Promise<{ token: string; user: SessionUser }> {
  const email = normalizeEmail(emailInput);
  const genericError = "ایمیل یا رمز عبور درست نیست.";

  const [row] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, isActive: users.isActive })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!row) throw new AppError(genericError);
  if (!verifyPassword(password, row.passwordHash)) throw new AppError(genericError);
  if (!row.isActive) throw new AppError("حساب شما غیرفعال است. با مدیر تماس بگیرید.");

  const token = generateSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db
    .insert(sessions)
    .values({ tokenHash: hashToken(token), userId: row.id, expiresAt });
  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, row.id));

  const user = await getSessionUser(db, token);
  if (!user) throw new AppError("ورود ناموفق بود. دوباره تلاش کنید.");
  return { token, user };
}

export async function logout(db: Db, token: string): Promise<void> {
  if (!token) return;
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

// ---------- seed ----------

/**
 * Makes sure the three default roles exist. The admin role always gets every
 * permission. Other default roles get their default permissions only on creation,
 * so changes made in the UI are kept.
 */
export async function ensureDefaultRoles(db: Db): Promise<string[]> {
  const messages: string[] = [];

  for (const definition of DEFAULT_ROLES) {
    const [existing] = await db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, definition.key))
      .limit(1);

    let roleId: string;
    if (existing) {
      roleId = existing.id;
    } else {
      const [created] = await db
        .insert(roles)
        .values({
          key: definition.key,
          name: definition.name,
          description: definition.description,
          isSystem: true,
        })
        .returning();
      roleId = created.id;
      messages.push(`نقش «${definition.name}» ساخته شد.`);
    }

    if (!existing || definition.key === SYSTEM_ROLE_KEYS.admin) {
      await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      await db
        .insert(rolePermissions)
        .values(definition.permissions.map((permission) => ({ roleId, permission })));
    }
  }

  return messages;
}
