import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { TransactionsTable } from "@/modules/inventory/components/transactions-table";
import { listTransactions, listWarehouses } from "@/modules/inventory/service";
import { MANUAL_TRANSACTION_TYPES, TRANSACTION_TYPES } from "@/modules/inventory/status";

export const metadata: Metadata = { title: "گردش‌های انبار" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

export default async function InventoryTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const actor = await requirePermission("inventory.view");
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const canIssue = canManage || hasPermission(actor.permissions, "inventory.issue");
  const sp = await searchParams;

  const warehouseId = pick(sp, "warehouse").trim();
  const type = pick(sp, "type").trim();
  const page = Math.max(1, Number.parseInt(pick(sp, "page"), 10) || 1);

  const db = await getDb();
  const [result, warehouses] = await Promise.all([
    listTransactions(db, { warehouseId: warehouseId || undefined, type: type || undefined, page, pageSize: 20 }),
    listWarehouses(db, { includeInactive: true }),
  ]);

  const hasFilter = Boolean(warehouseId || type);
  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (warehouseId) params.set("warehouse", warehouseId);
    if (type) params.set("type", type);
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `/inventory/transactions?${query}` : "/inventory/transactions";
  };
  const csvParams = new URLSearchParams();
  if (warehouseId) csvParams.set("warehouse", warehouseId);
  if (type) csvParams.set("type", type);
  const csvQuery = csvParams.toString();
  const csvHref = csvQuery
    ? `/api/inventory/export/transactions?${csvQuery}`
    : "/api/inventory/export/transactions";

  const from = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.page * result.pageSize, result.total);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">گردش‌های انبار</h1>
          <p className="muted">
            هر ورود، خروج، برگشت و اصلاح موجودی اینجا ثبت می‌شود. گردش‌ها حذف نمی‌شوند؛ اگر اشتباه شد،
            گردش معکوس ثبت کنید.
          </p>
        </div>
        <div className="quick-links">
          <a className="btn btn-secondary" href={csvHref} download>
            خروجی CSV گردش‌ها
          </a>
          {canIssue && (
            <Link className="btn btn-primary" href="/inventory/new">
              ثبت گردش
            </Link>
          )}
        </div>
      </header>

      <InventoryNav active="transactions" />

      <form method="get" action="/inventory/transactions" className="card filters">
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
          <span>نوع گردش</span>
          <select className="input" name="type" defaultValue={type}>
            <option value="">همه نوع‌ها</option>
            {TRANSACTION_TYPES.filter(
              (item) => item.key === "reversal" || MANUAL_TRANSACTION_TYPES.includes(item.key),
            ).map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            اعمال فیلتر
          </button>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/inventory/transactions">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.rows.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {hasFilter ? "گردشی با این فیلترها پیدا نشد." : "هنوز گردشی در انبار ثبت نشده است."}
          </p>
          <p className="muted">
            {hasFilter
              ? "فیلترها را عوض کنید."
              : "اولین ورود کالا یا خروج مواد را ثبت کنید تا اینجا نمایش داده شود."}
          </p>
          <div className="quick-links">
            {hasFilter && (
              <Link className="btn btn-secondary" href="/inventory/transactions">
                پاک کردن فیلترها
              </Link>
            )}
            {!hasFilter && canIssue && (
              <Link className="btn btn-primary" href="/inventory/new">
                ثبت گردش
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section className="card table-card">
          <TransactionsTable rows={result.rows} canManage={canManage} />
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
