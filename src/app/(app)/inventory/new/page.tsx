import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { TransactionForm } from "@/modules/inventory/components/transaction-form";
import {
  listJobOptions,
  listOrderOptions,
  listTrackedItems,
  listWarehouseOptions,
} from "@/modules/inventory/service";
import { MANUAL_TRANSACTION_TYPES } from "@/modules/inventory/status";

export const metadata: Metadata = { title: "ثبت گردش انبار" };

export default async function NewTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ warehouse?: string; order?: string; job?: string }>;
}) {
  const actor = await requireUser();
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const canIssue = hasPermission(actor.permissions, "inventory.issue");
  if (!canManage && !canIssue) redirect("/?denied=1");

  const sp = await searchParams;
  const db = await getDb();
  const [items, warehouses, orders, jobs] = await Promise.all([
    listTrackedItems(db),
    listWarehouseOptions(db),
    listOrderOptions(db),
    listJobOptions(db),
  ]);

  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const defaultWarehouseId =
    activeWarehouses.find((warehouse) => warehouse.id === sp.warehouse)?.id ??
    activeWarehouses[0]?.id ??
    "";

  const allowedTypes = canManage ? [...MANUAL_TRANSACTION_TYPES] : ["out"];

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ثبت گردش انبار</h1>
          <p className="muted">
            {canManage
              ? "ورود (خرید)، خروج (مصرف)، برگشت به انبار یا اصلاح موجودی را ثبت کنید."
              : "شما فقط می‌توانید خروج مواد از انبار را ثبت کنید."}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/inventory">
            موجودی
          </Link>
          <Link className="btn btn-secondary" href="/inventory/transactions">
            گردش‌ها
          </Link>
        </div>
      </header>

      <InventoryNav active="stock" />

      {items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز کالای انبارداری‌شده‌ای ندارید.</p>
          <p className="muted">
            اول در فهرست کالاها، گزینه «انبارداری دارد» را برای کالاهای موردنظر روشن کنید.
          </p>
          <div className="quick-links">
            <Link className="btn btn-primary" href="/catalog">
              رفتن به کالاها
            </Link>
          </div>
        </section>
      ) : activeWarehouses.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">انبار فعالی وجود ندارد.</p>
          <p className="muted">اول یک انبار را فعال کنید.</p>
          <div className="quick-links">
            <Link className="btn btn-primary" href="/inventory/warehouses">
              انبارها
            </Link>
          </div>
        </section>
      ) : (
        <section className="card">
          <TransactionForm
            allowedTypes={allowedTypes}
            items={items}
            warehouses={warehouses}
            orders={orders}
            jobs={jobs}
            defaultWarehouseId={defaultWarehouseId}
            defaultOrderId={sp.order ?? ""}
            defaultJobId={sp.job ?? ""}
            today={todayIsoDate()}
          />
          <p className="muted small">
            چند سطر را با هم می‌خواهید ثبت کنید؟{" "}
            <Link className="link" href="/inventory/new/batch">
              ثبت چند گردش در یک صفحه
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}
