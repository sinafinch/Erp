import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { StageStatusForm } from "@/modules/production/components/stage-status-form";
import {
  formatDuration,
  formatQuantity,
  formatTimeRange,
  stageStatusBadgeClass,
} from "@/modules/production/format";
import { dateToTehranLocal, toTehranDate } from "@/modules/production/schedule";
import { getStation, listMyWorkStages, type MyWorkStage } from "@/modules/production/service";
import { stageStatusLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "ثبت تولید من" };

type Group = { key: string; title: string; tone?: "red"; items: MyWorkStage[] };

function StageWorkTable({ items, canRecord }: { items: MyWorkStage[]; canRecord: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table schedule-table">
        <thead>
          <tr>
            <th>مرحله و ایستگاه</th>
            <th>کار و سفارش</th>
            <th>مشخصات کار</th>
            <th>زمان</th>
            <th>وضعیت</th>
            <th>ثبت تولید</th>
          </tr>
        </thead>
        <tbody>
          {items.map((stage) => (
            <tr key={stage.id} className={stage.isOverdue ? "overdue-row" : undefined}>
              <td>
                <span className="line-desc">{stage.name}</span>
                <span className="item-sub">{stage.stationName}</span>
              </td>
              <td>
                <Link className="line-desc link" href={`/jobs/${stage.jobId}/production`}>
                  {stage.jobDescription}
                </Link>
                <span className="item-sub">
                  <Link className="link code-cell" href={`/orders/${stage.orderId}`}>
                    {stage.orderNumber}
                  </Link>
                  {" · "}
                  {stage.customerName}
                </span>
                <span className="item-sub">تحویل {formatJalaliDate(stage.deliveryDate)}</span>
              </td>
              <td>
                <span className="item-sub">تیراژ: {formatQuantity(stage.jobQuantity)}</span>
                <span className="item-sub">مدت: {formatDuration(stage.durationMinutes)}</span>
                {stage.paper && <span className="item-sub">کاغذ: {stage.paper}</span>}
                {stage.inkCode && <span className="item-sub">کد مرکب: {stage.inkCode}</span>}
                {(stage.printedQuantity !== null || stage.wasteQuantity !== null) && (
                  <span className="item-sub">
                    {stage.printedQuantity !== null
                      ? `تعداد تولید: ${formatQuantity(stage.printedQuantity)}`
                      : ""}
                    {stage.printedQuantity !== null && stage.wasteQuantity !== null ? " · " : ""}
                    {stage.wasteQuantity !== null
                      ? `ضایعات: ${formatQuantity(stage.wasteQuantity)}`
                      : ""}
                  </span>
                )}
                {stage.actualMinutes !== null && (
                  <span className="item-sub">کارکرد: {formatDuration(stage.actualMinutes)}</span>
                )}
                {stage.remainingMinutes !== null && (
                  <span className="item-sub">
                    زمان باقی‌مانده (از سرعت واقعی): {formatDuration(stage.remainingMinutes)}
                  </span>
                )}
                {stage.note && <span className="item-sub">یادداشت: {stage.note}</span>}
              </td>
              <td>
                <span className="line-desc">
                  {formatTimeRange(stage.plannedStart, stage.plannedEnd)}
                </span>
                {stage.plannedStart && (
                  <span className="item-sub">{formatJalaliDate(toTehranDate(stage.plannedStart))}</span>
                )}
                {(stage.actualStart || stage.actualEnd) && (
                  <span className="item-sub">
                    واقعی: {formatTimeRange(stage.actualStart, stage.actualEnd)}
                  </span>
                )}
              </td>
              <td>
                <div className="badge-row">
                  <span className={stageStatusBadgeClass(stage.status)}>
                    {stageStatusLabel(stage.status)}
                  </span>
                  {stage.isOverdue && <span className="badge badge-red">دیرکرد</span>}
                </div>
              </td>
              <td>
                <div className="stage-ops">
                  {!canRecord ? (
                    <Link
                      className="btn btn-secondary btn-small"
                      href={`/jobs/${stage.jobId}/production`}
                    >
                      مشاهده‌ی مسیر تولید
                    </Link>
                  ) : stage.blockedByPrevious ? (
                    <span className="muted small">در انتظار تمام شدن مرحله‌های قبلی</span>
                  ) : (
                    <StageStatusForm
                      stageId={stage.id}
                      jobId={stage.jobId}
                      status={stage.status}
                      printedQuantity={stage.printedQuantity}
                      wasteQuantity={stage.wasteQuantity}
                      actualStart={dateToTehranLocal(stage.actualStart)}
                      actualEnd={dateToTehranLocal(stage.actualEnd)}
                    />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function MyProductionPage({
  searchParams,
}: {
  searchParams: Promise<{ station?: string }>;
}) {
  const user = await requireUser();
  const canView = hasPermission(user.permissions, "production.view");
  const canRecord =
    hasPermission(user.permissions, "production.update_own_stage") ||
    hasPermission(user.permissions, "production.manage");
  if (!canView && !canRecord) redirect("/?denied=1");

  const sp = await searchParams;
  const stationId = (sp.station ?? "").trim();
  const db = await getDb();
  const station = stationId ? await getStation(db, stationId) : null;
  const filterStationId = station?.id ?? null;
  const allMine = await listMyWorkStages(db, user.id);
  const filter = (items: MyWorkStage[]) =>
    filterStationId ? items.filter((stage) => stage.stationId === filterStationId) : items;
  const mine = {
    overdue: filter(allMine.overdue),
    today: filter(allMine.today),
    tomorrow: filter(allMine.tomorrow),
    later: filter(allMine.later),
  };
  const total = mine.overdue.length + mine.today.length + mine.tomorrow.length + mine.later.length;
  const groups: Group[] = [
    { key: "overdue", title: "دیرکرد", tone: "red", items: mine.overdue },
    { key: "today", title: "امروز", items: mine.today },
    { key: "tomorrow", title: "فردا", items: mine.tomorrow },
    { key: "later", title: "بعداً یا بدون زمان‌بندی", items: mine.later },
  ];

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ثبت تولید من</h1>
          <p className="muted">
            مرحله‌هایی که مسئولشان شما هستید. تعداد تولید، ضایعات، ساعت شروع و پایان و وضعیت را
            اینجا ثبت کنید. هر مرحله وقتی شروع می‌شود که همه‌ی مرحله‌های قبلی همان کار تمام شده
            باشند.
          </p>
          {filterStationId && (
            <p className="muted">
              فیلتر ایستگاه: <strong>{station?.name}</strong>{" · "}
              <Link className="link" href="/production/my">
                نمایش همه‌ی مرحله‌ها
              </Link>
            </p>
          )}
        </div>
        <div className="quick-links">
          {canView && (
            <Link className="btn btn-secondary" href="/production">
              زمان‌بندی تولید
            </Link>
          )}
          <Link className="btn btn-secondary" href="/jobs">
            کارهای من
          </Link>
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">مراحل باز من</span>
          <strong className="stat-value">{toPersianDigits(total)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">امروز</span>
          <strong className="stat-value">{toPersianDigits(mine.today.length)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">دیرکرد</span>
          <strong className="stat-value">{toPersianDigits(mine.overdue.length)}</strong>
        </div>
      </div>

      {total === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {filterStationId
              ? "مرحله‌ی بازی از این ایستگاه به شما سپرده نشده است."
              : "مرحله‌ی بازی به شما سپرده نشده است."}
          </p>
          <p className="muted">
            مسئول مرحله‌های تولید را مدیر در «مسیر تولید» هر کار تعیین می‌کند. وقتی مرحله‌ای به
            شما سپرده شود، اینجا نمایش داده می‌شود.
          </p>
        </section>
      ) : (
        groups
          .filter((group) => group.items.length > 0)
          .map((group) => (
            <section className="card" key={group.key}>
              <div className="card-head">
                <h2 className="card-title">
                  {group.title}
                  <span className={group.tone === "red" ? "badge badge-red" : "badge badge-gray"}>
                    {toPersianDigits(group.items.length)} مرحله
                  </span>
                </h2>
              </div>
              <StageWorkTable items={group.items} canRecord={canRecord} />
            </section>
          ))
      )}
    </div>
  );
}
