import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { TransactionForm } from "@/modules/inventory/components/transaction-form";
import { TransactionsTable } from "@/modules/inventory/components/transactions-table";
import { formatQuantity } from "@/modules/inventory/format";
import {
  getItemStockDetail,
  listJobOptions,
  listOrderOptions,
  listWarehouseOptions,
} from "@/modules/inventory/service";
import { MANUAL_TRANSACTION_TYPES } from "@/modules/inventory/status";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "موجودی و گردش‌های کالا" };

export default async function InventoryItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const actor = await requirePermission("inventory.view");
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const canIssue = hasPermission(actor.permissions, "inventory.issue");
  const { id } = await params;
  const { created } = await searchParams;

  const db = await getDb();
  const detail = await getItemStockDetail(db, id);
  if (!detail) notFound();

  const money = currencyLabel(await getCurrency(db));
  const allowedTypes = canManage
    ? [...MANUAL_TRANSACTION_TYPES]
    : canIssue
      ? ["out"]
      : [];
  const defaultWarehouseId =
    detail.warehouses.find((warehouse) => warehouse.isActive)?.warehouseId ?? "";

  let formData: {
    warehouses: Array<{ id: string; name: string; isActive: boolean }>;
    orders: Array<{ id: string; label: string }>;
    jobs: Array<{ id: string; orderId: string; label: string }>;
  } | null = null;
  if (allowedTypes.length > 0 && detail.trackInventory) {
    const [warehouseList, orders, jobs] = await Promise.all([
      listWarehouseOptions(db),
      listOrderOptions(db),
      listJobOptions(db),
    ]);
    formData = { warehouses: warehouseList, orders, jobs };
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">{detail.name}</h1>
            {detail.trackInventory ? (
              detail.isLow ? (
                <span className="badge badge-red">کمبود</span>
              ) : (
                <span className="badge badge-green">موجودی عادی</span>
              )
            ) : (
              <span className="badge badge-gray">بدون انبارداری</span>
            )}
          </div>
          <p className="muted">
            کد <span dir="ltr">{detail.code}</span> · {detail.categoryName} · {unitLabel(detail.unit)}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/inventory">
            بازگشت به موجودی
          </Link>
          {hasPermission(actor.permissions, "catalog.view") && (
            <Link className="btn btn-secondary" href={`/catalog/${detail.itemId}`}>
              صفحه کالا
            </Link>
          )}
        </div>
      </header>

      <InventoryNav active="stock" />

      {created && (
        <p className="alert alert-success" role="status">
          گردش انبار ثبت شد.
        </p>
      )}

      {!detail.trackInventory && (
        <p className="alert alert-warning" role="status">
          این کالا انبارداری ندارد. برای ثبت موجودی و گردش، در ویرایش کالا گزینه «انبارداری دارد» را
          روشن کنید.
        </p>
      )}

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">موجودی کل</span>
          <strong className="stat-value">
            {formatQuantity(detail.totalStock)}{" "}
            <span className="stat-unit">{unitLabel(detail.unit)}</span>
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">حداقل موجودی</span>
          <strong className="stat-value">
            {detail.minStock !== null ? (
              <>
                {formatQuantity(detail.minStock)}{" "}
                <span className="stat-unit">{unitLabel(detail.unit)}</span>
              </>
            ) : (
              "—"
            )}
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">ارزش موجودی (قیمت پایه)</span>
          <strong className="stat-value">{formatPrice(detail.value, money)}</strong>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">موجودی در هر انبار</h2>
          <span className="muted small">موجودی = جمع گردش‌های همان انبار</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>انبار</th>
                <th>موجودی</th>
                <th>وضعیت انبار</th>
              </tr>
            </thead>
            <tbody>
              {detail.warehouses.map((warehouse) => (
                <tr key={warehouse.warehouseId} className={warehouse.isActive ? undefined : "inactive-row"}>
                  <td>
                    {canManage ? (
                      <Link className="link" href={`/inventory/transactions?warehouse=${warehouse.warehouseId}`}>
                        {warehouse.warehouseName}
                      </Link>
                    ) : (
                      warehouse.warehouseName
                    )}
                  </td>
                  <td className="qty-num">
                    <strong>{formatQuantity(warehouse.quantity)}</strong> {unitLabel(detail.unit)}
                  </td>
                  <td>
                    <span className={warehouse.isActive ? "badge badge-green" : "badge badge-gray"}>
                      {warehouse.isActive ? "فعال" : "غیرفعال"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {detail.trackInventory && formData && allowedTypes.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">ثبت گردش جدید</h2>
            <span className="muted small">
              {canManage
                ? "ورود، خروج، برگشت و اصلاح موجودی"
                : "شما فقط می‌توانید خروج مواد را ثبت کنید."}
            </span>
          </div>
          <TransactionForm
            allowedTypes={allowedTypes}
            items={[]}
            warehouses={formData.warehouses}
            orders={formData.orders}
            jobs={formData.jobs}
            fixedItemId={detail.itemId}
            defaultWarehouseId={defaultWarehouseId}
            today={todayIsoDate()}
          />
        </section>
      )}

      <section className="card table-card">
        <div className="card-head">
          <h2 className="card-title">گردش‌های این کالا</h2>
          <span className="muted small">
            {detail.transactions.length > 0 ? "جدیدترین در بالا" : ""}
            {detail.transactions.length > 0 && (
              <>
                {" · "}
                <Link className="link" href={`/inventory/transactions`}>
                  همه گردش‌ها
                </Link>
              </>
            )}
          </span>
        </div>
        {detail.transactions.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            هنوز گردشی برای این کالا ثبت نشده است.
          </p>
        ) : (
          <TransactionsTable rows={detail.transactions} canManage={canManage} hideItem />
        )}
      </section>
    </div>
  );
}
