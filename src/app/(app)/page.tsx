import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatNumber } from "@/modules/catalog/format";
import { getDashboardData } from "@/modules/reports/dashboard";
import { currencyLabel } from "@/modules/settings/service";

export const metadata: Metadata = { title: "داشبورد" };

function money(amount: number, currency: string): string {
  return `${toPersianDigits(formatNumber(amount))} ${currency}`;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const permissions = user.permissions;

  const canOrders = hasPermission(permissions, "orders.view");
  const canInvoicing = hasPermission(permissions, "invoicing.view");
  const canProduction = hasPermission(permissions, "production.view");
  const canInventory = hasPermission(permissions, "inventory.view");
  const canPurchasing = hasPermission(permissions, "purchasing.view");
  const canQuotes = hasPermission(permissions, "quotes.view");
  const canEmployees = hasPermission(permissions, "employees.view");
  const canReports = hasPermission(permissions, "reports.view");
  const canMyJobs = hasPermission(permissions, "jobs.update_status");

  const db = await getDb();
  const data = await getDashboardData(db, user);
  const currency = currencyLabel(data.currency);

  const overdueJobsHref = canReports ? "/reports/overdue-jobs" : "/orders";
  const moneyHref = canReports ? "/invoicing/reports" : "/invoicing";

  const keyCards: Array<{ label: string; value: string; hint?: string; href: string; danger?: boolean }> = [];
  if (canOrders && data.keyNumbers.openOrders !== null) {
    keyCards.push({
      label: "سفارش‌های باز",
      value: toPersianDigits(data.keyNumbers.openOrders),
      href: "/orders",
    });
  }
  if (canOrders && data.keyNumbers.overdueJobs !== null) {
    keyCards.push({
      label: "کارهای عقب‌افتاده",
      value: toPersianDigits(data.keyNumbers.overdueJobs),
      href: overdueJobsHref,
      danger: data.keyNumbers.overdueJobs > 0,
    });
  }
  if (canInvoicing && data.keyNumbers.overdueInvoicesCount !== null) {
    keyCards.push({
      label: "صورت‌حساب‌های سرسید گذشته",
      value: toPersianDigits(data.keyNumbers.overdueInvoicesCount),
      hint: money(data.keyNumbers.overdueInvoicesTotal ?? 0, currency),
      href: moneyHref,
      danger: data.keyNumbers.overdueInvoicesCount > 0,
    });
  }
  if (canInvoicing && data.keyNumbers.monthCollected !== null) {
    keyCards.push({
      label: "وصولی این ماه",
      value: money(data.keyNumbers.monthCollected, currency),
      href: moneyHref,
    });
  }

  // «امروز» rows: each only when its permission exists.
  const todayRows: Array<{ label: string; value: string; href: string; warn?: boolean }> = [];
  if (data.today.attendance) {
    const a = data.today.attendance;
    todayRows.push({
      label: "حضور امروز",
      value: `${toPersianDigits(a.presentCount)} حاضر · ${toPersianDigits(a.absentCount)} غایب · ${toPersianDigits(a.leaveCount)} مرخصی`,
      href: "/attendance",
    });
    todayRows.push({
      label: "مرخصی‌های در انتظار",
      value: a.pendingLeaves > 0 ? `${toPersianDigits(a.pendingLeaves)} درخواست` : "موردی نیست",
      href: "/attendance/leaves",
      warn: a.pendingLeaves > 0,
    });
  }
  if (data.today.purchaseAwaiting !== null) {
    todayRows.push({
      label: "فاکتورهای خرید منتظر کالا",
      value:
        data.today.purchaseAwaiting > 0
          ? `${toPersianDigits(data.today.purchaseAwaiting)} فاکتور`
          : "موردی نیست",
      href: "/purchasing",
      warn: data.today.purchaseAwaiting > 0,
    });
  }
  if (data.today.quotesAwaiting !== null) {
    todayRows.push({
      label: "پیش‌فاکتورهای در انتظار تأیید",
      value:
        data.today.quotesAwaiting > 0
          ? `${toPersianDigits(data.today.quotesAwaiting)} پیش‌فاکتور`
          : "موردی نیست",
      href: "/quotes?status=sent",
      warn: data.today.quotesAwaiting > 0,
    });
  }

  const hasAnyBlock =
    keyCards.length > 0 ||
    data.myWork !== null ||
    todayRows.length > 0 ||
    data.finance !== null ||
    data.production !== null ||
    data.inventory !== null;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">سلام، {user.fullName}</h1>
          <p className="muted">
            {formatJalaliDate(todayIsoDate())} — امروز چه کاری روی میز شماست،
            چه چیزی عقب افتاده و پول کجا گیر کرده است.
          </p>
        </div>
        <div className="quick-links">
          {canReports && (
            <Link className="btn btn-secondary" href="/reports">
              مرکز گزارش‌ها
            </Link>
          )}
          <span className="badge badge-blue">نقش شما: {user.roleName}</span>
        </div>
      </header>

      {denied && (
        <p className="alert alert-error" role="alert">
          شما به این بخش دسترسی ندارید.
        </p>
      )}

      {keyCards.length > 0 && (
        <section className="stats">
          {keyCards.map((card) => (
            <Link
              key={card.label}
              href={card.href}
              className={card.danger ? "card stat stat-link stat-danger" : "card stat stat-link"}
            >
              <span className="stat-label">{card.label}</span>
              <strong className="stat-value">{card.value}</strong>
              {card.hint && <span className="muted small">{card.hint}</span>}
            </Link>
          ))}
        </section>
      )}

      {!hasAnyBlock && (
        <section className="card empty-state">
          <p className="empty-title">فعلاً بلوکی برای نقش شما فعال نیست.</p>
          <p className="muted">با مدیر سیستم درباره دسترسی‌های نقش خود صحبت کنید.</p>
        </section>
      )}

      <div className="dash-grid">
        {data.myWork && (
          <section className="card dash-block">
            <div className="card-head">
              <h2 className="card-title">کارهای من</h2>
              <Link className="link small" href="/orders">
                همه
              </Link>
            </div>
            {data.myWork.openOrders === 0 && data.myWork.overdueJobs === 0 && data.myWork.myStationStages === 0 ? (
              <p className="muted">هنوز سفارش بازی روی میز شما نیست.</p>
            ) : (
              <ul className="dash-list">
                <li className="dash-row">
                  <span>سفارش‌های باز</span>
                  <span className="dash-value">
                    <Link className="link" href="/orders">
                      {toPersianDigits(data.myWork.openOrders)}
                    </Link>
                  </span>
                </li>
                <li className="dash-row">
                  <span>کارهای عقب‌افتاده</span>
                  <span className={data.myWork.overdueJobs > 0 ? "dash-value amount-negative" : "dash-value"}>
                    <Link className="link" href={overdueJobsHref}>
                      {toPersianDigits(data.myWork.overdueJobs)}
                    </Link>
                  </span>
                </li>
                {canMyJobs && (
                  <li className="dash-row">
                    <span>کارهای روی ایستگاه من (مراحل باز من)</span>
                    <span className="dash-value">
                      <Link className="link" href="/jobs">
                        {toPersianDigits(data.myWork.myStationStages)}
                      </Link>
                    </span>
                  </li>
                )}
              </ul>
            )}
          </section>
        )}

        {todayRows.length > 0 && (
          <section className="card dash-block">
            <div className="card-head">
              <h2 className="card-title">امروز</h2>
            </div>
            <ul className="dash-list">
              {todayRows.map((row) => (
                <li key={row.label} className="dash-row">
                  <span>{row.label}</span>
                  <span className={row.warn ? "dash-value amount-negative" : "dash-value"}>
                    <Link className="link" href={row.href}>
                      {row.value}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.finance && (
          <section className="card dash-block">
            <div className="card-head">
              <h2 className="card-title">مالی</h2>
              <Link className="link small" href={moneyHref}>
                همه
              </Link>
            </div>
            <ul className="dash-list">
              <li className="dash-row">
                <span>مانده کل مشتریان</span>
                <span className="dash-value">
                  <Link className="link" href="/customers">
                    {money(data.finance.totalBalance, currency)}
                  </Link>
                </span>
              </li>
              <li className="dash-row">
                <span>صورت‌حساب‌های سرسید گذشته</span>
                <span
                  className={
                    data.finance.overdueCount > 0 ? "dash-value amount-negative" : "dash-value"
                  }
                >
                  {data.finance.overdueCount > 0 ? (
                    <Link className="link" href={moneyHref}>
                      {toPersianDigits(data.finance.overdueCount)} صورت‌حساب ·{" "}
                      {money(data.finance.overdueTotal, currency)}
                    </Link>
                  ) : (
                    <span className="muted">موردی نیست</span>
                  )}
                </span>
              </li>
              <li className="dash-row">
                <span>وصولی این ماه</span>
                <span className="dash-value">
                  <Link className="link" href={moneyHref}>
                    {money(data.finance.monthCollected, currency)}
                  </Link>
                </span>
              </li>
            </ul>
          </section>
        )}

        {data.inventory && (
          <section className="card dash-block">
            <div className="card-head">
              <h2 className="card-title">انبار</h2>
              <Link className="link small" href={canPurchasing ? "/purchasing/reports" : "/inventory"}>
                همه
              </Link>
            </div>
            {data.inventory.lowStockCount === 0 ? (
              <p className="muted">
                هیچ کالایی زیر حداقل موجودی نیست ({toPersianDigits(data.inventory.trackedItems)} کالای
                انبارداری‌شده).
              </p>
            ) : (
              <>
                <p className="muted small">
                  {toPersianDigits(data.inventory.lowStockCount)} کالا زیر حداقل موجودی است؛ فهرست
                  خرید از «خرید و تأمین‌کنندگان» یا همین لینک «همه».
                </p>
                <ul className="dash-list">
                  {data.inventory.items.slice(0, 5).map((item) => (
                    <li key={item.itemId} className="dash-row">
                      <Link className="link" href={`/inventory/items/${item.itemId}`}>
                        {item.name}
                      </Link>
                      <span className="dash-value amount-negative">
                        {toPersianDigits(formatNumber(item.stock))} از{" "}
                        {toPersianDigits(formatNumber(item.minStock))}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {data.production && (
          <section className="card dash-block dash-wide">
            <div className="card-head">
              <h2 className="card-title">تولید</h2>
              <Link className="link small" href="/production">
                همه
              </Link>
            </div>
            <div className="quick-links">
              <span className="badge badge-gray">
                در انتظار: {toPersianDigits(data.production.statusCounts.pending)}
              </span>
              <span className="badge badge-blue">
                در حال انجام: {toPersianDigits(data.production.statusCounts.in_progress)}
              </span>
              <span className="badge badge-orange">
                متوقف: {toPersianDigits(data.production.statusCounts.paused)}
              </span>
              <span
                className={
                  data.production.overdueStages > 0 ? "badge badge-red" : "badge badge-gray"
                }
              >
                مراحل عقب‌افتاده: {toPersianDigits(data.production.overdueStages)}
              </span>
            </div>
            {data.production.conflictPairs > 0 && (
              <p className="alert alert-warning" role="status">
                هشدار تعارض زمان‌بندی: {toPersianDigits(data.production.conflictPairs)} تداخل در
                برنامه امروز است.{" "}
                <Link className="link" href="/production">
                  دیدن زمان‌بندی
                </Link>
              </p>
            )}
            {data.production.todayStages.length === 0 ? (
              <p className="muted">امروز مرحله‌ای در برنامه تولید نیست.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>ایستگاه</th>
                      <th>مرحله</th>
                      <th>سفارش / کار</th>
                      <th>وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.production.todayStages.slice(0, 5).map((stage) => (
                      <tr key={stage.id}>
                        <td>{stage.stationName}</td>
                        <td>
                          <Link className="link" href={`/jobs/${stage.jobId}/production`}>
                            {stage.name}
                          </Link>
                        </td>
                        <td>
                          <Link className="link" href={`/orders/${stage.orderId}`}>
                            {stage.orderNumber}
                          </Link>
                          <div className="muted small">{stage.jobDescription}</div>
                        </td>
                        <td>
                          {stage.isOverdue ? (
                            <span className="badge badge-red">عقب‌افتاده</span>
                          ) : (
                            <span className="badge badge-gray">امروز</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.production.todayStages.length > 5 && (
              <p className="muted small">
                {toPersianDigits(data.production.todayStages.length - 5)} مرحله دیگر امروز؛{" "}
                <Link className="link" href="/production">
                  همه مراحل امروز
                </Link>
              </p>
            )}
          </section>
        )}
      </div>

      <div className="quick-links">
        {canOrders && (
          <Link className="btn btn-secondary" href="/orders">
            سفارش‌ها
          </Link>
        )}
        {canMyJobs && (
          <Link className="btn btn-secondary" href="/jobs">
            کارهای من
          </Link>
        )}
        {canProduction && (
          <Link className="btn btn-secondary" href="/production">
            تولید و زمان‌بندی
          </Link>
        )}
        {canInventory && (
          <Link className="btn btn-secondary" href="/inventory">
            انبار
          </Link>
        )}
        {canPurchasing && (
          <Link className="btn btn-secondary" href="/purchasing">
            خرید و تأمین‌کنندگان
          </Link>
        )}
        {canInvoicing && (
          <Link className="btn btn-secondary" href="/invoicing">
            صورت‌حساب‌ها
          </Link>
        )}
        {canEmployees && (
          <Link className="btn btn-secondary" href="/employees">
            کارمندان
          </Link>
        )}
        {canReports && (
          <Link className="btn btn-primary" href="/reports">
            مرکز گزارش‌ها
          </Link>
        )}
      </div>
    </div>
  );
}
