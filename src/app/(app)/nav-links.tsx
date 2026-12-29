"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { toPersianDigits } from "@/lib/format";

export type NavItem = { href: string; label: string; badge?: number };
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav className="nav" aria-label="منوی اصلی">
      {items.map((item) => {
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={active ? "nav-link active" : "nav-link"}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
            {item.badge ? <span className="nav-badge">{toPersianDigits(item.badge)}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
