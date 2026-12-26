"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addDaysIso } from "@/lib/format";
import { formatNumber } from "@/modules/catalog/format";
import { CATALOG_UNITS } from "@/modules/catalog/validation";
import {
  createInvoiceAction,
  createInvoiceFromOrderAction,
  updateInvoiceAction,
  type ActionState,
} from "../actions";
import { computeInvoiceLineAmount, computeInvoiceTotals } from "../pricing";
import type {
  CustomerOption,
  InvoiceLineOption,
  JobOption,
  OrderOption,
} from "../service";

export type InvoiceFormLine = {
  itemId: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountPercent: string;
};

export type InvoiceFormInitial = {
  customerId: string;
  issueDate: string;
  dueDate: string;
  orderId: string;
  jobId: string;
  notes: string;
  discountAmount: string;
  taxRate: string;
  lines: InvoiceFormLine[];
};

type Props = {
  mode: "create" | "edit" | "from-order";
  invoiceId?: string;
  /** For mode "from-order": the fixed order, its customer and the order number. */
  orderId?: string;
  orderNumber?: string;
  customerName?: string;
  customers: CustomerOption[];
  orders: OrderOption[];
  jobs: JobOption[];
  items: InvoiceLineOption[];
  defaultTaxRate: number;
  currencyLabel: string;
  initial: InvoiceFormInitial;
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

function emptyLine(): InvoiceFormLine {
  return {
    itemId: "",
    description: "",
    quantity: "1",
    unit: "piece",
    unitPrice: "",
    discountPercent: "0",
  };
}

export function InvoiceForm({
  mode,
  invoiceId,
  orderId,
  orderNumber,
  customerName,
  customers,
  orders,
  jobs,
  items,
  defaultTaxRate,
  currencyLabel,
  initial,
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create"
      ? createInvoiceAction
      : mode === "edit"
        ? updateInvoiceAction
        : createInvoiceFromOrderAction,
    {} as ActionState,
  );
  const [lines, setLines] = useState<InvoiceFormLine[]>(
    initial.lines.length > 0 ? initial.lines : mode === "from-order" ? initial.lines : [emptyLine()],
  );
  const [customerId, setCustomerId] = useState(initial.customerId);
  const [issueDate, setIssueDate] = useState(initial.issueDate);
  const [dueDate, setDueDate] = useState(initial.dueDate);
  const [dueDateTouched, setDueDateTouched] = useState(initial.dueDate !== "");
  const [selectedOrderId, setSelectedOrderId] = useState(initial.orderId);
  const [jobId, setJobId] = useState(initial.jobId);
  const [discountAmount, setDiscountAmount] = useState(initial.discountAmount);
  const [taxRate, setTaxRate] = useState(initial.taxRate);

  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const customerMap = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const orderJobs = useMemo(
    () => jobs.filter((job) => job.orderId === selectedOrderId && job.amount >= 0),
    [jobs, selectedOrderId],
  );

  const amounts = lines.map((line) =>
    computeInvoiceLineAmount({
      quantity: num(line.quantity),
      unitPrice: num(line.unitPrice),
      discountPercent: num(line.discountPercent),
    }),
  );

  const effectiveTaxRate = taxRate.trim() === "" ? defaultTaxRate : num(taxRate);
  const totals = computeInvoiceTotals({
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
    const line = lines[index];
    const item = itemMap.get(itemId);
    if (!item) {
      updateLine(index, { itemId: "" });
      return;
    }
    const priceUntouched = line.unitPrice.trim() === "" || line.unitPrice.trim() === "0";
    updateLine(index, {
      itemId,
      description: item.name,
      unit: item.unit,
      ...(priceUntouched ? { unitPrice: String(item.basePrice) } : {}),
    });
  }

  function onCustomerChange(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    if (!dueDateTouched) {
      const customer = customerMap.get(nextCustomerId);
      if (customer) setDueDate(addDaysIso(issueDate, customer.paymentTermsDays ?? 0));
    }
  }

  function onOrderChange(nextOrderId: string) {
    setSelectedOrderId(nextOrderId);
    setJobId("");
  }

  function addLine() {
    setLines((current) => [...current, emptyLine()]);
  }

  function removeLine(index: number) {
    setLines((current) => current.filter((_, i) => i !== index));
  }

  const fixedOrder = mode === "from-order";

  return (
    <form action={formAction} className="form">
      {mode === "edit" && invoiceId && <input type="hidden" name="invoiceId" value={invoiceId} />}
      {fixedOrder && <input type="hidden" name="orderId" value={orderId ?? ""} />}
      {fixedOrder && <input type="hidden" name="customerId" value={initial.customerId} />}
      {fixedOrder && <input type="hidden" name="jobId" value="" />}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <fieldset className="form-section">
        <legend>اطلاعات صورت‌حساب</legend>
        <div className="two-col">
          <label className="field">
            <span>مشتری</span>
            {fixedOrder ? (
              <input className="input" value={customerName ?? ""} readOnly />
            ) : (
              <select
                className="input"
                name="customerId"
                value={customerId}
                onChange={(event) => onCustomerChange(event.target.value)}
                required
              >
                <option value="">انتخاب کنید…</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                    {customer.isActive ? "" : " (غیرفعال)"}
                    {customer.paymentTermsDays && customer.paymentTermsDays > 0
                      ? ` — مهلت ${customer.paymentTermsDays} روز`
                      : ""}
                  </option>
                ))}
              </select>
            )}
          </label>

          {fixedOrder ? (
            <label className="field">
              <span>سفارش مرتبط</span>
              <input className="input" value={orderNumber ?? ""} readOnly dir="ltr" />
            </label>
          ) : (
            <>
              <label className="field">
                <span>سفارش مرتبط (اختیاری)</span>
                <select
                  className="input"
                  name="orderId"
                  value={selectedOrderId}
                  onChange={(event) => onOrderChange(event.target.value)}
                >
                  <option value="">بدون سفارش</option>
                  {orders.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.number} — {order.customerName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>کار مرتبط (اختیاری)</span>
                <select
                  className="input"
                  name="jobId"
                  value={jobId}
                  onChange={(event) => setJobId(event.target.value)}
                  disabled={!selectedOrderId}
                >
                  <option value="">{selectedOrderId ? "بدون کار مشخص" : "اول سفارش را انتخاب کنید"}</option>
                  {orderJobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.description}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          <label className="field">
            <span>تاریخ صدور</span>
            <input
              className="input"
              type="date"
              name="issueDate"
              dir="ltr"
              value={issueDate}
              onChange={(event) => {
                const next = event.target.value;
                setIssueDate(next);
                if (!dueDateTouched && next) {
                  const customer = customerMap.get(customerId);
                  setDueDate(addDaysIso(next, customer?.paymentTermsDays ?? 0));
                }
              }}
              required
            />
          </label>

          <label className="field">
            <span>تاریخ سرسید</span>
            <input
              className="input"
              type="date"
              name="dueDate"
              dir="ltr"
              value={dueDate}
              onChange={(event) => {
                setDueDate(event.target.value);
                setDueDateTouched(event.target.value !== "");
              }}
            />
            <span className="muted small">
              خالی = تاریخ صدور + مهلت پرداخت مشتری ({customerMap.get(customerId)?.paymentTermsDays ?? 0} روز)
            </span>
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
        {fixedOrder && (
          <p className="muted small">
            صورت‌حساب از سفارش ساخته می‌شود و مستقیم با وضعیت «صادرشده» ثبت می‌شود. مبلغ هر سطر از
            مبلغ کار آمده و می‌توانید آن را اصلاح کنید.
          </p>
        )}
      </fieldset>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">سطرهای صورت‌حساب</h2>
          <button type="button" className="btn btn-secondary btn-small" onClick={addLine}>
            + افزودن سطر
          </button>
        </div>
        {lines.length === 0 ? (
          <p className="muted">سطرها را از کارهای تحویل‌شده سفارش اصلاح کنید یا سطر تازه اضافه کنید.</p>
        ) : (
          <div className="table-wrap">
            <table className="table invoice-lines">
              <thead>
                <tr>
                  <th>#</th>
                  <th>کالا (اختیاری)</th>
                  <th>شرح</th>
                  <th>تعداد</th>
                  <th>واحد</th>
                  <th>قیمت واحد ({currencyLabel})</th>
                  <th>تخفیف سطر (٪)</th>
                  <th>مبلغ سطر ({currencyLabel})</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={index}>
                    <td className="row-num">{index + 1}</td>
                    <td>
                      <select
                        className="input input-sm"
                        aria-label={`کالای سطر ${index + 1}`}
                        value={line.itemId}
                        onChange={(event) => onItemChange(index, event.target.value)}
                      >
                        <option value="">شرح آزاد</option>
                        {items.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name}
                            {option.isActive ? "" : " (غیرفعال)"}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="input input-sm"
                        aria-label={`شرح سطر ${index + 1}`}
                        value={line.description}
                        maxLength={300}
                        placeholder={line.itemId ? "" : "شرح کالا یا خدمت"}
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
                      <select
                        className="input input-sm"
                        aria-label={`واحد سطر ${index + 1}`}
                        value={line.unit}
                        onChange={(event) => updateLine(index, { unit: event.target.value })}
                      >
                        {CATALOG_UNITS.map((unit) => (
                          <option key={unit.key} value={unit.key}>
                            {unit.label}
                          </option>
                        ))}
                      </select>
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
                    <td className="price-num line-amount">{formatNumber(amounts[index] ?? 0)}</td>
                    <td>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`حذف سطر ${index + 1}`}
                        onClick={() => removeLine(index)}
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
          {mode === "edit"
            ? "ذخیره تغییرات"
            : mode === "from-order"
              ? "صدور صورت‌حساب"
              : "ثبت پیش‌نویس صورت‌حساب"}
        </SubmitButton>
        <Link
          className="btn btn-secondary"
          href={
            mode === "edit" && invoiceId
              ? `/invoicing/${invoiceId}`
              : mode === "from-order" && orderId
                ? `/orders/${orderId}`
                : "/invoicing"
          }
        >
          انصراف
        </Link>
      </div>
    </form>
  );
}
