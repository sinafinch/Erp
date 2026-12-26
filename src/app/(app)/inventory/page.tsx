import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatNumber, formatPrice } from "@/modules/catalog/format";
import { unitLabel } from "@/modules/catalog/validation";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { formatQuantity } from "@/modules/inventory/format";
import { listStock, listWarehouses } from "@/modules/inventory/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "انبار و موجودی" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const actor = await requirePermission("inventory.view");
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const canIssue = canManage || hasPermission(actor.permissions, "inventory.issue");
  const sp = await searchParams;

  const q = pick(sp, "q").trim();
  const warehouseId = pick(sp, "warehouse").trim();
  const lowOnly = pick(sp, "low") === "1";
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const [result, warehouses, currency] = await Promise.all([
    listStock(db, { q, warehouseId: warehouseId || undefined, lowOnly, page, pageSize: 10 }),
    listWarehouses(db, { includeInactive: true }),
    getCurrency(db),
  ]);

  const money = currencyLabel(currency);
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === warehouseId) ?? null;
  const hasFilter = Boolean(q || warehouseId || lowOnly);

  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (warehouseId) params.set("warehouse", warehouseId);
    if (lowOnly) params.set("low", "1");
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/inventory?${query}` : "/inventory";
  };

  const csvHref = warehouseId
    ? `/api/inventory/export/stock?warehouse=${warehouseId}`
    : "/api/inventory/export/stock";

  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.page * result.pageSize, result.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">انبار و موجودی</h1>
          <p className="muted">
            موجودی هر کالای انبارداری، از جمع گردش‌های انبار حساب می‌شود.
            {selectedWarehouse ? ` موجودی نمایش‌داده‌شده در انبار «${selectedWarehouse.name}» است.` : ""}
          </p>
        </div>
        <div className="quick-links">
          <a className="btn btn-secondary" href={csvHref} download>
            خروجی CSV موجودی
          </a>
          {canIssue && (
            <Link className="btn btn-primary" href="/inventory/new">
              ثبت گردش
            </Link>
          )}
        </div>
      </header>

      <InventoryNav active="stock" />

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">کالاهای انبارداری‌شده</span>
          <strong className="stat-value">{toPersianDigits(result.trackedCount)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">زیر حداقل موجودی (کمبود)</span>
          <strong className={result.lowCount > 0 ? "stat-value stat-danger" : "stat-value"}>
            {toPersianDigits(result.lowCount)}
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">ارزش کل موجودی</span>
          <strong className="stat-value">
            {formatNumber(result.totalValue)}{" "}
            <span className="stat-unit">{money}</span>
          </strong>
        </div>
        <div className="card stat">
          <span className="stat-label">انبارهای فعال</span>
          <strong className="stat-value">{toPersianDigits(warehouses.filter((warehouse) => warehouse.isActive).length)}</strong>
        </div>
      </div>

      <form method="get" action="/inventory" className="card filters">
        <label className="field">
          <span>جستجو (نام یا کد کالا)</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="مثلاً کاغذ تحریر یا ITM-0001"
          />
        </label>
        <label className="field">
          <span>انبار</span>
          <select className="input" name="warehouse" defaultValue={warehouseId}>
            <option value="">همه انبارها</option>
            {warehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {warehouse.name}
                {warehouse.isActive ? "" : " (غیرفعال)"}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>نمایش</span>
          <select className="input" name="low" defaultValue={lowOnly ? "1" : ""}>
            <option value="">همه کالاها</option>
            <option value="1">فقط کمبود</option>
          </select>
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            اعمال فیلتر
          </button>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/inventory">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.trackedCount === 0 && !hasFilter ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز کالای انبارداری‌شده‌ای ندارید.</p>
          <p className="muted">
            در فهرست کالاها، کالا را ویرایش کنید و گزینه «انبارداری دارد» را روشن کنید؛ بعد از آن
            موجودی‌اش اینجا نمایش داده می‌شود.
          </p>
          <div className="quick-links">
            <Link className="btn btn-primary" href="/catalog">
              رفتن به کالاها
            </Link>
          </div>
        </section>
      ) : result.rows.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">کالایی با این فیلترها پیدا نشد.</p>
          <p className="muted">عبارت جستجو یا فیلترها را عوض کنید.</p>
          <div className="quick-links">
            <Link className="btn btn-secondary" href="/inventory">
              پاک کردن فیلترها
            </Link>
          </div>
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table stock-table">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>نام کالا</th>
                  <th>واحد</th>
                  <th>{selectedWarehouse ? `موجودی در ${selectedWarehouse.name}` : "موجودی کل"}</th>
                  <th>حداقل موجودی</th>
                  <th>وضعیت</th>
                  <th>ارزش موجودی</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.itemId} className={row.isLow ? "low-row" : undefined}>
                    <td className="code-cell">{row.code}</td>
                    <td>
                      <Link className="link" href={`/inventory/items/${row.itemId}`}>
                        {row.name}
                      </Link>
                      <span className="item-sub">{row.categoryName}</span>
                    </td>
                    <td>{unitLabel(row.unit)}</td>
                    <td className="qty-num">
                      <strong>{formatQuantity(row.stock)}</strong> {unitLabel(row.unit)}
                      {selectedWarehouse && row.totalStock !== row.stock && (
                        <span className="item-sub">کل: {formatQuantity(row.totalStock)}</span>
                      )}
                    </td>
                    <td className="qty-num">
                      {row.minStock !== null ? formatQuantity(row.minStock) : <span className="muted">—</span>}
                    </td>
                    <td>
                      {row.isLow ? (
                        <span className="badge badge-red">کمبود</span>
                      ) : (
                        <span className="badge badge-green">عادی</span>
                      )}
                    </td>
                    <td className="price-num">{formatPrice(row.value, money)}</td>
                    <td>
                      <Link className="btn btn-secondary btn-small" href={`/inventory/items/${row.itemId}`}>
                        گردش‌ها
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            ارزش کل این فهرست: {formatPrice(result.totalValue, money)} · {toPersianDigits(result.lowCount)}{" "}
            کالا زیر حداقل موجودی است. کالاهایی که «انبارداری» ندارند در این فهرست نیستند.
          </p>
        </section>
      )}

      {result.rows.length > 0 && (
        <nav className="pagination" aria-label="صفحه‌بندی">
          {result.page > 1 ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(result.page - 1)}>
              صفحه قبل
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه قبل</span>
          )}
          <span className="muted small">
            نمایش {toPersianDigits(from)} تا {toPersianDigits(to)} از {toPersianDigits(result.total)} · صفحه{" "}
            {toPersianDigits(result.page)} از {toPersianDigits(result.totalPages)}
          </span>
          {result.page < result.totalPages ? (
            <Link className="btn btn-secondary btn-small" href={pageHref(result.page + 1)}>
              صفحه بعد
            </Link>
          ) : (
            <span className="btn btn-secondary btn-small disabled">صفحه بعد</span>
          )}
        </nav>
      )}
    </div>
  );
}
