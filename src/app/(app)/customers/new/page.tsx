import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { CustomerForm } from "@/modules/customers/components/customer-form";
import { listTags } from "@/modules/customers/service";
import { requirePermission } from "@/modules/auth/guard";

export const metadata: Metadata = { title: "مشتری جدید" };

export default async function NewCustomerPage() {
  await requirePermission("customers.manage");
  const db = await getDb();
  const tags = await listTags(db);

  return (
    <div className="stack-lg narrow">
      <header className="page-head">
        <div>
          <h1 className="page-title">مشتری جدید</h1>
          <p className="muted">همه اطلاعات در یک صفحه است. فقط نام لازم است.</p>
        </div>
        <Link className="btn btn-secondary" href="/customers">
          بازگشت به مشتریان
        </Link>
      </header>

      <section className="card">
        <CustomerForm mode="create" allTags={tags} />
      </section>
    </div>
  );
}
