import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { todayIsoDate, toPersianDigits } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { BatchTransactionForm } from "@/modules/inventory/components/batch-transaction-form";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { listTrackedItems, listWarehouseOptions } from "@/modules/inventory/service";
import { MANUAL_TRANSACTION_TYPES } from "@/modules/inventory/status";

export const metadata: Metadata = { title: "ثبت چند گردش انبار" };

export default async function BatchTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string }>;
}) {
  const actor = await requireUser();
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const canIssue = hasPermission(actor.permissions, "inventory.issue");
  if (!canManage && !canIssue) redirect("/?denied=1");

  const sp = await searchParams;
  const db = await getDb();
  const [items, warehouses] = await Promise.all([
    listTrackedItems(db),
    listWarehouseOptions(db),
  ]);
  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const allowedTypes = canManage ? [...MANUAL_TRANSACTION_TYPES] : ["out"];
  const done = Number.parseInt(sp.done ?? "", 10) || 0;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ثبت چند گردش انبار</h1>
          <p className="muted">
            چند سطر را در یک صفحه پر کنید؛ همه با هم ثبت می‌شوند. اگر یک سطر ایراد داشته باشد، هیچ
            سطری ذخیره نمی‌شود.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/inventory/new">
            ثبت تک‌گردش
          </Link>
          <Link className="btn btn-secondary" href="/inventory">
            موجودی
          </Link>
        </div>
      </header>

      <InventoryNav active="stock" />

      {done > 0 && (
        <p className="alert alert-success" role="status">
          {toPersianDigits(done)} گردش ثبت شد.
        </p>
      )}

      {items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز کالای انبارداری‌شده‌ای ندارید.</p>
          <Link className="btn btn-primary" href="/catalog">
            رفتن به کالاها
          </Link>
        </section>
      ) : activeWarehouses.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">انبار فعالی وجود ندارد.</p>
          <Link className="btn btn-primary" href="/inventory/warehouses">
            انبارها
          </Link>
        </section>
      ) : (
        <section className="card">
          <BatchTransactionForm
            allowedTypes={allowedTypes}
            items={items}
            warehouses={warehouses}
            today={todayIsoDate()}
          />
        </section>
      )}
    </div>
  );
}
