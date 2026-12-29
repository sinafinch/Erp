import { and, count, eq, isNull, notInArray, or } from "drizzle-orm";
import type { Db } from "../../db/client";
import { toPersianDigits } from "../../lib/format";
import { hasPermission, type PermissionKey } from "../auth/permissions";
import { leaveRequests } from "../employees/schema";
import { getAwaitingProofCount } from "../files/service";
import { getInvoicingStats } from "../invoicing/service";
import { listStock } from "../inventory/service";
import { jobs, orders } from "../orders/schema";
import { listMyWorkStages } from "../production/service";
import { jobStages } from "../production/schema";
import { getPurchaseStats } from "../purchasing/service";
import { quotes } from "../quotes/schema";

export type InboxUser = { id: string; fullName: string; permissions: readonly string[] };

export type InboxSeverity = "danger" | "warning" | "info";

export type InboxNotification = {
  key: string;
  title: string;
  detail: string;
  count: number;
  href: string;
  severity: InboxSeverity;
};

const SEVERITY_ORDER: Record<InboxSeverity, number> = { danger: 0, warning: 1, info: 2 };

/**
 * The inbox of a user: things that need attention now, built from the data of
 * the modules the user is allowed to see. Nothing is stored; every call reads
 * the current state, so an item disappears when the work is done.
 */
export async function getInbox(
  db: Db,
  user: InboxUser,
  now: Date = new Date(),
): Promise<InboxNotification[]> {
  const can = (permission: PermissionKey) => hasPermission(user.permissions, permission);
  const fmt = (value: number) => toPersianDigits(value);
  const items: InboxNotification[] = [];

  if (can("production.update_own_stage")) {
    const work = await listMyWorkStages(db, user.id, now);
    const overdue = work.overdue.filter((stage) => !stage.blockedByPrevious).length;
    const readyToday = work.today.filter(
      (stage) => !stage.blockedByPrevious && stage.status !== "in_progress",
    ).length;
    if (overdue > 0) {
      items.push({
        key: "my-stages-overdue",
        title: "مرحله‌های من عقب افتاده",
        detail: `${fmt(overdue)} مرحله‌ی تو از زمان برنامه‌ریزی‌شده گذشته و آماده‌ی شروع است.`,
        count: overdue,
        href: "/production/my",
        severity: "danger",
      });
    }
    if (readyToday > 0) {
      items.push({
        key: "my-stages-today",
        title: "مرحله‌های من امروز",
        detail: `${fmt(readyToday)} مرحله‌ی تو امروز آماده‌ی شروع است.`,
        count: readyToday,
        href: "/production/my",
        severity: "warning",
      });
    }
  }

  if (can("prepress.approve")) {
    const awaiting = await getAwaitingProofCount(db);
    if (awaiting > 0) {
      items.push({
        key: "proof-awaiting",
        title: "نمونه‌های در انتظار پاسخ مشتری",
        detail: `${fmt(awaiting)} نمونه فرستاده شده و منتظر پاسخ مشتری است.`,
        count: awaiting,
        href: "/files/pending",
        severity: "warning",
      });
    }
  }

  if (can("production.manage")) {
    const [row] = await db
      .select({ n: count() })
      .from(jobStages)
      .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
      .innerJoin(orders, eq(jobs.orderId, orders.id))
      .where(
        and(
          eq(jobStages.status, "pending"),
          or(isNull(jobStages.plannedStart), isNull(jobStages.plannedEnd)),
          notInArray(jobs.status, ["delivered", "cancelled"]),
          notInArray(orders.status, ["cancelled", "delivered"]),
        ),
      );
    const unscheduled = Number(row?.n ?? 0);
    if (unscheduled > 0) {
      items.push({
        key: "production-unscheduled",
        title: "مراحل بدون زمان‌بندی",
        detail: `${fmt(unscheduled)} مرحله‌ی باز هنوز زمان برنامه‌ریزی‌شده ندارد.`,
        count: unscheduled,
        href: "/production/plan",
        severity: "info",
      });
    }
  }

  if (can("quotes.view")) {
    const [row] = await db
      .select({ n: count() })
      .from(quotes)
      .where(eq(quotes.status, "sent"));
    const sent = Number(row?.n ?? 0);
    if (sent > 0) {
      items.push({
        key: "quotes-awaiting",
        title: "پیش‌فاکتورهای در انتظار تأیید",
        detail: `${fmt(sent)} پیش‌فاکتور برای مشتری فرستاده شده و منتظر پاسخ است.`,
        count: sent,
        href: "/quotes?status=sent",
        severity: "info",
      });
    }
  }

  if (can("invoicing.view")) {
    const stats = await getInvoicingStats(db);
    if (stats.overdueCount > 0) {
      items.push({
        key: "invoices-overdue",
        title: "صورت‌حساب‌های سرسید گذشته",
        detail: `${fmt(stats.overdueCount)} صورت‌حساب از سرسید گذشته و پرداخت نشده است.`,
        count: stats.overdueCount,
        href: "/invoicing",
        severity: "danger",
      });
    }
  }

  if (can("purchasing.view")) {
    const stats = await getPurchaseStats(db);
    if (stats.awaitingGoods > 0) {
      items.push({
        key: "purchase-awaiting",
        title: "فاکتورهای خرید منتظر کالا",
        detail: `${fmt(stats.awaitingGoods)} سفارش خرید هنوز دریافت نشده است.`,
        count: stats.awaitingGoods,
        href: "/purchasing",
        severity: "warning",
      });
    }
  }

  if (can("employees.view") || can("employees.manage")) {
    const [row] = await db
      .select({ n: count() })
      .from(leaveRequests)
      .where(eq(leaveRequests.status, "pending"));
    const pending = Number(row?.n ?? 0);
    if (pending > 0) {
      items.push({
        key: "leaves-pending",
        title: "مرخصی‌های در انتظار تصمیم",
        detail: `${fmt(pending)} درخواست مرخصی منتظر تأیید یا رد است.`,
        count: pending,
        href: "/attendance/leaves",
        severity: "warning",
      });
    }
  }

  if (can("inventory.view")) {
    const low = await listStock(db, { lowOnly: true, page: 1, pageSize: 1 });
    if (low.total > 0) {
      items.push({
        key: "inventory-low",
        title: "کالاهای زیر حداقل موجودی",
        detail: `${fmt(low.total)} کالای انبارداری‌شده زیر حداقل موجودی است.`,
        count: low.total,
        href: "/inventory?low=1",
        severity: "warning",
      });
    }
  }

  return items.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.count - a.count,
  );
}

/** Number of notifications waiting for the user (for the badge of the menu). */
export async function getInboxCount(db: Db, user: InboxUser, now: Date = new Date()): Promise<number> {
  const items = await getInbox(db, user, now);
  return items.length;
}
