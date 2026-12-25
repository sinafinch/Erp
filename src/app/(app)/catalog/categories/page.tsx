import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import { CategoryManager } from "@/modules/catalog/components/category-manager";
import { listCategories } from "@/modules/catalog/service";

export const metadata: Metadata = { title: "دسته‌بندی‌ها" };

export default async function CatalogCategoriesPage() {
  const actor = await requirePermission("catalog.view");
  const canManage = hasPermission(actor.permissions, "catalog.manage");
  const db = await getDb();
  const categories = await listCategories(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">دسته‌بندی کالا و خدمات</h1>
          <p className="muted">
            {toPersianDigits(categories.length)} دسته‌بندی · دسته‌هایی که کالا دارند حذف نمی‌شوند.
          </p>
        </div>
      </header>

      <CatalogNav active="categories" />

      <CategoryManager categories={categories} canManage={canManage} />

      {!canManage && (
        <p className="note">برای ساختن یا تغییر دسته‌ها به مجوز «مدیریت کالاها و قیمت‌ها» نیاز دارید.</p>
      )}
    </div>
  );
}
