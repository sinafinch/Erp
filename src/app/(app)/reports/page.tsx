import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { ReportsNav } from "@/modules/reports/components/reports-nav";
import { rangePresets } from "@/modules/reports/dates";

export const metadata: Metadata = { title: "مرکز گزارش‌ها" };

type ReportCard = {
  title: string;
  description: string;
  href: string;
  csv?: string;
  /** Permission beyond reports.view; the card is hidden without it. */
  need?: "invoicing.view" | "purchasing.view";
};

type Category = {
  title: string;
  note: string;
  reports: ReportCard[];
};

export default async function ReportsCenterPage() {
  const user = await requirePermission("reports.view");
  const month = rangePresets().find((preset) => preset.key === "month")!;
  const monthQuery = `from=${month.from}&to=${month.to}`;

  const categories: Category[] = [
    {
      title: "فروش",
      note: "فروش، وصولی و سود",
      reports: [
        {
          title: "فروش و وصولی",
          description: "جمع فروش و وصولی در بازه، وصولی به تفکیک روش پرداخت و فهرست صورت‌حساب‌های سرسید گذشته.",
          href: "/invoicing/reports",
          csv: `/api/reports/export?report=sales&${monthQuery}`,
          need: "invoicing.view",
        },
        {
          title: "سود ناخالص تقریبی",
          description: "مبلغ صورت‌حساب منهای بهای تمام‌شده از آخرین قیمت خرید (یا قیمت کاتالوگ) هر سطر.",
          href: "/reports/gross-profit",
          csv: `/api/reports/export?report=gross-profit&${monthQuery}`,
          need: "invoicing.view",
        },
        {
          title: "بهای تمام‌شده هر کار",
          description: "کاغذ مصرفی و هزینه ساعتی دستگاه‌ها در برابر مبلغ فروش هر کار؛ کارهای ضررده را نشان می‌دهد.",
          href: "/reports/job-costing",
          csv: `/api/reports/export?report=job-costing&${monthQuery}`,
          need: "invoicing.view",
        },
        {
          title: "عملکرد مشتری",
          description: "تعداد سفارش، مبلغ صورت‌حساب، مانده حساب و آخرین سفارش هر مشتری، به ترتیب مبلغ.",
          href: "/reports/customers",
          csv: `/api/reports/export?report=customers&${monthQuery}`,
          need: "invoicing.view",
        },
      ],
    },
    {
      title: "مالی",
      note: "مانده‌ها و پرداخت‌ها",
      reports: [
        {
          title: "صورت‌حساب‌ها و پرداخت‌ها",
          description: "فهرست صورت‌حساب‌ها با مانده و سرسید، و پرداخت‌ها؛ گزارش سرسید گذشته در صفحه گزارش فروش است.",
          href: "/invoicing",
          need: "invoicing.view",
        },
        {
          title: "حساب مشتریان",
          description: "مانده هر مشتری، پرداخت‌های اخیر و صورتحساب‌هایش در پرونده مشتری.",
          href: "/customers",
          need: "invoicing.view",
        },
        {
          title: "چک‌ها و بدهی‌ها",
          description: "چک‌های دریافتی به ترتیب سررسید (سررسید گذشته، نزدیک، آینده) و صورت‌حساب‌های پرداخت‌نشده‌ی سررسید گذشته.",
          href: "/invoicing/cheques",
          need: "invoicing.view",
        },
      ],
    },
    {
      title: "تولید",
      note: "زمان‌بندی و ایستگاه‌ها",
      reports: [
        {
          title: "زمان‌بندی روزانه",
          description: "مراحل برنامه‌ریزی‌شده امروز به ترتیب ایستگاه، با هشدار تعارض زمان‌بندی.",
          href: "/production",
        },
        {
          title: "زمان‌بندی هفتگی",
          description: "شمار مراحل هر روز هفته به تفکیک ایستگاه و مراحل عقب‌افتاده.",
          href: "/production/week",
        },
        {
          title: "عملکرد ایستگاه‌ها",
          description: "کارهای انجام‌شده، میانگین زمان هر مرحله و مراحل عقب‌افتاده هر ایستگاه در بازه.",
          href: "/reports/stations",
          csv: `/api/reports/export?report=stations&${monthQuery}`,
        },
        {
          title: "کارهای عقب‌افتاده",
          description: "کارهایی که تاریخ تحویلشان گذشته و تمام نشده‌اند، با تعداد روز تأخیر و مشتری.",
          href: "/reports/overdue-jobs",
          csv: "/api/reports/export?report=overdue-jobs",
        },
        {
          title: "توقف دستگاه‌ها",
          description: "جمع مدت توقف هر دستگاه و هر دلیل (خرابی، تنظیم، نبود مواد و ...) در بازه، با فهرست توقف‌ها.",
          href: "/production/downtimes",
        },
      ],
    },
    {
      title: "انبار",
      note: "موجودی و مصرف",
      reports: [
        {
          title: "موجودی و ارزش انبار",
          description: "موجودی هر کالا در هر انبار، ارزش ریالی و هشدار کالاهای زیر حداقل موجودی.",
          href: "/inventory",
          csv: "/api/inventory/export/stock",
        },
        {
          title: "گردش‌های انبار",
          description: "همه ورودها، خروج‌ها، اصلاح‌ها و معکوس‌ها با فیلتر نوع و انبار.",
          href: "/inventory/transactions",
          csv: "/api/inventory/export/transactions",
        },
        {
          title: "ضایعات و مصرف کاغذ",
          description: "مجموع مصرف کالاهای انبار در بازه به تفکیک کالا، از گردش‌های خروج (بدون خروج‌های معکوس‌شده).",
          href: "/reports/consumption",
          csv: `/api/reports/export?report=consumption&${monthQuery}`,
        },
      ],
    },
    {
      title: "خرید",
      note: "تأمین‌کنندگان و کالاهای لازم",
      reports: [
        {
          title: "خرید هر تأمین‌کننده",
          description: "تعداد فاکتور و جمع مبلغ خرید هر تأمین‌کننده در بازه؛ فهرست کالاهای لازم برای خرید هم در همان صفحه است.",
          href: "/purchasing/reports",
          csv: `/api/reports/export?report=supplier-purchases&${monthQuery}`,
          need: "purchasing.view",
        },
        {
          title: "کالاهایی که باید خرید",
          description: "کالاهای زیر حداقل موجودی با کمبود و مقدار در راه (فاکتورهای سفارش‌شده).",
          href: "/purchasing/reports",
          csv: "/api/reports/export?report=items-to-buy",
          need: "purchasing.view",
        },
      ],
    },
    {
      title: "کارمندان",
      note: "حضور، تأخیر و اضافه‌کاری",
      reports: [
        {
          title: "گزارش حضور در بازه",
          description: "روزهای حاضر، غایب، مرخصی و مأموریت، جمع ساعت کار، تأخیر و اضافه‌کاری هر کارمند.",
          href: "/attendance/reports",
          csv: `/api/attendance/export?${monthQuery}`,
        },
        {
          title: "حضور امروز و شیفت‌ها",
          description: "تابلوی حضور امروز، شیفت‌های هفته، الگوهای شیفت و مرخصی‌های در انتظار.",
          href: "/attendance",
        },
      ],
    },
  ];

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">مرکز گزارش‌ها</h1>
          <p className="muted">
            گزارش‌ها دسته‌بندی‌شده‌اند. هر گزارش بازه تاریخ، فیلترهای خودش، سطر جمع و خروجی CSV دارد. بازه
            پیش‌فرض این ماه شمسی است.
          </p>
        </div>
      </header>

      <ReportsNav active="center" permissions={user.permissions} />

      {categories.map((category) => {
        const reports = category.reports.filter(
          (report) => !report.need || hasPermission(user.permissions, report.need),
        );
        if (reports.length === 0) return null;
        return (
          <section key={category.title} className="stack">
            <div className="card-head">
              <h2 className="section-title">{category.title}</h2>
              <span className="muted small">{category.note}</span>
            </div>
            <div className="report-grid">
              {reports.map((report) => (
                <article key={report.title} className="card report-card">
                  <h3 className="report-title">{report.title}</h3>
                  <p className="muted small">{report.description}</p>
                  <div className="quick-links">
                    <Link className="btn btn-primary btn-small" href={report.href}>
                      مشاهده گزارش
                    </Link>
                    {report.csv && (
                      <a className="btn btn-secondary btn-small" href={report.csv}>
                        خروجی CSV
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
