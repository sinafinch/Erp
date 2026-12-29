import Link from "next/link";

export type InventorySection = "stock" | "transactions" | "warehouses" | "counts";

const TABS: { key: InventorySection; href: string; label: string }[] = [
  { key: "stock", href: "/inventory", label: "موجودی" },
  { key: "transactions", href: "/inventory/transactions", label: "گردش‌های انبار" },
  { key: "warehouses", href: "/inventory/warehouses", label: "انبارها" },
  { key: "counts", href: "/inventory/counts", label: "انبارگردانی" },
];

/** Small tab bar inside the inventory section. Keeps the main menu short. */
export function InventoryNav({ active }: { active: InventorySection }) {
  return (
    <nav className="subnav" aria-label="بخش‌های انبار">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={tab.key === active ? "subnav-link active" : "subnav-link"}
          aria-current={tab.key === active ? "page" : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
