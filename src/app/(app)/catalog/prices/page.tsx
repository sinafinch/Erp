import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { CatalogNav } from "@/modules/catalog/components/catalog-nav";
import { PriceListCreateForm } from "@/modules/catalog/components/price-list-create-form";
import { listPriceLists } from "@/modules/catalog/service";

export const metadata: Metadata = { title: "لیست‌های قیمت" };

export default async function PriceListsPage() {
  const actor = await requirePermission("catalog.view");
  const canManage = hasPermission(actor.permissions, "catalog.manage");
  const db = await getDb();
  const lists = await listPriceLists(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">لیست‌های قیمت</h1>
          <p className="muted">
            «لیست قیمت اصلی» همان قیمت پایه کالاهاست. در بقیه لیست‌ها می‌شود برای هر کالا قیمت
            جداگانه گذاشت.
          </p>
        </div>
      </header>

      <CatalogNav active="prices" />

      <section className="card table-card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>نام لیست</th>
                <th>نوع</th>
                <th>قیمت اختصاصی</th>
                <th>توضیحات</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lists.map((list) => (
                <tr key={list.id}>
                  <td>
                    <Link className="link" href={`/catalog/prices/${list.id}`}>
                      {list.name}
                    </Link>
                  </td>
                  <td>
                    {list.isDefault ? (
                      <span className="badge badge-blue">پیش‌فرض</span>
                    ) : (
                      <span className="badge badge-gray">سفارشی</span>
                    )}
                  </td>
                  <td>
                    {list.isDefault
                      ? "قیمت پایه همه کالاها"
                      : `${toPersianDigits(list.overrideCount)} کالا`}
                  </td>
                  <td>{list.description ?? "—"}</td>
                  <td>
                    <Link className="link" href={`/catalog/prices/${list.id}`}>
                      مشاهده قیمت‌ها
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {canManage ? (
        <section className="card narrow">
          <PriceListCreateForm />
        </section>
      ) : (
        <p className="note">برای ساختن لیست قیمت جدید به مجوز «مدیریت کالاها و قیمت‌ها» نیاز دارید.</p>
      )}
    </div>
  );
}
