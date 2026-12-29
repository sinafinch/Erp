import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { jobStatusBadgeClass } from "@/modules/orders/format";
import { listTrackedItems } from "@/modules/inventory/service";
import { listActiveUsers } from "@/modules/orders/service";
import { jobStatusLabel } from "@/modules/orders/status";
import { ApplyTemplateForm } from "@/modules/production/components/apply-template-form";
import { AutoScheduleButton } from "@/modules/production/components/auto-schedule-button";
import { StageForm } from "@/modules/production/components/stage-form";
import { StageRowActions } from "@/modules/production/components/stage-row-actions";
import { StageStatusForm } from "@/modules/production/components/stage-status-form";
import {
  formatDuration,
  formatQuantity,
  formatTimeRange,
  stageStatusBadgeClass,
} from "@/modules/production/format";
import { dateToTehranLocal, formatTehranTime, toTehranDate } from "@/modules/production/schedule";
import { getJobProduction, listStations, listTemplates } from "@/modules/production/service";
import { stageStatusLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "مسیر تولید کار" };

export default async function JobProductionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("production.view");
  const canManage = hasPermission(actor.permissions, "production.manage");
  const canOwnStage = hasPermission(actor.permissions, "production.update_own_stage");
  const canSeeFiles = hasPermission(actor.permissions, "files.view");

  const db = await getDb();
  const detail = await getJobProduction(db, id);
  if (!detail) notFound();

  const editable = canManage && !detail.isClosed;
  const [templates, stations, users, paperItems] = editable
    ? await Promise.all([
        listTemplates(db),
        listStations(db),
        listActiveUsers(db),
        listTrackedItems(db),
      ])
    : [[], [], [], []];

  const hasRemaining = detail.stages.some((stage) => stage.status !== "done");

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">مسیر تولید: {detail.jobDescription}</h1>
            <span className={jobStatusBadgeClass(detail.jobStatus)}>
              {jobStatusLabel(detail.jobStatus)}
            </span>
          </div>
          <p className="muted">
            <Link href={`/orders/${detail.orderId}`}>سفارش {detail.orderNumber}</Link> ·{" "}
            {detail.customerName} · تحویل توافقی {formatJalaliDate(detail.deliveryDate)} · تیراژ{" "}
            {formatQuantity(detail.jobQuantity)}
          </p>
        </div>
        <div className="quick-links">
          {canSeeFiles && (
            <Link className="btn btn-secondary" href={`/jobs/${detail.jobId}/files`}>
              فایل‌ها و تأیید نمونه
            </Link>
          )}
          <Link className="btn btn-secondary" href={`/orders/${detail.orderId}`}>
            بازگشت به سفارش
          </Link>
        </div>
      </header>

      {detail.isClosed && (
        <p className="alert alert-warning" role="status">
          این کار یا سفارشش بسته شده است؛ مراحل تولید دیگر قابل تغییر نیست.
        </p>
      )}

      {detail.conflicts.length > 0 && (
        <div className="alert alert-warning" role="status">
          <strong>هشدار تضاد زمان‌بندی:</strong>
          <ul className="alert-list">
            {detail.conflicts.map((conflict, index) => (
              <li key={`${conflict.stageId}-${conflict.otherStageName}-${index}`}>
                مرحله «{conflict.stageName}» با مرحله «{conflict.otherStageName}» (سفارش{" "}
                {conflict.otherOrderNumber}، کار «{conflict.otherJobDescription}») در ایستگاه «
                {conflict.stationName}» هم‌پوشانی دارد.
              </li>
            ))}
          </ul>
          این فقط هشدار است؛ برنامه ذخیره شده ولی ممکن است دو کار هم‌زمان روی یک ایستگاه باشند.
        </div>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            مراحل تولید
            <span className="badge badge-gray">{toPersianDigits(detail.stages.length)} مرحله</span>
          </h2>
          {editable && detail.stages.length > 0 && (
            <AutoScheduleButton jobId={detail.jobId} disabled={!hasRemaining} />
          )}
        </div>
        {!canManage && detail.stages.length > 0 && (
          <p className="muted small">
            مسیر و تنظیمات مرحله‌ها (ایستگاه، مسئول، مدت، کاغذ و کد مرکب) را مدیر تعیین می‌کند.
            مراحل طبق همین ترتیب جلو می‌روند؛ مرحله‌ی بعدی وقتی شروع می‌شود که همه‌ی مرحله‌های قبلی
            تمام شده باشند.
          </p>
        )}

        {detail.stages.length === 0 ? (
          <div className="stack">
            <p className="muted">
              هنوز مسیر تولیدی برای این کار ساخته نشده است. از یک الگو بسازید یا مرحله‌ها را دستی
              اضافه کنید.
            </p>
            {editable && (
              <ApplyTemplateForm jobId={detail.jobId} templates={templates} hasExistingStages={false} />
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table stage-table">
              <thead>
                <tr>
                  <th>مرحله</th>
                  <th>ایستگاه</th>
                  <th>مسئول</th>
                  <th>مدت</th>
                  <th>برنامه‌ریزی</th>
                  <th>واقعی</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {detail.stages.map((stage, index) => {
                  const previousPending = detail.stages
                    .slice(0, index)
                    .some((previous) => previous.status !== "done");
                  const isAssignee = stage.assigneeId === actor.id;
                  // Even a manager cannot start a stage before the earlier ones are done.
                  const orderBlocked = previousPending && stage.status !== "in_progress";
                  const canChangeStatus =
                    !detail.isClosed &&
                    !orderBlocked &&
                    (canManage || (canOwnStage && isAssignee));
                  const rows = detail.stages.length;
                  const finished = stage.status === "done";
                  return (
                    <tr key={stage.id} className={stage.isOverdue ? "overdue-row" : undefined}>
                      <td>
                        <span className="line-desc">
                          {toPersianDigits(index + 1)}. {stage.name}
                        </span>
                        {(stage.paper || stage.inkCode) && (
                          <span className="item-sub">
                            {stage.paper ? `کاغذ: ${stage.paper}` : ""}
                            {stage.paper && stage.inkCode ? " · " : ""}
                            {stage.inkCode ? `کد مرکب: ${stage.inkCode}` : ""}
                          </span>
                        )}
                        {stage.note && <span className="item-sub">یادداشت: {stage.note}</span>}
                        <details className="stage-history">
                          <summary>سابقه ({toPersianDigits(stage.history.length)})</summary>
                          {stage.history.length === 0 ? (
                            <p className="muted small">هنوز رویدادی ثبت نشده است.</p>
                          ) : (
                            <ol className="timeline">
                              {stage.history.map((entry) => (
                                <li key={entry.id}>
                                  <p className="timeline-summary">{entry.summary}</p>
                                  <span className="timeline-meta">
                                    {entry.changedByName ?? "کاربر حذف‌شده"} ·{" "}
                                    {formatDateTime(entry.changedAt)}
                                  </span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </details>
                      </td>
                      <td>
                        <span className="line-desc">{stage.stationName}</span>
                      </td>
                      <td>{stage.assigneeName ?? "بدون مسئول"}</td>
                      <td>
                        <span className="line-desc">{formatDuration(stage.durationMinutes)}</span>
                        <span className="item-sub">
                          {toPersianDigits(stage.setupMinutes)} دقیقه آماده‌سازی +{" "}
                          {toPersianDigits(stage.minutesPer1000)} دقیقه هر ۱۰۰۰
                        </span>
                        {stage.remainingMinutes !== null && (
                          <span className="item-sub">
                            زمان باقی‌مانده (از سرعت واقعی): {formatDuration(stage.remainingMinutes)}
                          </span>
                        )}
                      </td>
                      <td>
                        {stage.plannedStart && stage.plannedEnd ? (
                          <>
                            <span className="line-desc">
                              {formatTimeRange(stage.plannedStart, stage.plannedEnd)}
                            </span>
                            <span className="item-sub">
                              {formatJalaliDate(toTehranDate(stage.plannedStart))}
                            </span>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {stage.actualStart || stage.actualEnd ? (
                          <>
                            <span className="line-desc">
                              {formatTehranTime(stage.actualStart)}
                              {stage.actualEnd ? ` تا ${formatTehranTime(stage.actualEnd)}` : ""}
                            </span>
                            <span className="item-sub">
                              {stage.actualStart ? formatJalaliDate(toTehranDate(stage.actualStart)) : ""}
                              {stage.actualMinutes !== null
                                ? ` · کارکرد: ${formatDuration(stage.actualMinutes)}`
                                : ""}
                            </span>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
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
                      </td>
                      <td>
                        <div className="badge-row">
                          <span className={stageStatusBadgeClass(stage.status)}>
                            {stageStatusLabel(stage.status)}
                          </span>
                          {stage.isOverdue && <span className="badge badge-red">دیرکرد</span>}
                          {stage.conflictIds.length > 0 && (
                            <span className="badge badge-warning">تضاد</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="stage-ops">
                          {canChangeStatus && (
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
                          {canChangeStatus && finished && (
                            <span className="muted small">برای بازکردن، «در حال انجام» را بزنید.</span>
                          )}
                          {canManage && !detail.isClosed && (
                            <div className="stage-admin-actions">
                              <StageRowActions
                                stageId={stage.id}
                                jobId={stage.jobId}
                                stageName={stage.name}
                                canMoveUp={index > 0}
                                canMoveDown={index < rows - 1}
                                canRemove={stage.status === "pending" || stage.status === "paused"}
                              />
                              <Link
                                className="btn btn-secondary btn-small"
                                href={`/production/stages/${stage.id}`}
                              >
                                ویرایش
                              </Link>
                            </div>
                          )}
                          {!detail.isClosed && !canChangeStatus && (orderBlocked || !finished) && (
                            <span className="muted small">
                              {orderBlocked
                                ? "در انتظار تمام شدن مرحله‌های قبلی"
                                : "تغییر با مسئول مرحله است."}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editable && (
        <section className="card">
          <h2 className="card-title">افزودن مرحله</h2>
          <StageForm
            mode="add"
            jobId={detail.jobId}
            jobQuantity={detail.jobQuantity}
            stations={stations.map((station) => ({
              id: station.id,
              name: station.name,
              isActive: station.isActive,
            }))}
            users={users.map((user) => ({ id: user.id, name: user.fullName }))}
            paperItems={paperItems.map((item) => ({ id: item.id, name: item.name, code: item.code }))}
          />
        </section>
      )}

      {editable && detail.stages.length > 0 && templates.length > 0 && (
        <details className="card">
          <summary className="card-summary">ساختن دوباره‌ی مسیر از الگو</summary>
          <ApplyTemplateForm jobId={detail.jobId} templates={templates} hasExistingStages />
        </details>
      )}
    </div>
  );
}
