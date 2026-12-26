import Link from "next/link";

type Props = { active: "invoices" | "payments" | "reports" };

const TABS: Array<{ key: Props["active"]; href: string; label: string }> = [
  { key: "invoices", href: "/invoicing", label: "صورت‌حساب‌ها" },
  { key: "payments", href: "/payments", label: "پرداخت‌ها" },
  { key: "reports", href: "/invoicing/reports", label: "گزارش فروش و وصولی" },
];

export function InvoicingNav({ active }: Props) {
  return (
    <nav className="subnav" aria-label="بخش‌های صورت‌حساب">
      {TABS.map((tab) => (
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
