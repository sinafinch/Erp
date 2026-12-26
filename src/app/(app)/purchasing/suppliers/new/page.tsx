import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { SupplierForm } from "@/modules/purchasing/components/supplier-form";
import { listPurchaseItemOptions } from "@/modules/purchasing/service";

export const metadata: Metadata = { title: "تأمین‌کننده جدید" };

export default async function NewSupplierPage() {
  await requirePermission("purchasing.manage");
  const db = await getDb();
  const items = await listPurchaseItemOptions(db, { includeInactive: true });

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">تأمین‌کننده جدید</h1>
          <p className="muted">کد تأمین‌کننده خودکار است (مثل SUP-0001).</p>
        </div>
        <Link className="btn btn-secondary" href="/purchasing/suppliers">
          بازگشت
        </Link>
      </header>

      <section className="card">
        <SupplierForm mode="create" items={items} />
      </section>
    </div>
  );
}
