import Link from "next/link";

type Props = { active: "invoices" | "suppliers" | "reports" | "suggestions" };

const TABS: Array<{ key: Props["active"]; href: string; label: string }> = [
  { key: "invoices", href: "/purchasing", label: "فاکتورهای خرید" },
  { key: "suppliers", href: "/purchasing/suppliers", label: "تأمین‌کنندگان" },
  { key: "reports", href: "/purchasing/reports", label: "گزارش خرید" },
  { key: "suggestions", href: "/purchasing/suggestions", label: "پیشنهاد خرید" },
];

export function PurchasingNav({ active }: Props) {
  return (
    <nav className="subnav" aria-label="بخش‌های خرید">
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
