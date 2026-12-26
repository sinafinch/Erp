import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { currencyLabel, getCurrency, getVatConfig } from "@/modules/settings/service";
import * as inventorySvc from "@/modules/inventory/service";
import { InvoiceForm } from "@/modules/purchasing/components/invoice-form";
import { listPurchaseItemOptions, listSupplierOptions } from "@/modules/purchasing/service";

export const metadata: Metadata = { title: "فاکتور خرید جدید" };

export default async function NewPurchaseInvoicePage() {
  await requirePermission("purchasing.manage");
  const db = await getDb();
  const [suppliers, items, warehouses, vat, currency] = await Promise.all([
    listSupplierOptions(db),
    listPurchaseItemOptions(db),
    inventorySvc.listWarehouseOptions(db),
    getVatConfig(db),
    getCurrency(db),
  ]);

  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const defaultWarehouse =
    activeWarehouses.find((warehouse) => warehouse.name === "انبار اصلی") ?? activeWarehouses[0];
  const defaultTaxRate = vat.enabled ? vat.rate : 0;

  if (suppliers.length === 0) {
    return (
      <div className="stack-lg">
        <header className="page-head">
          <h1 className="page-title">فاکتور خرید جدید</h1>
        </header>
        <section className="card empty-state">
          <p className="empty-title">اول یک تأمین‌کننده بسازید.</p>
          <p className="muted">برای فاکتور خرید باید تأمین‌کننده داشته باشید.</p>
          <Link className="btn btn-primary" href="/purchasing/suppliers/new">
            تأمین‌کننده جدید
          </Link>
        </section>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="stack-lg">
        <header className="page-head">
          <h1 className="page-title">فاکتور خرید جدید</h1>
        </header>
        <section className="card empty-state">
          <p className="empty-title">اول یک کالا در کاتالوگ بسازید.</p>
          <Link className="btn btn-primary" href="/catalog/new">
            کالای جدید
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">فاکتور خرید جدید</h1>
          <p className="muted">
            شماره خودکار است (مثل PO-۱۴۰۵-۰۰۰۱) و فاکتور به‌صورت «پیش‌نویس» ثبت می‌شود.
          </p>
        </div>
        <Link className="btn btn-secondary" href="/purchasing">
          بازگشت
        </Link>
      </header>

      <InvoiceForm
        mode="create"
        suppliers={suppliers}
        items={items}
        warehouses={warehouses}
        defaultWarehouseId={defaultWarehouse?.id ?? ""}
        defaultTaxRate={defaultTaxRate}
        currencyLabel={currencyLabel(currency)}
        initial={{
          supplierId: "",
          supplierInvoiceNumber: "",
          invoiceDate: todayIsoDate(),
          warehouseId: defaultWarehouse?.id ?? "",
          notes: "",
          discountAmount: "",
          taxRate: String(defaultTaxRate),
          lines: [],
        }}
      />
    </div>
  );
}
