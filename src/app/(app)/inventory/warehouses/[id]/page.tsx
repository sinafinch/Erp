import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { WarehouseForm } from "@/modules/inventory/components/warehouse-form";
import { getWarehouse } from "@/modules/inventory/service";

export const metadata: Metadata = { title: "ویرایش انبار" };

export default async function EditWarehousePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("inventory.manage");
  const { id } = await params;
  const db = await getDb();
  const warehouse = await getWarehouse(db, id);
  if (!warehouse) notFound();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">ویرایش انبار: {warehouse.name}</h1>
            <span className={warehouse.isActive ? "badge badge-green" : "badge badge-gray"}>
              {warehouse.isActive ? "فعال" : "غیرفعال"}
            </span>
          </div>
          <p className="muted">نام و توضیح انبار را عوض کنید.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/inventory/warehouses">
            بازگشت
          </Link>
          <Link className="btn btn-secondary" href={`/inventory/transactions?warehouse=${warehouse.id}`}>
            گردش‌های این انبار
          </Link>
        </div>
      </header>

      <InventoryNav active="warehouses" />

      <section className="card card-narrow">
        <WarehouseForm
          mode="edit"
          warehouseId={warehouse.id}
          defaultName={warehouse.name}
          defaultDescription={warehouse.description ?? ""}
        />
      </section>
    </div>
  );
}
