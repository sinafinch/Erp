import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { JobStatusForm } from "@/modules/orders/components/job-status-form";
import { formatRunSize, jobSpecSummary, jobStatusBadgeClass } from "@/modules/orders/format";
import { listMyJobs, type MyJobsFilter } from "@/modules/orders/service";
import { JOB_STATUSES, jobStatusLabel, orderStatusLabel } from "@/modules/orders/status";
import { formatQuantity } from "@/modules/quotes/format";
import { formatTimeRange, stageStatusBadgeClass } from "@/modules/production/format";
import { listMyStages, type MyStages, type ScheduleStageItem } from "@/modules/production/service";
import { stageStatusLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "کارهای من" };

type RawSearchParams = Record<string, string | string[] | undefined>;

function pick(params: RawSearchParams, key: string): string {
  const value = params[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

function StageList({ title, tone, items }: { title: string; tone?: "red"; items: ScheduleStageItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="stack">
      <h3 className="stage-group-title">
        {title}
        {tone === "red" ? (
          <span className="badge badge-red">{toPersianDigits(items.length)} دیرکرد</span>
        ) : (
          <span className="badge badge-gray">{toPersianDigits(items.length)} مرحله</span>
        )}
      </h3>
      <div className="table-wrap">
        <table className="table schedule-table">
          <thead>
            <tr>
              <th>زمان</th>
              <th>مرحله</th>
              <th>کار و سفارش</th>
              <th>مشتری</th>
              <th>وضعیت</th>
            </tr>
          </thead>
          <tbody>
            {items.map((stage) => (
              <tr key={stage.id} className={stage.isOverdue ? "overdue-row" : undefined}>
                <td>{formatTimeRange(stage.plannedStart, stage.plannedEnd)}</td>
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
                  </span>
                </td>
                <td>{stage.customerName}</td>
                <td>
                  <div className="badge-row">
                    <span className={stageStatusBadgeClass(stage.status)}>
                      {stageStatusLabel(stage.status)}
                    </span>
                    {stage.isOverdue && <span className="badge badge-red">دیرکرد</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MyStagesCard({ stages }: { stages: MyStages }) {
  const total = stages.overdue.length + stages.today.length + stages.tomorrow.length;
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">مراحل تولید من</h2>
        <span className="badge badge-gray">{toPersianDigits(total)} مرحله باز</span>
      </div>
      {total === 0 ? (
        <p className="muted">
          مرحله‌ی تولیدی برای امروز، فردا یا دیرکرد به شما سپرده نشده است. مسئول مرحله‌ها را مدیر
          تولید در «مسیر تولید» هر کار تعیین می‌کند.
        </p>
      ) : (
        <div className="stack">
          <StageList title="دیرکرد" tone="red" items={stages.overdue} />
          <StageList title="امروز" items={stages.today} />
          <StageList title="فردا" items={stages.tomorrow} />
        </div>
      )}
    </section>
  );
}

export default async function MyJobsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requireUser();
  const canSee = hasPermission(user.permissions, "orders.view");
  const canOwnJobs = hasPermission(user.permissions, "jobs.update_status");
  if (!canSee && !canOwnJobs) redirect("/?denied=1");

  const sp = await searchParams;
  const statusParam = pick(sp, "status");

  const db = await getDb();
  const result = await listMyJobs(db, user.id, statusParam);
  const filter: MyJobsFilter = result.filter;
  const hasFilter = filter !== "open";
  const canSeeProduction = hasPermission(user.permissions, "production.view");
  const myStages: MyStages | null = canSeeProduction ? await listMyStages(db, user.id) : null;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کارهای من</h1>
          <p className="muted">کارهایی که به شما سپرده شده است، با تعداد و تاریخ تحویل.</p>
        </div>
        <div className="quick-links">
          {hasPermission(user.permissions, "production.update_own_stage") && (
            <Link className="btn btn-primary" href="/production/my">
              ثبت تولید من
            </Link>
          )}
          {canSee && (
            <Link className="btn btn-secondary" href="/orders">
              همه سفارش‌ها
            </Link>
          )}
        </div>
      </header>

      <div className="stats">
        <div className="card stat">
          <span className="stat-label">کارهای باز من</span>
          <strong className="stat-value">{toPersianDigits(result.openCount)}</strong>
        </div>
        <div className="card stat">
          <span className="stat-label">کارهای دیرکرد</span>
          <strong className="stat-value">{toPersianDigits(result.overdueCount)}</strong>
        </div>
      </div>

      {myStages && <MyStagesCard stages={myStages} />}

      <form method="get" action="/jobs" className="card filters">
        <label className="field">
          <span>نمایش</span>
          <select className="input" name="status" defaultValue={filter}>
            <option value="open">کارهای باز (تحویل‌نشده)</option>
            <option value="all">همه کارها</option>
            {JOB_STATUSES.map((item) => (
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
            <Link className="btn btn-secondary" href="/jobs">
              پاک کردن
            </Link>
          )}
        </div>
      </form>

      {result.items.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">
            {hasFilter ? "کاری با این فیلتر پیدا نشد." : "در حال حاضر کار بازی به شما سپرده نشده است."}
          </p>
          <p className="muted">
            {hasFilter
              ? "فیلتر را عوض کنید."
              : "وقتی سفارشی به شما سپرده شود، کارهایش اینجا نمایش داده می‌شود."}
          </p>
          {hasFilter && (
            <Link className="btn btn-secondary" href="/jobs">
              نمایش کارهای باز
            </Link>
          )}
        </section>
      ) : (
        <section className="card table-card">
          <div className="table-wrap">
            <table className="table jobs-table">
              <thead>
                <tr>
                  <th>کار</th>
                  <th>مشتری</th>
                  <th>تعداد</th>
                  <th>برگ یا تیراژ</th>
                  <th>تحویل</th>
                  <th>وضعیت</th>
                  <th>تغییر وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((job) => {
                  const specs = jobSpecSummary(job);
                  const finished = job.status === "delivered" || job.status === "cancelled";
                  return (
                    <tr key={job.jobId} className={job.isOverdue ? "overdue-row" : undefined}>
                      <td>
                        <span className="line-desc">{job.description}</span>
                        <span className="item-sub">
                          <Link className="link code-cell" href={`/orders/${job.orderId}`}>
                            {job.orderNumber}
                          </Link>
                          {" · "}
                          {orderStatusLabel(job.orderStatus)}
                        </span>
                        {specs && <span className="item-sub">{specs}</span>}
                        {job.note && <span className="item-sub">یادداشت: {job.note}</span>}
                      </td>
                      <td>{job.customerName}</td>
                      <td>{formatQuantity(job.quantity)}</td>
                      <td>{formatRunSize(job.runSize)}</td>
                      <td>
                        {formatJalaliDate(job.deliveryDate)}
                        {job.isOverdue && (
                          <>
                            {" "}
                            <span className="badge badge-red">دیرکرد</span>
                          </>
                        )}
                      </td>
                      <td>
                        <span className={jobStatusBadgeClass(job.status)}>
                          {jobStatusLabel(job.status)}
                        </span>
                      </td>
                      <td>
                        {canOwnJobs && !finished ? (
                          <JobStatusForm jobId={job.jobId} status={job.status} />
                        ) : (
                          <span className="muted small">{finished ? "بسته شده" : "بدون دسترسی"}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
