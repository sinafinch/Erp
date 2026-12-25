import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { ItemForm } from "@/modules/catalog/components/item-form";
import { getItem, listCategories } from "@/modules/catalog/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "ویرایش کالا" };

export default async function EditCatalogItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("catalog.manage");
  const { id } = await params;
  const db = await getDb();
  const [item, categories, currency] = await Promise.all([
    getItem(db, id),
    listCategories(db),
    getCurrency(db),
  ]);
  if (!item) notFound();
  const money = currencyLabel(currency);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش کالا</h1>
          <p className="muted">
            {item.name} · کد <span dir="ltr">{item.code}</span>
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/catalog/${item.id}`}>
            بازگشت به جزئیات
          </Link>
        </div>
      </header>

      <section className="card narrow">
        <ItemForm mode="edit" item={item} categories={categories} currencyLabel={money} />
      </section>
    </div>
  );
}
