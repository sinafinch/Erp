"use client";

import { Fragment, useActionState, useMemo, useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toPersianDigits } from "@/lib/format";
import {
  PAPER_TYPE_SUGGESTIONS,
  WORK_TYPE_SUGGESTIONS,
  unitLabel,
} from "@/modules/catalog/validation";
import { formatNumber, formatPrice } from "@/modules/catalog/format";
import { createQuoteAction, updateQuoteAction, type ActionState } from "../actions";
import { computeTotals, type DiscountType, type VatConfig } from "../pricing";
import type {
  QuoteCustomerOption,
  QuoteDetail,
  QuoteItemOption,
} from "../service";
import { COLOR_MODES } from "../validation";

type Props = {
  mode: "create" | "edit";
  quote?: QuoteDetail;
  customers: QuoteCustomerOption[];
  priceLists: { id: string; name: string; isDefault: boolean }[];
  items: QuoteItemOption[];
  currencyLabel: string;
  vat: VatConfig;
  defaultPriceListId: string;
  today: string;
  defaultValidUntil: string;
};

type LineDraft = {
  key: string;
  itemId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  wastePercent: string;
  priceReason: string;
  printSize: string;
  paperType: string;
  grammage: string;
  colorMode: string;
  colorCount: string;
  postPress: string;
  showSpecs: boolean;
};

/** Lenient number reader for the live totals in the browser; the server validates again. */
function looseNumber(raw: string): number {
  const latin = raw
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[,\s٬،]/g, "")
    .replace(/٫/g, ".");
  if (!/^\d+(\.\d+)?$/.test(latin)) return 0;
  const value = Number(latin);
  return Number.isFinite(value) ? value : 0;
}

function emptyLine(key: string): LineDraft {
  return {
    key,
    itemId: "",
    description: "",
    quantity: "1",
    unitPrice: "",
    discountPercent: "0",
    wastePercent: "0",
    priceReason: "",
    printSize: "",
    paperType: "",
    grammage: "",
    colorMode: "",
    colorCount: "",
    postPress: "",
    showSpecs: false,
  };
}

function hasPrintSpecs(line: {
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: string | null;
  colorCount: number | null;
  postPress: string | null;
}): boolean {
  return Boolean(
    line.printSize ||
      line.paperType ||
      line.grammage ||
      line.colorMode ||
      line.colorCount ||
      line.postPress,
  );
}

export function QuoteForm({
  mode,
  quote,
  customers,
  priceLists,
  items,
  currencyLabel,
  vat,
  defaultPriceListId,
  today,
  defaultValidUntil,
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createQuoteAction : updateQuoteAction,
    {} as ActionState,
  );

  const [customerId, setCustomerId] = useState(quote?.customerId ?? "");
  const [priceListId, setPriceListId] = useState(
    quote?.priceListId ?? defaultPriceListId ?? priceLists[0]?.id ?? "",
  );
  const [issueDate, setIssueDate] = useState(quote?.issueDate ?? today);
  const [validUntil, setValidUntil] = useState(quote?.validUntil ?? defaultValidUntil);
  const [notes, setNotes] = useState(quote?.notes ?? "");
  const [discountType, setDiscountType] = useState<DiscountType>(
    quote ? quote.discountType : "amount",
  );
  const [discountValue, setDiscountValue] = useState(
    quote
      ? quote.discountType === "percent"
        ? String(quote.discountValue / 100)
        : quote.discountValue === 0
          ? ""
          : String(quote.discountValue)
      : "",
  );
  const [lines, setLines] = useState<LineDraft[]>(() => {
    if (quote && quote.lines.length > 0) {
      return quote.lines.map((line, index) => ({
        key: `init-${index}`,
        itemId: line.itemId,
        description: line.description,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
        discountPercent: line.discountPercent === 0 ? "0" : String(line.discountPercent),
        wastePercent: line.wastePercent === 0 ? "0" : String(line.wastePercent),
        priceReason: line.priceReason ?? "",
        printSize: line.printSize ?? "",
        paperType: line.paperType ?? "",
        grammage: line.grammage ? String(line.grammage) : "",
        colorMode: line.colorMode ?? "",
        colorCount: line.colorCount ? String(line.colorCount) : "",
        postPress: line.postPress ?? "",
        showSpecs: hasPrintSpecs(line),
      }));
    }
    return [emptyLine("init-0")];
  });

  const nextKey = useRef(1);
  const itemMap = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  const listPriceFor = (itemId: string, listId: string): number => {
    const item = itemMap.get(itemId);
    if (!item) return 0;
    return item.prices[listId] ?? item.basePrice;
  };

  const patchLine = (key: string, patch: Partial<LineDraft>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  const addLine = () => {
    const key = `new-${nextKey.current}`;
    nextKey.current += 1;
    setLines((current) => [...current, emptyLine(key)]);
  };

  const removeLine = (key: string) => {
    setLines((current) => (current.length <= 1 ? current : current.filter((line) => line.key !== key)));
  };

  const handleItemChange = (key: string, itemId: string) => {
    const item = itemMap.get(itemId);
    if (!item) {
      patchLine(key, { itemId: "", unitPrice: "", priceReason: "" });
      return;
    }
    const isPrintService = item.categoryKind === "general" && item.categoryName.includes("چاپ");
    const prefilledSpecs = Boolean(item.paperType || item.workType || item.paperSize || item.grammage);
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        return {
          ...line,
          itemId,
          description: item.name,
          unitPrice: String(item.prices[priceListId] ?? item.basePrice),
          priceReason: "",
          printSize: line.printSize || item.paperSize || "",
          paperType: line.paperType || item.paperType || "",
          grammage: line.grammage || (item.grammage ? String(item.grammage) : ""),
          postPress: line.postPress || item.workType || "",
          showSpecs: line.showSpecs || isPrintService || prefilledSpecs,
        };
      }),
    );
  };

  const handlePriceListChange = (newListId: string) => {
    setLines((current) =>
      current.map((line) => {
        if (!line.itemId) return line;
        const oldListPrice = listPriceFor(line.itemId, priceListId);
        const wasManual = looseNumber(line.unitPrice) !== oldListPrice;
        if (wasManual) return line; // keep the hand-set price and its reason
        return { ...line, unitPrice: String(listPriceFor(line.itemId, newListId)) };
      }),
    );
    setPriceListId(newListId);
  };

  const totals = computeTotals({
    lines: lines.map((line) => ({
      quantity: looseNumber(line.quantity),
      unitPrice: looseNumber(line.unitPrice),
      discountPercent: looseNumber(line.discountPercent),
      wastePercent: looseNumber(line.wastePercent),
    })),
    discountType,
    discountValue: looseNumber(discountValue),
    vat,
  });

  const payload = JSON.stringify(
    lines.map((line) => ({
      itemId: line.itemId,
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      wastePercent: line.wastePercent,
      priceReason: line.priceReason,
      printSize: line.printSize,
      paperType: line.paperType,
      grammage: line.grammage,
      colorMode: line.colorMode,
      colorCount: line.colorCount,
      postPress: line.postPress,
    })),
  );

  return (
    <form action={formAction} className="form">
      {mode === "edit" && quote && <input type="hidden" name="id" value={quote.id} />}
      <input type="hidden" name="lines" value={payload} />

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="alert alert-success" role="status">
          {state.success}
        </p>
      )}

      <div className="quote-layout">
        <div className="stack-lg">
          <section className="card">
            <h2 className="card-title">اطلاعات پیش‌فاکتور</h2>
            <div className="two-col" style={{ marginTop: 12 }}>
              <label className="field">
                <span>مشتری</span>
                <select
                  className="input"
                  name="customerId"
                  value={customerId}
                  onChange={(event) => setCustomerId(event.target.value)}
                  required
                >
                  <option value="">— انتخاب مشتری —</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                      {customer.city ? ` — ${customer.city}` : ""}
                      {customer.isActive ? "" : " (غیرفعال)"}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>لیست قیمت</span>
                <select
                  className="input"
                  name="priceListId"
                  value={priceListId}
                  onChange={(event) => handlePriceListChange(event.target.value)}
                  required
                >
                  {priceLists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.name}
                      {list.isDefault ? " (پیش‌فرض)" : ""}
                    </option>
                  ))}
                </select>
                <span className="muted small">
                  قیمت واحد هر سطر از این لیست می‌آید. اگر کالا در لیست نباشد، قیمت پایه استفاده
                  می‌شود.
                </span>
              </label>

              <label className="field">
                <span>تاریخ صدور</span>
                <input
                  className="input"
                  type="date"
                  name="issueDate"
                  dir="ltr"
                  value={issueDate}
                  onChange={(event) => setIssueDate(event.target.value)}
                  required
                />
              </label>

              <label className="field">
                <span>تاریخ اعتبار (اختیاری)</span>
                <input
                  className="input"
                  type="date"
                  name="validUntil"
                  dir="ltr"
                  value={validUntil}
                  onChange={(event) => setValidUntil(event.target.value)}
                />
              </label>

              <label className="field field-wide">
                <span>توضیحات (اختیاری)</span>
                <textarea
                  className="input"
                  name="notes"
                  rows={2}
                  maxLength={1000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="شرایط تحویل، نحوه پرداخت یا هر توضیح دیگر"
                />
              </label>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">
                سطرهای پیش‌فاکتور
                <span className="badge badge-gray">{toPersianDigits(lines.length)} سطر</span>
              </h2>
              <button type="button" className="btn btn-secondary btn-small" onClick={addLine}>
                افزودن سطر
              </button>
            </div>

            <div className="table-wrap">
              <table className="table quote-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>کالا / خدمت</th>
                    <th>شرح</th>
                    <th>تعداد</th>
                    <th>واحد</th>
                    <th>قیمت واحد</th>
                    <th>تخفیف٪</th>
                    <th>ضایعات٪</th>
                    <th>مبلغ سطر</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => {
                    const item = itemMap.get(line.itemId);
                    const listPrice = item ? listPriceFor(line.itemId, priceListId) : 0;
                    const manual = Boolean(item) && looseNumber(line.unitPrice) !== listPrice;
                    const specsMissing = manual && line.priceReason.trim() === "";
                    return (
                      <Fragment key={line.key}>
                        <tr>
                          <td className="row-num">{toPersianDigits(index + 1)}</td>
                          <td className="item-cell">
                            <select
                              className="input input-sm"
                              value={line.itemId}
                              onChange={(event) => handleItemChange(line.key, event.target.value)}
                              aria-label={`کالا یا خدمت سطر ${index + 1}`}
                            >
                              <option value="">— انتخاب —</option>
                              {items.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {option.name} ({option.code})
                                  {option.isActive ? "" : " — غیرفعال"}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="link-button specs-toggle"
                              onClick={() => patchLine(line.key, { showSpecs: !line.showSpecs })}
                              aria-expanded={line.showSpecs}
                            >
                              {line.showSpecs ? "بستن مشخصات چاپ" : "مشخصات چاپ"}
                            </button>
                          </td>
                          <td>
                            <input
                              className="input input-sm"
                              value={line.description}
                              onChange={(event) =>
                                patchLine(line.key, { description: event.target.value })
                              }
                              placeholder="شرح سطر"
                              maxLength={300}
                              aria-label={`شرح سطر ${index + 1}`}
                            />
                          </td>
                          <td>
                            <input
                              className="input input-sm num-input"
                              dir="ltr"
                              inputMode="decimal"
                              value={line.quantity}
                              onChange={(event) =>
                                patchLine(line.key, { quantity: event.target.value })
                              }
                              aria-label={`تعداد سطر ${index + 1}`}
                            />
                          </td>
                          <td className="unit-cell">{item ? unitLabel(item.unit) : "—"}</td>
                          <td className="price-edit-cell">
                            <input
                              className="input input-sm num-input"
                              dir="ltr"
                              inputMode="numeric"
                              value={line.unitPrice}
                              onChange={(event) =>
                                patchLine(line.key, { unitPrice: event.target.value })
                              }
                              placeholder={item ? String(listPrice) : "قیمت"}
                              aria-label={`قیمت واحد سطر ${index + 1}`}
                            />
                            {item && (
                              <span className="item-sub">
                                قیمت لیست: {formatPrice(listPrice, currencyLabel)}
                              </span>
                            )}
                            {manual && (
                              <>
                                <input
                                  className="input input-sm"
                                  value={line.priceReason}
                                  onChange={(event) =>
                                    patchLine(line.key, { priceReason: event.target.value })
                                  }
                                  placeholder="دلیل تغییر قیمت (لازم)"
                                  maxLength={300}
                                  aria-label={`دلیل تغییر قیمت سطر ${index + 1}`}
                                />
                                {specsMissing && (
                                  <span className="price-feedback err">دلیل تغییر قیمت لازم است</span>
                                )}
                              </>
                            )}
                          </td>
                          <td>
                            <input
                              className="input input-sm num-input"
                              dir="ltr"
                              inputMode="decimal"
                              value={line.discountPercent}
                              onChange={(event) =>
                                patchLine(line.key, { discountPercent: event.target.value })
                              }
                              aria-label={`درصد تخفیف سطر ${index + 1}`}
                            />
                          </td>
                          <td>
                            <input
                              className="input input-sm num-input"
                              dir="ltr"
                              inputMode="decimal"
                              value={line.wastePercent}
                              onChange={(event) =>
                                patchLine(line.key, { wastePercent: event.target.value })
                              }
                              aria-label={`درصد ضایعات سطر ${index + 1}`}
                            />
                          </td>
                          <td className="price-num line-amount">
                            <strong>{formatPrice(totals.lineAmounts[index] ?? 0, currencyLabel)}</strong>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => removeLine(line.key)}
                              disabled={lines.length <= 1}
                              title={lines.length <= 1 ? "حداقل یک سطر لازم است" : "حذف سطر"}
                            >
                              حذف
                            </button>
                          </td>
                        </tr>

                        {line.showSpecs && (
                          <tr className="specs-row">
                            <td></td>
                            <td colSpan={9}>
                              <div className="specs-grid">
                                <label className="field">
                                  <span>ابعاد</span>
                                  <input
                                    className="input input-sm"
                                    dir="ltr"
                                    value={line.printSize}
                                    onChange={(event) =>
                                      patchLine(line.key, { printSize: event.target.value })
                                    }
                                    placeholder="مثلاً A4 یا 70×100"
                                    maxLength={60}
                                  />
                                </label>
                                <label className="field">
                                  <span>نوع کاغذ</span>
                                  <input
                                    className="input input-sm"
                                    list="quote-paper-types"
                                    value={line.paperType}
                                    onChange={(event) =>
                                      patchLine(line.key, { paperType: event.target.value })
                                    }
                                    placeholder="تحریر، گلاسه، ..."
                                    maxLength={80}
                                  />
                                </label>
                                <label className="field">
                                  <span>گراماژ (گرم)</span>
                                  <input
                                    className="input input-sm"
                                    dir="ltr"
                                    inputMode="numeric"
                                    value={line.grammage}
                                    onChange={(event) =>
                                      patchLine(line.key, { grammage: event.target.value })
                                    }
                                    placeholder="مثلاً 80"
                                    maxLength={4}
                                  />
                                </label>
                                <label className="field">
                                  <span>رنگ</span>
                                  <select
                                    className="input input-sm"
                                    value={line.colorMode}
                                    onChange={(event) =>
                                      patchLine(line.key, { colorMode: event.target.value })
                                    }
                                  >
                                    <option value="">—</option>
                                    {COLOR_MODES.map((mode) => (
                                      <option key={mode.key} value={mode.key}>
                                        {mode.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="field">
                                  <span>تعداد رنگ</span>
                                  <input
                                    className="input input-sm"
                                    dir="ltr"
                                    inputMode="numeric"
                                    value={line.colorCount}
                                    onChange={(event) =>
                                      patchLine(line.key, { colorCount: event.target.value })
                                    }
                                    placeholder="مثلاً 4"
                                    maxLength={2}
                                  />
                                </label>
                                <label className="field">
                                  <span>خدمات پس از چاپ</span>
                                  <input
                                    className="input input-sm"
                                    list="quote-work-types"
                                    value={line.postPress}
                                    onChange={(event) =>
                                      patchLine(line.key, { postPress: event.target.value })
                                    }
                                    placeholder="سلفون، برش، صحافی، ..."
                                    maxLength={200}
                                  />
                                </label>
                              </div>
                              <p className="muted small">
                                این مشخصات روی پیش‌فاکتور چاپ می‌شوند و در مبلغ سطر اثری ندارند؛ مبلغ
                                از قیمت واحد و تعداد می‌آید.
                              </p>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <datalist id="quote-paper-types">
              {PAPER_TYPE_SUGGESTIONS.map((type) => (
                <option key={type} value={type} />
              ))}
            </datalist>
            <datalist id="quote-work-types">
              {WORK_TYPE_SUGGESTIONS.map((type) => (
                <option key={type} value={type} />
              ))}
            </datalist>

            <p className="muted small" style={{ marginTop: 10 }}>
              مبلغ هر سطر: تعداد × (۱ + ضایعات) × قیمت واحد × (۱ − تخفیف سطر). جمع‌ها در سرور هم
              دوباره حساب و ذخیره می‌شوند.
            </p>
          </section>
        </div>

        <aside className="summary-card card">
          <h2 className="card-title">جمع‌ها</h2>

          <div className="summary-discount">
            <label className="field">
              <span>نوع تخفیف کل</span>
              <select
                className="input"
                name="discountType"
                value={discountType}
                onChange={(event) => setDiscountType(event.target.value as DiscountType)}
              >
                <option value="amount">مبلغ (تومان/ریال)</option>
                <option value="percent">درصد</option>
              </select>
            </label>
            <label className="field">
              <span>{discountType === "percent" ? "درصد تخفیف کل" : "مبلغ تخفیف کل"}</span>
              <input
                className="input"
                name="discountValue"
                dir="ltr"
                inputMode="decimal"
                value={discountValue}
                onChange={(event) => setDiscountValue(event.target.value)}
                placeholder="۰"
              />
            </label>
          </div>

          <dl className="summary-list">
            <div>
              <dt>جمع سطرها</dt>
              <dd>
                {formatNumber(totals.subtotal)} {currencyLabel}
              </dd>
            </div>
            <div>
              <dt>
                تخفیف کل
                {discountType === "percent" && looseNumber(discountValue) > 0
                  ? ` (${toPersianDigits(looseNumber(discountValue))}٪)`
                  : ""}
              </dt>
              <dd>
                {totals.discountAmount > 0 ? "− " : ""}
                {formatNumber(totals.discountAmount)} {currencyLabel}
              </dd>
            </div>
            <div>
              <dt>
                مالیات بر ارزش افزوده{" "}
                {vat.enabled ? `(${toPersianDigits(vat.rate)}٪)` : "(خاموش)"}
              </dt>
              <dd>
                {formatNumber(totals.taxAmount)} {currencyLabel}
              </dd>
            </div>
            <div className="summary-total">
              <dt>مبلغ نهایی</dt>
              <dd>
                {formatNumber(totals.total)} {currencyLabel}
              </dd>
            </div>
          </dl>

          <SubmitButton className="btn btn-primary btn-block" pendingText="در حال ذخیره…">
            {mode === "create" ? "ذخیره پیش‌نویس" : "ذخیره تغییرات"}
          </SubmitButton>
          <p className="muted small">
            {mode === "create"
              ? "شماره پیش‌فاکتور بعد از ذخیره خودکار ساخته می‌شود."
              : "جمع‌ها بعد از ذخیره در سرور دوباره حساب می‌شوند."}
          </p>
        </aside>
      </div>
    </form>
  );
}
