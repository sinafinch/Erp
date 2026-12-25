import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { ContactEditForm } from "@/modules/customers/components/contact-edit-form";
import { getContact, getCustomer } from "@/modules/customers/service";
import { requirePermission } from "@/modules/auth/guard";

export const metadata: Metadata = { title: "ویرایش رابط" };

export default async function EditContactPage({
  params,
}: {
  params: Promise<{ id: string; contactId: string }>;
}) {
  await requirePermission("customers.manage");
  const { id, contactId } = await params;

  const db = await getDb();
  const [customer, contact] = await Promise.all([
    getCustomer(db, id),
    getContact(db, id, contactId),
  ]);
  if (!customer || !contact) notFound();

  return (
    <div className="stack-lg narrow">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش رابط</h1>
          <p className="muted">
            {contact.name} · مشتری: {customer.name}
          </p>
        </div>
        <Link className="btn btn-secondary" href={`/customers/${customer.id}`}>
          بازگشت به پرونده
        </Link>
      </header>

      <section className="card">
        <ContactEditForm customerId={customer.id} contact={contact} />
      </section>
    </div>
  );
}
