/** All permissions in the system. New modules add their own keys here. */
export const PERMISSIONS = [
  { key: "dashboard.view", label: "دیدن داشبورد" },
  { key: "users.view", label: "دیدن فهرست کاربران" },
  { key: "users.manage", label: "ساختن و ویرایش کاربران" },
  { key: "roles.view", label: "دیدن نقش‌ها و دسترسی‌ها" },
  { key: "roles.manage", label: "ساختن و ویرایش نقش‌ها" },
  { key: "customers.view", label: "دیدن مشتریان و مخاطبان" },
  { key: "customers.manage", label: "ساختن و ویرایش مشتریان و مخاطبان" },
  { key: "catalog.view", label: "دیدن کالاها، خدمات و لیست قیمت" },
  { key: "catalog.manage", label: "ساختن و ویرایش کالاها، خدمات و لیست قیمت" },
  { key: "quotes.view", label: "دیدن پیش‌فاکتورها" },
  { key: "quotes.manage", label: "ساختن و ویرایش پیش‌فاکتورها و تنظیمات آن" },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSIONS.map((p) => p.key);

export const PERMISSION_KEYS: ReadonlySet<string> = new Set<string>(ALL_PERMISSIONS);

export function isPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_KEYS.has(value);
}

export function hasPermission(
  permissions: readonly string[],
  permission: PermissionKey,
): boolean {
  return permissions.includes(permission);
}

export function permissionLabel(key: string): string {
  return PERMISSIONS.find((p) => p.key === key)?.label ?? key;
}

export const SYSTEM_ROLE_KEYS = {
  admin: "admin",
  manager: "manager",
  operator: "operator",
} as const;

/** Roles created by the seed script. The admin role always gets every permission. */
export const DEFAULT_ROLES = [
  {
    key: SYSTEM_ROLE_KEYS.admin,
    name: "مدیر سیستم",
    description: "دسترسی کامل به همه بخش‌ها",
    permissions: ALL_PERMISSIONS,
  },
  {
    key: SYSTEM_ROLE_KEYS.manager,
    name: "مدیر چاپخانه",
    description: "دیدن داشبورد و کاربران؛ مدیریت مشتریان، کالاها و پیش‌فاکتورها",
    permissions: [
      "dashboard.view",
      "users.view",
      "customers.view",
      "customers.manage",
      "catalog.view",
      "catalog.manage",
      "quotes.view",
      "quotes.manage",
    ] as PermissionKey[],
  },
  {
    key: SYSTEM_ROLE_KEYS.operator,
    name: "اپراتور",
    description: "دیدن داشبورد، مشتریان، کالاها و پیش‌فاکتورها",
    permissions: [
      "dashboard.view",
      "customers.view",
      "catalog.view",
      "quotes.view",
    ] as PermissionKey[],
  },
] as const;
