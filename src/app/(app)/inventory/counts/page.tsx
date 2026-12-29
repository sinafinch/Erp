import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { StockCountForm } from "@/modules/inventory/components/stock-count-form";
import {
  listStockCounts,
  listWarehouseOptions,
  stockCountStatusLabel,
} from "@/modules/inventory/service";

export const metadata: Metadata = { title: "انبارگردانی" };

export default async function StockCountsPage() {
  const actor = await requirePermission("inventory.view");
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const db = await getDb();
  const [counts, warehouses] = await Promise.all([listStockCounts(db), listWarehouseOptions(db)]);
  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">انبارگردانی</h1>
          <p className="muted">
            موجودی واقعی انبار را بشمارید و وارد کنید تا اختلافش با موجودی سیستم به‌صورت گردش
            «اصلاح» ثبت شود. هر انبار در هر لحظه یک انبارگردانی پیش‌نویس دارد.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/inventory">
            موجودی انبار
          </Link>
        </div>
      </header>

      <InventoryNav active="counts" />

      {counts.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز انبارگردانی ثبت نشده است.</p>
          <p className="muted">
            {canManage
              ? "از فرم پایین یک انبارگردانی برای انبار انتخاب‌شده شروع کنید."
              : "برای شروع انبارگردانی به دسترسی مدیریت انبار نیاز است."}
          </p>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>انبار</th>
                  <th>تاریخ شمارش</th>
                  <th>وضعیت</th>
                  <th>کالاها</th>
                  <th>شمارش‌شده</th>
                  <th>ثبت‌کننده</th>
                  <th>ساخته‌شده</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {counts.map((count) => (
                  <tr key={count.id} className={count.status === "applied" ? undefined : "inactive-row"}>
                    <td>
                      <span className="line-desc">{count.warehouseName}</span>
                    </td>
                    <td>{formatJalaliDate(count.countedOn)}</td>
                    <td>
                      <span
                        className={
                          count.status === "applied" ? "badge badge-green" : "badge badge-warning"
                        }
                      >
                        {stockCountStatusLabel(count.status)}
                      </span>
                    </td>
                    <td>{toPersianDigits(count.itemCount)}</td>
                    <td>{toPersianDigits(count.countedCount)}</td>
                    <td>{count.createdByName ?? "—"}</td>
                    <td>{formatDateTime(count.createdAt)}</td>
                    <td>
                      <div className="row-buttons">
                        <Link className="btn btn-secondary btn-small" href={`/inventory/counts/${count.id}`}>
                          {count.status === "draft" && canManage ? "ادامه شمارش" : "مشاهده"}
                        </Link>
                        <Link
                          className="btn btn-secondary btn-small"
                          href={`/inventory/counts/${count.id}/labels`}
                        >
                          برچسب QR
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {canManage ? (
        activeWarehouses.length === 0 ? (
          <p className="alert alert-warning" role="status">
            انبار فعالی وجود ندارد؛ اول یک انبار را فعال کنید.
          </p>
        ) : (
          <section className="card">
            <h2 className="card-title">انبارگردانی جدید</h2>
            <StockCountForm warehouses={activeWarehouses} />
          </section>
        )
      ) : (
        <p className="muted small">شروع و اعمال انبارگردانی به دسترسی مدیریت انبار نیاز دارد.</p>
      )}
    </div>
  );
}
