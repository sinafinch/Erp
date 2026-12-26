import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { InvoiceForm } from "@/modules/invoicing/components/invoice-form";
import {
  listCustomerOptions,
  listInvoiceLineOptions,
  listJobOptions,
  listOrderOptions,
} from "@/modules/invoicing/service";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "صورت‌حساب دستی جدید" };

export default async function NewInvoicePage() {
  await requirePermission("invoicing.manage");
  const db = await getDb();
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
          <h1 className="page-title">صورت‌حساب دستی جدید</h1>
          <p className="muted">
            صورت‌حساب ابتدا «پیش‌نویس» است. بعد از بررسی، آن را از صفحه صورت‌حساب صادر کنید.
          </p>
        </div>
        <Link className="btn btn-secondary" href="/invoicing">
          بازگشت
        </Link>
      </header>

      <InvoiceForm
        mode="create"
        customers={customers}
        orders={orders}
        jobs={jobs}
        items={items}
        defaultTaxRate={vat.enabled ? vat.rate : 0}
        currencyLabel={currencyLabel(currency)}
        initial={{
          customerId: "",
          issueDate: todayIsoDate(),
          dueDate: "",
          orderId: "",
          jobId: "",
          notes: "",
          discountAmount: "",
          taxRate: "",
          lines: [],
        }}
      />
    </div>
  );
}
