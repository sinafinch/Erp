import Link from "next/link";
import { hasPermission } from "@/modules/auth/permissions";

type Props = {
  active:
    | "center"
    | "gross-profit"
    | "job-costing"
    | "customers"
    | "stations"
    | "overdue-jobs"
    | "consumption";
  permissions: readonly string[];
};

/** Tabs of the report center. Money reports are shown only with invoicing.view. */
export function ReportsNav({ active, permissions }: Props) {
  const canMoney = hasPermission(permissions, "invoicing.view");
  const items: Array<{ key: Props["active"]; href: string; label: string }> = [
    { key: "center", href: "/reports", label: "مرکز گزارش‌ها" },
    ...(canMoney
      ? ([
          { key: "gross-profit", href: "/reports/gross-profit", label: "سود ناخالص" },
          { key: "job-costing", href: "/reports/job-costing", label: "بهای تمام‌شده کار" },
          { key: "customers", href: "/reports/customers", label: "عملکرد مشتری" },
        ] as const)
      : []),
    { key: "stations", href: "/reports/stations", label: "عملکرد ایستگاه‌ها" },
    { key: "overdue-jobs", href: "/reports/overdue-jobs", label: "کارهای عقب‌افتاده" },
    { key: "consumption", href: "/reports/consumption", label: "مصرف و ضایعات" },
  ];

  return (
    <nav className="subnav" aria-label="بخش گزارش‌ها">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className={item.key === active ? "subnav-link active" : "subnav-link"}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
