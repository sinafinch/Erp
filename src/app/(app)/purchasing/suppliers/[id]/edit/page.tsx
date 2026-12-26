import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { SupplierForm } from "@/modules/purchasing/components/supplier-form";
import { getSupplier, listPurchaseItemOptions } from "@/modules/purchasing/service";

export const metadata: Metadata = { title: "ویرایش تأمین‌کننده" };

export default async function EditSupplierPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requirePermission("purchasing.manage");
  const db = await getDb();
  const supplier = await getSupplier(db, id);
  if (!supplier) notFound();
  const items = await listPurchaseItemOptions(db, { includeInactive: true });

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش تأمین‌کننده {supplier.name}</h1>
          <p className="muted">
            کد: <span dir="ltr">{supplier.code}</span>
          </p>
        </div>
        <Link className="btn btn-secondary" href={`/purchasing/suppliers/${supplier.id}`}>
          بازگشت
        </Link>
      </header>

      <section className="card">
        <SupplierForm
          mode="edit"
          supplierId={supplier.id}
          items={items}
          initial={{
            type: supplier.type,
            name: supplier.name,
            economicCode: supplier.economicCode ?? "",
            contactPerson: supplier.contactPerson ?? "",
            phone: supplier.phone ?? "",
            mobile: supplier.mobile ?? "",
            email: supplier.email ?? "",
            city: supplier.city ?? "",
            address: supplier.address ?? "",
            paymentTerms: supplier.paymentTerms ?? "",
            notes: supplier.notes ?? "",
            isActive: supplier.isActive,
            itemIds: supplier.items.map((item) => item.itemId),
          }}
        />
      </section>
    </div>
  );
}
