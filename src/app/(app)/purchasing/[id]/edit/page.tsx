import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import * as inventorySvc from "@/modules/inventory/service";
import { InvoiceForm } from "@/modules/purchasing/components/invoice-form";
import {
  getPurchaseInvoice,
  listPurchaseItemOptions,
  listSupplierOptions,
} from "@/modules/purchasing/service";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "ویرایش فاکتور خرید" };

export default async function EditPurchaseInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requirePermission("purchasing.manage");
  const db = await getDb();
  const invoice = await getPurchaseInvoice(db, id);
  if (!invoice) notFound();
  if (invoice.status === "cancelled") redirect(`/purchasing/${id}`);

  const [suppliers, items, warehouses, vat, currency] = await Promise.all([
    listSupplierOptions(db),
    listPurchaseItemOptions(db, { includeInactive: true }),
    inventorySvc.listWarehouseOptions(db),
    getVatConfig(db),
    getCurrency(db),
  ]);

  const defaultTaxRate = vat.enabled ? vat.rate : 0;

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش فاکتور خرید {invoice.number}</h1>
          <p className="muted">وضعیت فعلی: {invoice.status === "received" ? "دریافت‌شده" : invoice.status === "ordered" ? "سفارش خرید" : "پیش‌نویس"}</p>
        </div>
        <Link className="btn btn-secondary" href={`/purchasing/${id}`}>
          بازگشت
        </Link>
      </header>

      <InvoiceForm
        mode="edit"
        invoiceId={invoice.id}
        number={invoice.number}
        suppliers={suppliers}
        items={items}
        warehouses={warehouses}
        defaultWarehouseId={invoice.warehouseId}
        defaultTaxRate={defaultTaxRate}
        currencyLabel={currencyLabel(currency)}
        receivedNotice={invoice.status === "received"}
        initial={{
          supplierId: invoice.supplierId,
          supplierInvoiceNumber: invoice.supplierInvoiceNumber ?? "",
          invoiceDate: invoice.invoiceDate,
          warehouseId: invoice.warehouseId,
          notes: invoice.notes ?? "",
          discountAmount: invoice.discountAmount > 0 ? String(invoice.discountAmount) : "",
          taxRate: String(invoice.taxRate),
          lines: invoice.lines.map((line) => ({
            id: line.id,
            itemId: line.itemId,
            description: line.description,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
            discountPercent: String(line.discountPercent),
            warehouseId:
              line.warehouseId === invoice.warehouseId ? "" : line.warehouseId,
          })),
        }}
      />
    </div>
  );
}
