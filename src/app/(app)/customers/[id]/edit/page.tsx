import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { CustomerForm } from "@/modules/customers/components/customer-form";
import { getCustomer, listTags } from "@/modules/customers/service";
import { requirePermission } from "@/modules/auth/guard";

export const metadata: Metadata = { title: "ویرایش مشتری" };

export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("customers.manage");
  const { id } = await params;

  const db = await getDb();
  const [customer, tags] = await Promise.all([getCustomer(db, id), listTags(db)]);
  if (!customer) notFound();

  return (
    <div className="stack-lg narrow">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش مشتری</h1>
          <p className="muted">{customer.name}</p>
        </div>
        <Link className="btn btn-secondary" href={`/customers/${customer.id}`}>
          بازگشت به پرونده
        </Link>
      </header>

      <section className="card">
        <CustomerForm mode="edit" customer={customer} allTags={tags} />
      </section>
    </div>
  );
}
