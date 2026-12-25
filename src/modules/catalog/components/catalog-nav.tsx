import Link from "next/link";

export type CatalogSection = "items" | "categories" | "prices" | "settings";

const TABS: { key: CatalogSection; href: string; label: string }[] = [
  { key: "items", href: "/catalog", label: "کالاها و خدمات" },
  { key: "categories", href: "/catalog/categories", label: "دسته‌بندی‌ها" },
  { key: "prices", href: "/catalog/prices", label: "لیست‌های قیمت" },
  { key: "settings", href: "/catalog/settings", label: "واحد پول" },
];

/** Small tab bar inside the catalog section. Keeps the main menu short. */
export function CatalogNav({ active }: { active: CatalogSection }) {
  return (
    <nav className="subnav" aria-label="بخش‌های کالا و قیمت">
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
