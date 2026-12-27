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
  { key: "orders.view", label: "دیدن سفارش‌ها و کارها" },
  { key: "orders.manage", label: "ساختن سفارش، تبدیل پیش‌فاکتور و مدیریت کارها" },
  { key: "jobs.update_status", label: "تغییر وضعیت کارهای خودم" },
  { key: "files.view", label: "دیدن و دانلود فایل‌های کار" },
  { key: "files.manage", label: "بارگذاری و مدیریت فایل‌های کار" },
  { key: "prepress.approve", label: "تأیید نمونه و نسخه‌ی فایل‌ها" },
  { key: "production.view", label: "دیدن ایستگاه‌ها، الگوها و زمان‌بندی تولید" },
  { key: "production.manage", label: "مدیریت ایستگاه‌ها، الگوها و مراحل تولید" },
  { key: "production.update_own_stage", label: "تغییر وضعیت و ثبت اطلاعات کار مرحله‌های خودم" },
  { key: "inventory.view", label: "دیدن موجودی و گردش‌های انبار" },
  { key: "inventory.manage", label: "مدیریت انبارها و ثبت همه گردش‌های انبار" },
  { key: "inventory.issue", label: "ثبت خروج مواد از انبار" },
  { key: "purchasing.view", label: "دیدن تأمین‌کنندگان و فاکتورهای خرید" },
  { key: "purchasing.manage", label: "ساختن و ویرایش تأمین‌کنندگان و فاکتورهای خرید" },
  { key: "purchasing.receive", label: "ثبت دریافت کالای فاکتور خرید" },
  { key: "invoicing.view", label: "دیدن صورت‌حساب‌ها، پرداخت‌ها و مانده مشتریان" },
  { key: "invoicing.manage", label: "ساختن، صدور و لغو صورت‌حساب" },
  { key: "payments.receive", label: "ثبت و برگشت پرداخت" },
  { key: "employees.view", label: "دیدن کارمندان، شیفت‌ها، حضور و مرخصی‌ها" },
  { key: "employees.manage", label: "مدیریت کارمندان، الگوهای شیفت، برنامه هفته و تأیید مرخصی" },
  { key: "attendance.record", label: "ثبت و اصلاح حضور و ثبت درخواست مرخصی" },
  { key: "reports.view", label: "دیدن مرکز گزارش‌ها و گزارش‌های مدیریتی" },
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
    description: "دیدن داشبورد و کاربران؛ مدیریت مشتریان، کالاها، پیش‌فاکتورها و سفارش‌ها",
    permissions: [
      "dashboard.view",
      "users.view",
      "customers.view",
      "customers.manage",
      "catalog.view",
      "catalog.manage",
      "quotes.view",
      "quotes.manage",
      "orders.view",
      "orders.manage",
      "jobs.update_status",
      "files.view",
      "files.manage",
      "prepress.approve",
      "production.view",
      "production.manage",
      "production.update_own_stage",
      "inventory.view",
      "inventory.manage",
      "inventory.issue",
      "purchasing.view",
      "purchasing.manage",
      "purchasing.receive",
      "invoicing.view",
      "invoicing.manage",
      "payments.receive",
      "employees.view",
      "employees.manage",
      "attendance.record",
      "reports.view",
    ] as PermissionKey[],
  },
  {
    key: SYSTEM_ROLE_KEYS.operator,
    name: "اپراتور",
    description: "دیدن داشبورد، مشتریان، کالاها، پیش‌فاکتورها و سفارش‌ها؛ تغییر وضعیت کارهای خود",
    permissions: [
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
    ] as PermissionKey[],
  },
] as const;
