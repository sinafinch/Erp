import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { ItemForm } from "@/modules/catalog/components/item-form";
import { listCategories } from "@/modules/catalog/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "کالای جدید" };

export default async function NewCatalogItemPage() {
  await requirePermission("catalog.manage");
  const db = await getDb();
  const [categories, currency] = await Promise.all([listCategories(db), getCurrency(db)]);
  const money = currencyLabel(currency);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کالای جدید</h1>
          <p className="muted">اطلاعات کالا یا خدمت را یک‌جا وارد کنید. قیمت‌ها به {money} است.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/catalog">
            بازگشت به کالاها
          </Link>
        </div>
      </header>

      {categories.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">اول باید یک دسته‌بندی بسازید.</p>
          <p className="muted">هر کالا باید در یک دسته‌بندی باشد.</p>
          <Link className="btn btn-primary" href="/catalog/categories">
            رفتن به دسته‌بندی‌ها
          </Link>
        </section>
      ) : (
        <section className="card narrow">
          <ItemForm mode="create" categories={categories} currencyLabel={money} />
        </section>
      )}
    </div>
  );
}
