import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { addDaysIso, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { InvoiceForm } from "@/modules/invoicing/components/invoice-form";
import {
  getOrderInvoicePreview,
  listInvoiceLineOptions,
} from "@/modules/invoicing/service";
import { prefillFromJobAmount } from "@/modules/invoicing/validation";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "صدور صورت‌حساب از سفارش" };

export default async function InvoiceFromOrderPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  await requirePermission("invoicing.manage");
  const { orderId } = await params;
  const db = await getDb();
  const preview = await getOrderInvoicePreview(db, orderId);
  if (!preview) notFound();

  const [items, vat, currency] = await Promise.all([
    listInvoiceLineOptions(db),
    getVatConfig(db),
    getCurrency(db),
  ]);

  const today = todayIsoDate();
  const issueDate = today;

  if (preview.existingInvoice) {
    return (
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">صدور صورت‌حساب از سفارش {preview.orderNumber}</h1>
          </div>
          <Link className="btn btn-secondary" href={`/orders/${preview.orderId}`}>
            بازگشت به سفارش
          </Link>
        </header>
        <section className="card empty-state">
          <p className="empty-title">این سفارش قبلاً صورت‌حساب دارد.</p>
          <p>
            <Link className="btn btn-primary" href={`/invoicing/${preview.existingInvoice.id}`}>
              مشاهده صورت‌حساب {preview.existingInvoice.number}
            </Link>
          </p>
        </section>
      </div>
    );
  }

  if (preview.jobs.length === 0) {
    return (
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">صدور صورت‌حساب از سفارش {preview.orderNumber}</h1>
          </div>
          <Link className="btn btn-secondary" href={`/orders/${preview.orderId}`}>
            بازگشت به سفارش
          </Link>
        </header>
        <section className="card empty-state">
          <p className="empty-title">این سفارش هیچ کار تحویل‌شده‌ای برای صورت‌حساب ندارد.</p>
          <p className="muted">اول کارهای سفارش را به وضعیت «تحویل‌شده» برسانید.</p>
        </section>
      </div>
    );
  }

  const lines = preview.jobs.map((job) => {
    const prefill = prefillFromJobAmount(job.amount, job.quantity);
    return {
      itemId: "",
      description: job.description,
      quantity: String(prefill.quantity),
      unit: "piece",
      unitPrice: String(prefill.unitPrice),
      discountPercent: "0",
    };
  });

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">صدور صورت‌حساب از سفارش {preview.orderNumber}</h1>
          <p className="muted">
            مشتری: {preview.customerName} · سطرها از کارهای تحویل‌شده آمده‌اند. مقدارها را بررسی و در
            صورت نیاز اصلاح کنید.
          </p>
        </div>
        <Link className="btn btn-secondary" href={`/orders/${preview.orderId}`}>
          بازگشت به سفارش
        </Link>
      </header>

      <InvoiceForm
        mode="from-order"
        orderId={preview.orderId}
        orderNumber={preview.orderNumber}
        customerName={preview.customerName}
        customers={[]}
        orders={[]}
        jobs={[]}
        items={items}
        defaultTaxRate={vat.enabled ? vat.rate : 0}
        currencyLabel={currencyLabel(currency)}
        initial={{
          customerId: preview.customerId,
          issueDate,
          dueDate: addDaysIso(issueDate, preview.paymentTermsDays ?? 0),
          orderId: preview.orderId,
          jobId: "",
          notes: "",
          discountAmount: "",
          taxRate: "",
          lines,
        }}
      />
    </div>
  );
}
