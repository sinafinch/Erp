import type { ReactNode } from "react";
import { getDb } from "@/db/client";
import { logoutAction } from "@/modules/auth/actions";
import { hasPermission } from "@/modules/auth/permissions";
import type { SessionUser } from "@/modules/auth/service";
import { getInboxCount } from "@/modules/notifications/service";
import { NavLinks, type NavItem } from "./nav-links";

export async function AppShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const inboxCount = await getInboxCount(await getDb(), user).catch(() => 0);
  const items: NavItem[] = [
    { href: "/", label: "داشبورد" },
    { href: "/notifications", label: "اعلان‌ها", badge: inboxCount },
  ];
  if (hasPermission(user.permissions, "customers.view")) {
    items.push({ href: "/customers", label: "مشتریان" });
    items.push({ href: "/messages", label: "پیام‌های مشتری" });
  }
  if (hasPermission(user.permissions, "catalog.view")) {
    items.push({ href: "/catalog", label: "کالاها و قیمت‌ها" });
  }
  if (hasPermission(user.permissions, "quotes.view")) {
    items.push({ href: "/quotes", label: "پیش‌فاکتورها" });
  }
  if (hasPermission(user.permissions, "orders.view")) {
    items.push({ href: "/orders", label: "سفارش‌ها" });
  }
  if (hasPermission(user.permissions, "jobs.update_status")) {
    items.push({ href: "/jobs", label: "کارهای من" });
  }
  if (hasPermission(user.permissions, "prepress.approve")) {
    items.push({ href: "/files/pending", label: "تأیید نمونه‌ها" });
  }
  if (hasPermission(user.permissions, "production.view")) {
    items.push({ href: "/production", label: "تولید و زمان‌بندی" });
    items.push({ href: "/production/plan", label: "برنامه‌ریزی هفته" });
  }
  if (hasPermission(user.permissions, "production.update_own_stage")) {
    items.push({ href: "/production/my", label: "ثبت تولید من" });
  }
  if (hasPermission(user.permissions, "inventory.view")) {
    items.push({ href: "/inventory", label: "انبار" });
  } else if (hasPermission(user.permissions, "inventory.issue")) {
    items.push({ href: "/inventory/new", label: "ثبت خروج انبار" });
  }
  if (
    hasPermission(user.permissions, "purchasing.view") ||
    hasPermission(user.permissions, "purchasing.receive")
  ) {
    items.push({ href: "/purchasing", label: "خرید و تأمین‌کنندگان" });
  }
  if (
    hasPermission(user.permissions, "invoicing.view") ||
    hasPermission(user.permissions, "payments.receive")
  ) {
    items.push({ href: "/invoicing", label: "صورت‌حساب‌ها" });
    items.push({ href: "/payments", label: "پرداخت‌ها" });
  }
  if (hasPermission(user.permissions, "employees.view")) {
    items.push({ href: "/employees", label: "کارمندان" });
  }
  if (
    hasPermission(user.permissions, "employees.view") ||
    hasPermission(user.permissions, "attendance.record")
  ) {
    items.push({ href: "/attendance", label: "حضور و شیفت" });
  }
  if (hasPermission(user.permissions, "reports.view")) {
    items.push({ href: "/reports", label: "گزارش‌ها" });
  }
  if (hasPermission(user.permissions, "users.view")) {
    items.push({ href: "/users", label: "کاربران" });
  }
  if (hasPermission(user.permissions, "roles.view")) {
    items.push({ href: "/roles", label: "نقش‌ها و دسترسی‌ها" });
  }
  if (hasPermission(user.permissions, "quotes.manage")) {
    items.push({ href: "/settings", label: "تنظیمات" });
  }
  items.push({ href: "/account", label: "حساب من" });

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">
            چ
          </span>
          <div>
            <strong>چاپخانه</strong>
            <span>سامانه مدیریت</span>
          </div>
        </div>

        <NavLinks items={items} />

        <div className="sidebar-user">
          <div className="user-name">{user.fullName}</div>
          <div className="user-role">{user.roleName}</div>
          <form action={logoutAction}>
            <button type="submit" className="btn btn-ghost btn-block">
              خروج
            </button>
          </form>
        </div>
      </aside>

      <main className="content">{children}</main>
    </div>
  );
}
