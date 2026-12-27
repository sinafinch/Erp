import Link from "next/link";

export type EmployeesNavKey =
  | "employees"
  | "today"
  | "week"
  | "patterns"
  | "leaves"
  | "reports";

type Props = { active: EmployeesNavKey; canViewEmployees: boolean };

const TABS: Array<{ key: EmployeesNavKey; href: string; label: string }> = [
  { key: "employees", href: "/employees", label: "کارمندان" },
  { key: "today", href: "/attendance", label: "حضور امروز" },
  { key: "week", href: "/shifts", label: "شیفت‌های هفته" },
  { key: "patterns", href: "/shifts/patterns", label: "الگوهای شیفت" },
  { key: "leaves", href: "/attendance/leaves", label: "مرخصی‌ها" },
  { key: "reports", href: "/attendance/reports", label: "گزارش حضور" },
];

export function EmployeesNav({ active, canViewEmployees }: Props) {
  const tabs = TABS.filter((tab) => canViewEmployees || tab.key === "today" || tab.key === "leaves");
  return (
    <nav className="subnav" aria-label="بخش‌های کارمندان و حضور">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={tab.key === active ? "subnav-link active" : "subnav-link"}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
