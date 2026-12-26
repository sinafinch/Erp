import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { WarehouseForm } from "@/modules/inventory/components/warehouse-form";
import { WarehouseToggleButton } from "@/modules/inventory/components/warehouse-toggle-button";
import { listWarehouses } from "@/modules/inventory/service";

export const metadata: Metadata = { title: "انبارها" };

export default async function WarehousesPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; updated?: string }>;
}) {
  const actor = await requirePermission("inventory.view");
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const { created, updated } = await searchParams;

  const db = await getDb();
  const warehouses = await listWarehouses(db, { includeInactive: true });

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">انبارها</h1>
          <p className="muted">موجودی هر کالا در هر انبار جدا نگه داشته می‌شود.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/inventory">
            موجودی
          </Link>
          <Link className="btn btn-secondary" href="/inventory/transactions">
            گردش‌های انبار
          </Link>
        </div>
      </header>

      <InventoryNav active="warehouses" />

      {created && (
        <p className="alert alert-success" role="status">
          انبار ساخته شد.
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          انبار ذخیره شد.
        </p>
      )}

      {warehouses.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز انباری ثبت نشده است.</p>
          <p className="muted">اولین انبار را از فرم پایین اضافه کنید.</p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>نام انبار</th>
                  <th>توضیحات</th>
                  <th>وضعیت</th>
                  <th>کالاهای دارای گردش</th>
                  <th>گردش‌ها</th>
                  {canManage && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {warehouses.map((warehouse) => (
                  <tr key={warehouse.id} className={warehouse.isActive ? undefined : "inactive-row"}>
                    <td>
                      <Link className="link" href={`/inventory/transactions?warehouse=${warehouse.id}`}>
                        {warehouse.name}
                      </Link>
                    </td>
                    <td>{warehouse.description ?? <span className="muted">—</span>}</td>
                    <td>
                      <span className={warehouse.isActive ? "badge badge-green" : "badge badge-gray"}>
                        {warehouse.isActive ? "فعال" : "غیرفعال"}
                      </span>
                    </td>
                    <td>{toPersianDigits(warehouse.itemCount)}</td>
                    <td>{toPersianDigits(warehouse.transactionCount)}</td>
                    {canManage && (
                      <td>
                        <div className="row-buttons">
                          <Link
                            className="btn btn-secondary btn-small"
                            href={`/inventory/warehouses/${warehouse.id}`}
                          >
                            ویرایش
                          </Link>
                          <WarehouseToggleButton warehouseId={warehouse.id} isActive={warehouse.isActive} />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            انبارها حذف نمی‌شوند؛ اگر انباری کنار گذاشته شد، غیرفعالش کنید تا در ثبت گردش جدید بیرون
            برود. موجودی و گردش‌های قبلی‌اش می‌مانند.
          </p>
        </section>
      )}

      {canManage ? (
        <section className="card">
          <h2 className="card-title">انبار جدید</h2>
          <WarehouseForm mode="create" />
        </section>
      ) : (
        <p className="muted small">ساختن و تغییر انبارها به دسترسی مدیریت انبار نیاز دارد.</p>
      )}
    </div>
  );
}
