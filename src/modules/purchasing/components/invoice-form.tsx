"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { formatNumber } from "@/modules/catalog/format";
import { createInvoiceAction, updateInvoiceAction, type ActionState } from "../actions";
import { computePurchaseLineAmount, computePurchaseTotals } from "../pricing";
import type { PurchaseItemOption, SupplierOption } from "../service";

export type InvoiceFormLine = {
  id: string;
  itemId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  warehouseId: string;
};

export type InvoiceFormInitial = {
  supplierId: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  warehouseId: string;
  notes: string;
  discountAmount: string;
  taxRate: string;
  lines: InvoiceFormLine[];
};

type Props = {
  mode: "create" | "edit";
  invoiceId?: string;
  number?: string;
  suppliers: SupplierOption[];
  items: PurchaseItemOption[];
  warehouses: Array<{ id: string; name: string; isActive: boolean }>;
  defaultWarehouseId: string;
  defaultTaxRate: number;
  currencyLabel: string;
  initial: InvoiceFormInitial;
  receivedNotice?: boolean;
};

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function latin(value: string): string {
  return value
    .replace(/[۰-۹٠-٩]/g, (ch) => {
      const p = PERSIAN_DIGITS.indexOf(ch);
      if (p >= 0) return String(p);
      return String(ARABIC_DIGITS.indexOf(ch));
    })
    .replace(/[،٬,\s]/g, "")
    .replace(/[٫]/g, ".");
}

function num(value: string, fallback = 0): number {
  const cleaned = latin(value);
  if (cleaned === "" || !/^\d+(\.\d+)?$/.test(cleaned)) return fallback;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function emptyLine(items: PurchaseItemOption[], warehouseId: string): InvoiceFormLine {
  const first = items[0];
  return {
    id: "",
    itemId: first?.id ?? "",
    description: first?.name ?? "",
    quantity: "1",
    unitPrice: first ? String(first.basePrice) : "0",
    discountPercent: "0",
    warehouseId,
  };
}

export function InvoiceForm({
  mode,
  invoiceId,
  number,
  suppliers,
  items,
  warehouses,
  defaultWarehouseId,
  defaultTaxRate,
  currencyLabel,
  initial,
  receivedNotice,
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createInvoiceAction : updateInvoiceAction,
    {} as ActionState,
  );
  const [lines, setLines] = useState<InvoiceFormLine[]>(
    initial.lines.length > 0 ? initial.lines : [emptyLine(items, defaultWarehouseId)],
  );
  const [invoiceWarehouseId, setInvoiceWarehouseId] = useState(
    initial.warehouseId || defaultWarehouseId,
  );
  const [discountAmount, setDiscountAmount] = useState(initial.discountAmount);
  const [taxRate, setTaxRate] = useState(initial.taxRate);

  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  const amounts = lines.map((line) =>
    computePurchaseLineAmount({
      quantity: num(line.quantity),
      unitPrice: num(line.unitPrice),
      discountPercent: num(line.discountPercent),
    }),
  );

  const effectiveTaxRate = taxRate.trim() === "" ? defaultTaxRate : num(taxRate);
  const totals = computePurchaseTotals({
    lines: lines.map((line) => ({
      quantity: num(line.quantity),
      unitPrice: num(line.unitPrice),
      discountPercent: num(line.discountPercent),
    })),
    discountAmount: num(discountAmount),
    taxRate: effectiveTaxRate,
  });

  function updateLine(index: number, patch: Partial<InvoiceFormLine>) {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function onItemChange(index: number, itemId: string) {
    const item = itemMap.get(itemId);
    if (!item) {
      updateLine(index, { itemId });
      return;
    }
    updateLine(index, {
      itemId,
      description: item.name,
      unitPrice: String(item.basePrice),
    });
  }

  function addLine() {
    setLines((current) => [...current, emptyLine(items, invoiceWarehouseId)]);
  }

  function removeLine(index: number) {
    setLines((current) => current.filter((_, i) => i !== index));
  }

  return (
    <form action={formAction} className="form">
      {mode === "edit" && invoiceId && <input type="hidden" name="invoiceId" value={invoiceId} />}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      {receivedNotice && (
        <p className="alert alert-warning" role="status">
          این فاکتور «دریافت‌شده» است. اگر کالا، انبار یا تعداد سطری را عوض کنید یا سطری را حذف
          کنید، گردش انبار قبلی «معکوس» می‌شود و برای مقدار جدید گردش «ورود (خرید)» ثبت می‌شود.
          گردش‌های قبلی حذف نمی‌شوند.
        </p>
      )}

      <fieldset className="form-section">
        <legend>اطلاعات فاکتور</legend>
        <div className="two-col">
          <label className="field">
            <span>تأمین‌کننده</span>
            <select className="input" name="supplierId" defaultValue={initial.supplierId} required>
              <option value="">انتخاب کنید…</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name} ({supplier.code}){supplier.isActive ? "" : "، غیرفعال"}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>شماره فاکتور تأمین‌کننده (اختیاری)</span>
            <input
              className="input"
              name="supplierInvoiceNumber"
              dir="ltr"
              defaultValue={initial.supplierInvoiceNumber}
              maxLength={60}
              placeholder="مثلاً 4582"
            />
          </label>

          <label className="field">
            <span>تاریخ فاکتور</span>
            <input
              className="input"
              type="date"
              name="invoiceDate"
              dir="ltr"
              defaultValue={initial.invoiceDate}
              required
            />
          </label>

          <label className="field">
            <span>انبار پیش‌فرض فاکتور</span>
            <select
              className="input"
              name="warehouseId"
              value={invoiceWarehouseId}
              onChange={(event) => setInvoiceWarehouseId(event.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                  {warehouse.isActive ? "" : " (غیرفعال)"}
                </option>
              ))}
            </select>
          </label>

          <label className="field field-wide">
            <span>توضیحات (اختیاری)</span>
            <textarea
              className="input"
              name="notes"
              rows={2}
              maxLength={1000}
              defaultValue={initial.notes}
            />
          </label>
        </div>
        <p className="muted small">
          هر سطر انبار خودش را دارد. انبار خالی سطر یعنی همان انبار پیش‌فرض فاکتور.
        </p>
      </fieldset>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">سطرهای فاکتور</h2>
          <button type="button" className="btn btn-secondary btn-small" onClick={addLine}>
            + افزودن سطر
          </button>
        </div>
        <div className="table-wrap">
          <table className="table invoice-lines">
            <thead>
              <tr>
                <th>#</th>
                <th>کالا</th>
                <th>شرح</th>
                <th>تعداد</th>
                <th>قیمت واحد ({currencyLabel})</th>
                <th>تخفیف سطر (٪)</th>
                <th>انبار</th>
                <th>مبلغ سطر ({currencyLabel})</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => {
                const item = itemMap.get(line.itemId);
                return (
                  <tr key={`${line.id || "new"}-${index}`}>
                    <td className="row-num">{index + 1}</td>
                    <td>
                      <select
                        className="input input-sm"
                        aria-label={`کالای سطر ${index + 1}`}
                        value={line.itemId}
                        onChange={(event) => onItemChange(index, event.target.value)}
                      >
                        <option value="">انتخاب کالا…</option>
                        {items.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name}
                            {option.isActive ? "" : " (غیرفعال)"}
                          </option>
                        ))}
                      </select>
                      {item && (
                        <div className="muted small">
                          {item.code}
                          {item.trackInventory ? "" : " — انبارداری ندارد"}
                        </div>
                      )}
                    </td>
                    <td>
                      <input
                        className="input input-sm"
                        aria-label={`شرح سطر ${index + 1}`}
                        value={line.description}
                        maxLength={300}
                        onChange={(event) => updateLine(index, { description: event.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="input input-sm num-input"
                        aria-label={`تعداد سطر ${index + 1}`}
                        inputMode="decimal"
                        dir="ltr"
                        value={line.quantity}
                        onChange={(event) => updateLine(index, { quantity: event.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="input input-sm num-input"
                        aria-label={`قیمت واحد سطر ${index + 1}`}
                        inputMode="numeric"
                        dir="ltr"
                        value={line.unitPrice}
                        onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="input input-sm num-input"
                        aria-label={`تخفیف سطر ${index + 1}`}
                        inputMode="decimal"
                        dir="ltr"
                        value={line.discountPercent}
                        onChange={(event) =>
                          updateLine(index, { discountPercent: event.target.value })
                        }
                      />
                    </td>
                    <td>
                      <select
                        className="input input-sm"
                        aria-label={`انبار سطر ${index + 1}`}
                        value={line.warehouseId}
                        onChange={(event) => updateLine(index, { warehouseId: event.target.value })}
                      >
                        <option value="">انبار پیش‌فرض فاکتور</option>
                        {warehouses.map((warehouse) => (
                          <option key={warehouse.id} value={warehouse.id}>
                            {warehouse.name}
                            {warehouse.isActive ? "" : " (غیرفعال)"}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="price-num line-amount">{formatNumber(amounts[index] ?? 0)}</td>
                    <td>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`حذف سطر ${index + 1}`}
                        onClick={() => removeLine(index)}
                        disabled={lines.length === 1}
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card totals-card">
        <h2 className="card-title">جمع‌ها</h2>
        <div className="two-col">
          <label className="field">
            <span>تخفیف کل ({currencyLabel})</span>
            <input
              className="input num-input"
              name="discountAmount"
              inputMode="numeric"
              dir="ltr"
              placeholder="0"
              value={discountAmount}
              onChange={(event) => setDiscountAmount(event.target.value)}
            />
          </label>
          <label className="field">
            <span>درصد مالیات (خالی = درصد تنظیمات: {defaultTaxRate}٪)</span>
            <input
              className="input num-input"
              name="taxRate"
              inputMode="decimal"
              dir="ltr"
              placeholder={String(defaultTaxRate)}
              value={taxRate}
              onChange={(event) => setTaxRate(event.target.value)}
            />
          </label>
        </div>
        <dl className="totals-box">
          <div className="totals-row">
            <dt>جمع سطرها</dt>
            <dd>{formatNumber(totals.subtotal)}</dd>
          </div>
          <div className="totals-row">
            <dt>تخفیف کل</dt>
            <dd>{formatNumber(totals.discountAmount)}</dd>
          </div>
          <div className="totals-row">
            <dt>مالیات ({totals.taxRate}٪)</dt>
            <dd>{formatNumber(totals.taxAmount)}</dd>
          </div>
          <div className="totals-row totals-final">
            <dt>مبلغ نهایی</dt>
            <dd>
              {formatNumber(totals.total)} {currencyLabel}
            </dd>
          </div>
        </dl>
      </section>

      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ذخیره…">
          {mode === "create" ? "ثبت فاکتور خرید" : "ذخیره تغییرات"}
        </SubmitButton>
        <Link
          className="btn btn-secondary"
          href={mode === "edit" && invoiceId ? `/purchasing/${invoiceId}` : "/purchasing"}
        >
          انصراف
        </Link>
      </div>
    </form>
  );
}
