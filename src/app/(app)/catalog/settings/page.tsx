import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import { CurrencyForm } from "@/modules/catalog/components/currency-form";
import { getCatalogStats } from "@/modules/catalog/service";
import { getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "واحد پول" };

export default async function CatalogSettingsPage() {
  await requirePermission("catalog.manage");
  const db = await getDb();
  const [currency, stats] = await Promise.all([getCurrency(db), getCatalogStats(db)]);
  const locked = stats.totalItems > 0;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">واحد پول</h1>
          <p className="muted">واحد پول قیمت‌های کالا و خدمات را یک بار مشخص کنید.</p>
        </div>
      </header>

      <CatalogNav active="settings" />

      <section className="card narrow">
        <CurrencyForm current={currency} locked={locked} />
      </section>

      {locked && (
        <p className="note">
          {toPersianDigits(stats.totalItems)} کالا یا خدمت ثبت شده است، برای همین واحد پول قفل شده
          است.
        </p>
      )}
    </div>
  );
}
