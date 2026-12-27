import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requireUser } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { listRoles, listUsers } from "@/modules/auth/service";
import { formatNumber, formatPrice } from "@/modules/catalog/format";
import { getCatalogStats, type CatalogStats } from "@/modules/catalog/service";
import { getCustomerStats } from "@/modules/customers/service";
import { getAwaitingProofCount } from "@/modules/files/service";
import { getOrderStats, type OrderStats } from "@/modules/orders/service";
import { getInventoryStats, type InventoryStats } from "@/modules/inventory/service";
import { getProductionStats, type ProductionStats } from "@/modules/production/service";
import { getPurchaseStats, type PurchaseStats } from "@/modules/purchasing/service";
import {
  getAttendanceTodayStats,
  getEmployeeStats,
  type AttendanceTodayStats,
  type EmployeeStats,
} from "@/modules/employees/service";
import { getInvoicingStats, type InvoicingStats } from "@/modules/invoicing/service";
import { getQuoteStats, type QuoteStats } from "@/modules/quotes/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "داشبورد" };

/** Roadmap of all sections, in build order. */
const MODULES = [
  { title: "ورود، کاربران و نقش‌ها", ready: true },
  { title: "مشتریان و مخاطبان", ready: true },
  { title: "کالاها و خدمات پایه و لیست قیمت", ready: true },
  { title: "پیش‌فاکتور و قیمت‌گذاری", ready: true },
  { title: "سفارش‌ها و کارها", ready: true },
  { title: "پیش از چاپ و مدیریت فایل‌ها", ready: true },
  { title: "مراحل تولید و زمان‌بندی", ready: true },
  { title: "انبار", ready: true },
  { title: "خرید و تأمین‌کنندگان", ready: true },
  { title: "صورت‌حساب، پرداخت و حسابداری", ready: true },
  { title: "کارمندان و شیفت‌ها و حضور", ready: true },
  { title: "گزارش‌ها و داشبورد", ready: false },
];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const user = await requireUser();
  const { denied } = await searchParams;

  const canSeeCustomers = hasPermission(user.permissions, "customers.view");
  const canSeeUsers = hasPermission(user.permissions, "users.view");
  const canSeeCatalog = hasPermission(user.permissions, "catalog.view");
  const canSeeQuotes = hasPermission(user.permissions, "quotes.view");
  const canSeeOrders = hasPermission(user.permissions, "orders.view");
  const canSeeMyJobs = hasPermission(user.permissions, "jobs.update_status");
  const canSeeFiles = hasPermission(user.permissions, "files.view");
  const canApproveProof = hasPermission(user.permissions, "prepress.approve");
  const canSeeProduction = hasPermission(user.permissions, "production.view");
  const canSeeInventory = hasPermission(user.permissions, "inventory.view");
  const canSeePurchasing = hasPermission(user.permissions, "purchasing.view");
  const canSeeInvoicing = hasPermission(user.permissions, "invoicing.view");
  const canSeeEmployees = hasPermission(user.permissions, "employees.view");

  const db = await getDb();

  let customerStats: { total: number; active: number; newLast30Days: number } | null = null;
  if (canSeeCustomers) {
    customerStats = await getCustomerStats(db);
  }

  let catalogStats: CatalogStats | null = null;
  if (canSeeCatalog) {
    catalogStats = await getCatalogStats(db);
  }

  let quoteStats: QuoteStats | null = null;
  if (canSeeQuotes) {
    quoteStats = await getQuoteStats(db);
  }

  let orderStats: OrderStats | null = null;
  if (canSeeOrders) {
    orderStats = await getOrderStats(db);
  }

  let awaitingProofCount: number | null = null;
  if (canSeeFiles) {
    awaitingProofCount = await getAwaitingProofCount(db);
  }

  let productionStats: ProductionStats | null = null;
  if (canSeeProduction) {
    productionStats = await getProductionStats(db);
  }

  let inventoryStats: InventoryStats | null = null;
  if (canSeeInventory) {
    inventoryStats = await getInventoryStats(db);
  }

  let inventoryCurrency = "";
  if (inventoryStats) {
    inventoryCurrency = currencyLabel(await getCurrency(db));
  }

  let purchaseStats: PurchaseStats | null = null;
  if (canSeePurchasing) {
    purchaseStats = await getPurchaseStats(db);
  }

  let invoicingStats: InvoicingStats | null = null;
  if (canSeeInvoicing) {
    invoicingStats = await getInvoicingStats(db);
  }

  let attendanceStats: AttendanceTodayStats | null = null;
  let employeeStats: EmployeeStats | null = null;
  if (canSeeEmployees) {
    [attendanceStats, employeeStats] = await Promise.all([
      getAttendanceTodayStats(db),
      getEmployeeStats(db),
    ]);
  }

  let activeUsers = 0;
  let roleCount = 0;
  if (canSeeUsers) {
    const [usersList, rolesList] = await Promise.all([listUsers(db), listRoles(db)]);
    activeUsers = usersList.filter((u) => u.isActive).length;
    roleCount = rolesList.length;
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">سلام، {user.fullName}</h1>
          <p className="muted">به سامانه مدیریت چاپخانه خوش آمدید.</p>
        </div>
        <span className="badge badge-blue">نقش شما: {user.roleName}</span>
      </header>

      {denied && (
        <p className="alert alert-error" role="alert">
          شما به این بخش دسترسی ندارید.
        </p>
      )}

      {customerStats && (
        <section className="stack">
          <h2 className="section-title">مشتریان</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">کل مشتریان</span>
              <strong className="stat-value">{toPersianDigits(customerStats.total)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مشتریان فعال</span>
              <strong className="stat-value">{toPersianDigits(customerStats.active)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مشتریان تازه (۳۰ روز اخیر)</span>
              <strong className="stat-value">{toPersianDigits(customerStats.newLast30Days)}</strong>
            </div>
          </div>
        </section>
      )}

      {catalogStats && (
        <section className="stack">
          <h2 className="section-title">کالاها و قیمت‌ها</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">کالا و خدمات فعال</span>
              <strong className="stat-value">{toPersianDigits(catalogStats.activeItems)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">کل کالاها و خدمات</span>
              <strong className="stat-value">{toPersianDigits(catalogStats.totalItems)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">دسته‌بندی‌ها</span>
              <strong className="stat-value">{toPersianDigits(catalogStats.categories)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">لیست‌های قیمت</span>
              <strong className="stat-value">{toPersianDigits(catalogStats.priceLists)}</strong>
            </div>
          </div>
        </section>
      )}

      {quoteStats && (
        <section className="stack">
          <h2 className="section-title">پیش‌فاکتورها</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">پیش‌فاکتورهای باز</span>
              <strong className="stat-value">{toPersianDigits(quoteStats.openCount)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">پیش‌فاکتورهای این ماه</span>
              <strong className="stat-value">{toPersianDigits(quoteStats.monthCount)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مبلغ کل این ماه</span>
              <strong className="stat-value">
                {formatNumber(quoteStats.monthTotal)}{" "}
                <span className="stat-unit">{currencyLabel(quoteStats.currency)}</span>
              </strong>
            </div>
          </div>
        </section>
      )}

      {orderStats && (
        <section className="stack">
          <h2 className="section-title">سفارش‌ها</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">سفارش‌های باز</span>
              <strong className="stat-value">{toPersianDigits(orderStats.openOrders)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">کارهای در جریان</span>
              <strong className="stat-value">{toPersianDigits(orderStats.activeJobs)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">سفارش‌های دیرکرد</span>
              <strong className="stat-value">{toPersianDigits(orderStats.overdueOrders)}</strong>
            </div>
          </div>
        </section>
      )}

      {awaitingProofCount !== null && (
        <section className="stack">
          <h2 className="section-title">فایل‌ها و پیش از چاپ</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">فایل‌های در انتظار تأیید نمونه</span>
              <strong className="stat-value">{toPersianDigits(awaitingProofCount)}</strong>
            </div>
          </div>
        </section>
      )}

      {productionStats && (
        <section className="stack">
          <h2 className="section-title">تولید و زمان‌بندی</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">مراحل امروز</span>
              <strong className="stat-value">{toPersianDigits(productionStats.todayStages)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مراحل دیرکرد</span>
              <strong className="stat-value">{toPersianDigits(productionStats.overdueStages)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">کارهای در حال انجام</span>
              <strong className="stat-value">{toPersianDigits(productionStats.activeJobs)}</strong>
            </div>
          </div>
        </section>
      )}

      {inventoryStats && (
        <section className="stack">
          <h2 className="section-title">انبار</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">کالاهای زیر حداقل موجودی</span>
              <strong className={inventoryStats.lowStockCount > 0 ? "stat-value stat-danger" : "stat-value"}>
                {toPersianDigits(inventoryStats.lowStockCount)}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">کالاهای انبارداری‌شده</span>
              <strong className="stat-value">{toPersianDigits(inventoryStats.trackedItems)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">ارزش کل موجودی</span>
              <strong className="stat-value">
                {formatNumber(inventoryStats.totalValue)}{" "}
                <span className="stat-unit">{inventoryCurrency}</span>
              </strong>
            </div>
          </div>
        </section>
      )}

      {purchaseStats && (
        <section className="stack">
          <h2 className="section-title">خرید و تأمین‌کنندگان</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">فاکتورهای منتظر کالا</span>
              <strong className={purchaseStats.awaitingGoods > 0 ? "stat-value stat-danger" : "stat-value"}>
                {toPersianDigits(purchaseStats.awaitingGoods)}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">فاکتورهای خرید این ماه</span>
              <strong className="stat-value">{toPersianDigits(purchaseStats.monthCount)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مبلغ خرید این ماه</span>
              <strong className="stat-value">
                {formatPrice(purchaseStats.monthTotal, currencyLabel(purchaseStats.currency))}
              </strong>
            </div>
          </div>
        </section>
      )}

      {invoicingStats && (
        <section className="stack">
          <h2 className="section-title">صورت‌حساب و پرداخت</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">صورت‌حساب‌های سرسید گذشته</span>
              <strong
                className={
                  invoicingStats.overdueCount > 0 ? "stat-value stat-danger" : "stat-value"
                }
              >
                {toPersianDigits(invoicingStats.overdueCount)}
              </strong>
              <span className="muted small">
                {formatPrice(invoicingStats.overdueTotal, currencyLabel(invoicingStats.currency))}
              </span>
            </div>
            <div className="card stat">
              <span className="stat-label">وصول‌شده این ماه</span>
              <strong className="stat-value">
                {formatPrice(invoicingStats.monthCollected, currencyLabel(invoicingStats.currency))}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">مانده کل مشتریان</span>
              <strong className="stat-value">
                {formatPrice(invoicingStats.totalBalance, currencyLabel(invoicingStats.currency))}
              </strong>
            </div>
          </div>
        </section>
      )}

      {attendanceStats && employeeStats && (
        <section className="stack">
          <h2 className="section-title">کارمندان و حضور</h2>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">حضور امروز</span>
              <strong className="stat-value stat-ok">
                {toPersianDigits(attendanceStats.presentCount)} حاضر
              </strong>
              <span className="muted small">
                {toPersianDigits(attendanceStats.absentCount)} غایب ·{" "}
                {toPersianDigits(attendanceStats.leaveCount)} مرخصی ·{" "}
                {toPersianDigits(attendanceStats.offCount)} تعطیل
              </span>
            </div>
            <div className="card stat">
              <span className="stat-label">مرخصی‌های در انتظار</span>
              <strong
                className={
                  attendanceStats.pendingLeaves > 0 ? "stat-value stat-danger" : "stat-value"
                }
              >
                {toPersianDigits(attendanceStats.pendingLeaves)}
              </strong>
            </div>
            <div className="card stat">
              <span className="stat-label">کارمندان فعال</span>
              <strong className="stat-value">
                {toPersianDigits(employeeStats.active)}{" "}
                <span className="stat-unit">از {toPersianDigits(employeeStats.total)} نفر</span>
              </strong>
            </div>
          </div>
        </section>
      )}

      {canSeeUsers && (
        <section className="stats">
          <div className="card stat">
            <span className="stat-label">کاربران فعال</span>
            <strong className="stat-value">{toPersianDigits(activeUsers)}</strong>
          </div>
          <div className="card stat">
            <span className="stat-label">نقش‌ها</span>
            <strong className="stat-value">{toPersianDigits(roleCount)}</strong>
          </div>
          <div className="card stat">
            <span className="stat-label">دسترسی‌های شما</span>
            <strong className="stat-value">{toPersianDigits(user.permissions.length)}</strong>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">بخش‌های سامانه</h2>
          <span className="muted small">هر بخش را به ترتیب می‌سازیم.</span>
        </div>
        <ol className="module-list">
          {MODULES.map((module, index) => (
            <li key={module.title} className={module.ready ? "module-item ready" : "module-item"}>
              <span className="module-num">{toPersianDigits(index + 1)}</span>
              <span className="module-title">{module.title}</span>
              <span className={module.ready ? "badge badge-green" : "badge badge-gray"}>
                {module.ready ? "آماده" : "به‌زودی"}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="quick-links">
        {canSeeCustomers && (
          <Link className="btn btn-primary" href="/customers">
            مدیریت مشتریان
          </Link>
        )}
        {canSeeCatalog && (
          <Link className="btn btn-secondary" href="/catalog">
            کالاها و قیمت‌ها
          </Link>
        )}
        {canSeeQuotes && (
          <Link className="btn btn-secondary" href="/quotes">
            پیش‌فاکتورها
          </Link>
        )}
        {canSeeOrders && (
          <Link className="btn btn-secondary" href="/orders">
            سفارش‌ها
          </Link>
        )}
        {canSeeMyJobs && (
          <Link className="btn btn-secondary" href="/jobs">
            کارهای من
          </Link>
        )}
        {canApproveProof && (
          <Link className="btn btn-secondary" href="/files/pending">
            تأیید نمونه‌ها
          </Link>
        )}
        {canSeeProduction && (
          <Link className="btn btn-secondary" href="/production">
            تولید و زمان‌بندی
          </Link>
        )}
        {canSeeInventory && (
          <Link className="btn btn-secondary" href="/inventory">
            انبار
          </Link>
        )}
        {canSeePurchasing && (
          <Link className="btn btn-secondary" href="/purchasing">
            خرید و تأمین‌کنندگان
          </Link>
        )}
        {canSeeInvoicing && (
          <Link className="btn btn-secondary" href="/invoicing">
            صورت‌حساب‌ها
          </Link>
        )}
        {canSeeInvoicing && (
          <Link className="btn btn-secondary" href="/payments">
            پرداخت‌ها
          </Link>
        )}
        {canSeeEmployees && (
          <Link className="btn btn-secondary" href="/employees">
            کارمندان
          </Link>
        )}
        {canSeeEmployees && (
          <Link className="btn btn-secondary" href="/attendance">
            حضور امروز
          </Link>
        )}
        {canSeeUsers && (
          <Link className="btn btn-secondary" href="/users">
            مدیریت کاربران
          </Link>
        )}
        {hasPermission(user.permissions, "roles.view") && (
          <Link className="btn btn-secondary" href="/roles">
            نقش‌ها و دسترسی‌ها
          </Link>
        )}
      </div>
    </div>
  );
}
