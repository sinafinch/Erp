import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import { ItemsImportForm } from "@/modules/catalog/components/items-import-form";
import { PricesImportForm } from "@/modules/catalog/components/prices-import-form";
import { ITEMS_IMPORT_HEADERS, PRICES_IMPORT_HEADERS } from "@/modules/catalog/import";
import { listPriceLists } from "@/modules/catalog/service";

export const metadata: Metadata = { title: "ایمپورت CSV کالاها و قیمت‌ها" };

export default async function CatalogImportPage() {
  await requirePermission("catalog.manage");
  const db = await getDb();
  const lists = await listPriceLists(db);
  const nonDefaultLists = lists
    .filter((list) => !list.isDefault)
    .map((list) => ({ id: list.id, name: list.name }));

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ایمپورت CSV کالاها و قیمت‌ها</h1>
          <p className="muted">
            فایل CSV را انتخاب کنید، نتیجه را در پیش‌نمایش ببینید و بعد سطرهای معتبر را ثبت کنید.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/catalog">
            کالاها
          </Link>
          <Link className="btn btn-secondary" href="/catalog/prices">
            لیست‌های قیمت
          </Link>
        </div>
      </header>

      <CatalogNav active="items" />

      <section className="card">
        <h2 className="card-title">ایمپورت کالاها و خدمات</h2>
        <p className="muted small">
          ستون‌های فایل (همان خروجی CSV کالاها): <span dir="rtl">{ITEMS_IMPORT_HEADERS}</span>
        </p>
        <ul className="muted small">
          <li>کد تکراری: کالای موجود با همان کد به‌روز می‌شود. کد خالی: کالای جدید با کد خودکار ساخته می‌شود.</li>
          <li>دسته‌بندی باید از قبل در سامانه ساخته شده باشد (با همان نام).</li>
          <li>واحد را با نام فارسی بنویسید: برگ، عدد، متر مربع، کیلوگرم، رول.</li>
          <li>انبارداری: «دارد» یا «ندارد» · وضعیت: «فعال» یا «غیرفعال».</li>
        </ul>
        <ItemsImportForm />
      </section>

      <section className="card">
        <h2 className="card-title">ایمپورت قیمت‌های یک لیست</h2>
        <p className="muted small">
          ستون‌های فایل (همان خروجی CSV لیست قیمت): <span dir="rtl">{PRICES_IMPORT_HEADERS}</span>
        </p>
        <p className="muted small">
          فقط دو ستون لازم است: «کد» و «قیمت این لیست» (یا «قیمت»). قیمت پایه کالاها از بخش بالا عوض
          می‌شود؛ این بخش برای لیست‌های قیمت دیگر است.
        </p>
        <PricesImportForm priceLists={nonDefaultLists} />
      </section>
    </div>
  );
}
