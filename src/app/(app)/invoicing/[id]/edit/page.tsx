import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { InvoiceForm } from "@/modules/invoicing/components/invoice-form";
import {
  getInvoice,
  listCustomerOptions,
  listInvoiceLineOptions,
  listJobOptions,
  listOrderOptions,
} from "@/modules/invoicing/service";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "ویرایش صورت‌حساب" };

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("invoicing.manage");
  const { id } = await params;
  const db = await getDb();
  const invoice = await getInvoice(db, id);
  if (!invoice) notFound();

  if (invoice.status !== "draft") {
    return (
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">ویرایش صورت‌حساب {invoice.number}</h1>
          </div>
          <Link className="btn btn-secondary" href={`/invoicing/${invoice.id}`}>
            بازگشت به صورت‌حساب
          </Link>
        </header>
        <section className="card empty-state">
          <p className="empty-title">فقط صورت‌حساب پیش‌نویس قابل ویرایش است.</p>
          <p className="muted">این صورت‌حساب دیگر پیش‌نویس نیست.</p>
        </section>
      </div>
    );
  }

  const [customers, orders, jobs, items, vat, currency] = await Promise.all([
    listCustomerOptions(db),
    listOrderOptions(db),
    listJobOptions(db),
    listInvoiceLineOptions(db),
    getVatConfig(db),
    getCurrency(db),
  ]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش صورت‌حساب {invoice.number}</h1>
          <p className="muted">مشتری: {invoice.customerName}</p>
        </div>
        <Link className="btn btn-secondary" href={`/invoicing/${invoice.id}`}>
          بازگشت به صورت‌حساب
        </Link>
      </header>

      <InvoiceForm
        mode="edit"
        invoiceId={invoice.id}
        customers={customers}
        orders={orders}
        jobs={jobs}
        items={items}
        defaultTaxRate={vat.enabled ? vat.rate : 0}
        currencyLabel={currencyLabel(currency)}
        initial={{
          customerId: invoice.customerId,
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          orderId: invoice.orderId ?? "",
          jobId: invoice.jobId ?? "",
          notes: invoice.notes ?? "",
          discountAmount: invoice.discountAmount > 0 ? String(invoice.discountAmount) : "",
          taxRate: String(invoice.taxRate),
          lines: invoice.lines.map((line) => ({
            itemId: line.itemId ?? "",
            description: line.description,
            quantity: String(line.quantity),
            unit: line.unit,
            unitPrice: String(line.unitPrice),
            discountPercent: String(line.discountPercent),
          })),
        }}
      />
    </div>
  );
}
