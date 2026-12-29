import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { unitLabel } from "@/modules/catalog/validation";
import { InventoryNav } from "@/modules/inventory/components/inventory-nav";
import { ApplyStockCountButton } from "@/modules/inventory/components/apply-stock-count-button";
import { StockCountEntryForm } from "@/modules/inventory/components/stock-count-entry-form";
import { getStockCount, stockCountStatusLabel } from "@/modules/inventory/service";

export const metadata: Metadata = { title: "برگه انبارگردانی" };

const numberFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });

function signedNumber(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${numberFormatter.format(Math.abs(value))}`;
}

export default async function StockCountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ code?: string }>;
}) {
  const { id } = await params;
  const { code } = await searchParams;
  const actor = await requirePermission("inventory.view");
  const canManage = hasPermission(actor.permissions, "inventory.manage");
  const db = await getDb();
  const count = await getStockCount(db, id);
  if (!count) notFound();

  const codeFilter = (code ?? "").trim();
  const lines = codeFilter
    ? count.lines.filter((line) => line.code.toLowerCase() === codeFilter.toLowerCase())
    : count.lines;
  const editable = count.status === "draft" && canManage;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">انبارگردانی {count.warehouseName}</h1>
          <p className="muted">
            تاریخ شمارش {formatJalaliDate(count.countedOn)} · ثبت‌کننده {count.createdByName ?? "—"} ·{" "}
            {formatDateTime(count.createdAt)}
          </p>
        </div>
        <div className="quick-links">
          <span className={count.status === "applied" ? "badge badge-green" : "badge badge-warning"}>
            {stockCountStatusLabel(count.status)}
          </span>
          <Link className="btn btn-secondary" href="/inventory/counts">
            همه انبارگردانی‌ها
          </Link>
          <Link className="btn btn-secondary" href={`/inventory/counts/${count.id}/labels`}>
            چاپ برچسب QR کالاها
          </Link>
        </div>
      </header>

      <InventoryNav active="counts" />

      {count.note && <p className="alert alert-info">یادداشت: {count.note}</p>}

      {count.status === "applied" && count.appliedAt && (
        <p className="alert alert-success" role="status">
          این انبارگردانی در {formatDateTime(count.appliedAt)} اعمال شد و دیگر قابل تغییر نیست.
          {canManage && " گردش‌های اصلاح در «گردش‌های انبار» ثبت شده‌اند."}
        </p>
      )}

      {codeFilter && (
        <div className="alert alert-info" role="status">
          <div className="quick-links">
            <span>
              نمایش فقط کالای کد <code dir="ltr">{codeFilter}</code>
            </span>
            <Link className="btn btn-secondary btn-small" href={`/inventory/counts/${count.id}`}>
              نمایش همه کالاها
            </Link>
          </div>
        </div>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">برگه شمارش</h2>
          <span className="muted small">
            {toPersianDigits(count.countedCount)} از {toPersianDigits(count.itemCount)} کالا شمارش شده
          </span>
        </div>

        {lines.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">
              {codeFilter ? "کالایی با این کد در این انبارگردانی نیست." : "این انبارگردانی کالایی ندارد."}
            </p>
            {codeFilter && (
              <Link className="btn btn-secondary" href={`/inventory/counts/${count.id}`}>
                نمایش همه کالاها
              </Link>
            )}
          </div>
        ) : editable ? (
          <StockCountEntryForm
            countId={count.id}
            lines={lines.map((line) => ({
              itemId: line.itemId,
              code: line.code,
              name: line.name,
              unit: unitLabel(line.unit),
              systemQuantity: line.systemQuantity,
              countedQuantity: line.countedQuantity,
            }))}
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>کالا</th>
                  <th>واحد</th>
                  <th>موجودی سیستم هنگام شروع</th>
                  <th>مقدار شمارش‌شده</th>
                  <th>اختلاف</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => {
                  const diff =
                    line.countedQuantity === null
                      ? null
                      : Math.round((line.countedQuantity - line.systemQuantity) * 1000) / 1000;
                  return (
                    <tr key={line.itemId} className={line.countedQuantity === null ? undefined : "inactive-row"}>
                      <td className="code-cell">{line.code}</td>
                      <td>
                        <span className="line-desc">{line.name}</span>
                      </td>
                      <td>{unitLabel(line.unit)}</td>
                      <td>{numberFormatter.format(line.systemQuantity)}</td>
                      <td>
                        {line.countedQuantity === null
                          ? "شمارش نشده"
                          : numberFormatter.format(line.countedQuantity)}
                      </td>
                      <td>
                        {diff === null ? (
                          "—"
                        ) : diff === 0 ? (
                          <span className="badge badge-green">بی‌اختلاف</span>
                        ) : (
                          <span className={diff > 0 ? "badge badge-blue" : "badge badge-red"}>
                            {signedNumber(diff)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!editable && count.status === "draft" && (
          <p className="muted small">
            این انبارگردانی پیش‌نویس است؛ ویرایش آن به دسترسی مدیریت انبار نیاز دارد.
          </p>
        )}
      </section>

      {editable && (
        <section className="card">
          <h2 className="card-title">اعمال انبارگردانی</h2>
          <p className="muted small">
            پس از اعمال، برای هر کالایی که مقدار شمارش‌شده‌اش با موجودی فعلی انبار فرق دارد یک گردش
            «اصلاح» با تاریخ {formatJalaliDate(count.countedOn)} ثبت می‌شود. اگر موجودی انبار بعد از
            شروع شمارش تغییر کرده باشد، مبنای اصلاح موجودی لحظه‌ی اعمال است. این کار قابل برگشت
            نیست.
          </p>
          <ApplyStockCountButton countId={count.id} />
        </section>
      )}
    </div>
  );
}
