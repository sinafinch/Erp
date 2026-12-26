import { isIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { CATALOG_UNITS } from "../catalog/validation";
import { toLatinDigits } from "../customers/validation";

// ---------- invoice statuses ----------

export const INVOICE_STATUSES = [
  { key: "draft", label: "پیش‌نویس" },
  { key: "issued", label: "صادرشده" },
  { key: "partially_paid", label: "بخشی‌پرداخت‌شده" },
  { key: "paid", label: "پرداخت‌شده" },
  { key: "cancelled", label: "لغو‌شده" },
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]["key"];

export function invoiceStatusLabel(status: string): string {
  return INVOICE_STATUSES.find((item) => item.key === status)?.label ?? status;
}

export function isInvoiceStatus(value: string): value is InvoiceStatus {
  return INVOICE_STATUSES.some((item) => item.key === value);
}

/** Statuses that come from the sum of the active payments, not from a manual change. */
export function isDerivedInvoiceStatus(status: string): boolean {
  return status === "partially_paid" || status === "paid";
}

/** Allowed manual status changes. «بخشی‌پرداخت‌شده» و «پرداخت‌شده» دستی ثبت نمی‌شوند. */
export const MANUAL_INVOICE_TARGETS: Record<InvoiceStatus, InvoiceStatus[]> = {
  draft: ["issued", "cancelled"],
  issued: ["cancelled"],
  partially_paid: [],
  paid: [],
  cancelled: [],
};

export function manualInvoiceTargets(from: string): InvoiceStatus[] {
  if (!isInvoiceStatus(from)) return [];
  return MANUAL_INVOICE_TARGETS[from];
}

export function canChangeInvoiceStatus(from: string, to: string): boolean {
  if (!isInvoiceStatus(from) || !isInvoiceStatus(to)) return false;
  return MANUAL_INVOICE_TARGETS[from].includes(to);
}

/**
 * Derives the payment-based status of an issued invoice from its total and the sum
 * of its active payments: 0 → issued, less than total → partially paid, total → paid.
 */
export function deriveInvoiceStatus(total: number, paid: number, current: string): InvoiceStatus {
  if (current === "draft" || current === "cancelled") {
    return isInvoiceStatus(current) ? current : "issued";
  }
  if (paid <= 0) return "issued";
  if (paid >= total) return "paid";
  return "partially_paid";
}

// ---------- payments ----------

export const PAYMENT_METHODS = [
  { key: "cash", label: "نقد" },
  { key: "card", label: "کارت" },
  { key: "transfer", label: "حواله/شبا" },
  { key: "cheque", label: "چک" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["key"];

export function isPaymentMethod(value: string): value is PaymentMethod {
  return PAYMENT_METHODS.some((item) => item.key === value);
}

export function paymentMethodLabel(method: string): string {
  return PAYMENT_METHODS.find((item) => item.key === method)?.label ?? method;
}

export const PAYMENT_STATUSES = [
  { key: "active", label: "فعال" },
  { key: "returned", label: "برگشت‌خورده" },
] as const;

export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUSES.find((item) => item.key === status)?.label ?? status;
}

/** Label of the reference field for each payment method. */
export function paymentReferenceLabel(method: string): string {
  if (method === "cheque") return "شماره چک";
  if (method === "card") return "شماره پیگیری";
  if (method === "transfer") return "شماره پیگیری / حواله";
  return "شماره پیگیری (اختیاری)";
}

// ---------- text & number helpers ----------

export const MAX_INVOICE_LINES = 100;
export const MAX_QUANTITY = 1_000_000;
export const MAX_PRICE = 1_000_000_000_000;

function cleanText(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function cleanMultiline(value: string | null | undefined): string {
  return (value ?? "").replace(/\r\n/g, "\n").trim();
}

function nullIfEmpty(value: string): string | null {
  return value === "" ? null : value;
}

function cleanNumberText(raw: string): string {
  return toLatinDigits(raw)
    .replace(/[,\s٬،]/g, "")
    .replace(/[٫\u066B]/g, ".");
}

function parseDecimal(raw: string): number | null {
  const cleaned = cleanNumberText(raw);
  if (cleaned === "" || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function hasAtMostDecimals(value: number, decimals: number): boolean {
  const factor = 10 ** decimals;
  return Math.abs(Math.round(value * factor) - value * factor) < 1e-6;
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toPersianNumber(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/** Whole currency amount (unit price or discount). Empty means zero when allowEmpty. */
export function parseInvoiceMoney(
  raw: string | number | null | undefined,
  label: string,
  allowEmpty = false,
): number {
  const cleaned = cleanNumberText(String(raw ?? ""));
  if (cleaned === "") {
    if (allowEmpty) return 0;
    throw new AppError(`${label} را وارد کنید.`);
  }
  if (!/^\d+$/.test(cleaned)) throw new AppError(`${label} باید عدد صحیح باشد (بدون اعشار).`);
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value > MAX_PRICE) throw new AppError(`${label} خیلی بزرگ است.`);
  return value;
}

/** Percent between 0 and 100 with at most two decimals. */
export function parseInvoicePercent(raw: string | number | null | undefined, label: string): number {
  const value = parseDecimal(String(raw ?? ""));
  if (value === null) throw new AppError(`${label} باید عدد بین ۰ تا ۱۰۰ باشد.`);
  if (value > 100) throw new AppError(`${label} نباید بیشتر از ۱۰۰ باشد.`);
  if (!hasAtMostDecimals(value, 2)) throw new AppError(`${label} حداکثر دو رقم اعشار دارد.`);
  return value;
}

function parseQuantity(raw: string, prefix: string): number {
  if (raw.trim() === "") throw new AppError(`${prefix}تعداد را وارد کنید.`);
  const value = parseDecimal(raw);
  if (value === null) throw new AppError(`${prefix}تعداد باید عدد مثبت باشد.`);
  if (value <= 0) throw new AppError(`${prefix}تعداد باید بیشتر از صفر باشد.`);
  if (value > MAX_QUANTITY) throw new AppError(`${prefix}تعداد خیلی بزرگ است.`);
  if (!hasAtMostDecimals(value, 3)) throw new AppError(`${prefix}تعداد حداکثر سه رقم اعشار دارد.`);
  return value;
}

/**
 * Turns a job amount into invoice line quantity and unit price so that
 * quantity × unitPrice = amount exactly. If the amount does not divide by the
 * quantity, one unit with the whole amount is used.
 */
export function prefillFromJobAmount(amount: number, quantity: number): { quantity: number; unitPrice: number } {
  const safeAmount = Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0;
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  if (safeAmount > 0 && Number.isInteger(safeAmount / safeQty)) {
    return { quantity: safeQty, unitPrice: safeAmount / safeQty };
  }
  return { quantity: 1, unitPrice: safeAmount };
}

// ---------- invoice input ----------

export type InvoiceLineFormRaw = {
  itemId: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountPercent: string;
};

export type InvoiceFormRaw = {
  customerId: string;
  issueDate: string;
  dueDate: string;
  orderId: string;
  jobId: string;
  notes: string;
  discountAmount: string;
  /** Empty means «use the VAT percent of the settings». */
  taxRate: string;
  lines: InvoiceLineFormRaw[];
};

export type InvoiceLineData = {
  itemId: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
};

export type InvoiceData = {
  customerId: string;
  issueDate: string;
  /** null means «issue date + payment terms of the customer». */
  dueDate: string | null;
  orderId: string | null;
  jobId: string | null;
  notes: string | null;
  discountAmount: number;
  /** null means «use the VAT percent of the settings». */
  taxRate: number | null;
  lines: InvoiceLineData[];
};

const LINE_FIELDS: (keyof InvoiceLineFormRaw)[] = [
  "itemId",
  "description",
  "quantity",
  "unit",
  "unitPrice",
  "discountPercent",
];

/** Reads the lines JSON that the invoice form sends in a hidden field. */
export function parseInvoiceLinesJson(raw: unknown): InvoiceLineFormRaw[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("اطلاعات سطرهای صورتحساب خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("اطلاعات سطرهای صورتحساب خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (parsed.length > MAX_INVOICE_LINES + 1) {
    throw new AppError(`هر صورتحساب حداکثر ${toPersianNumber(MAX_INVOICE_LINES)} سطر می‌تواند داشته باشد.`);
  }
  return parsed.map((entry) => {
    const source = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const line = {} as InvoiceLineFormRaw;
    for (const field of LINE_FIELDS) {
      const value = source[field];
      line[field] =
        typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
    }
    return line;
  });
}

export function validateInvoiceInput(raw: InvoiceFormRaw): InvoiceData {
  const customerId = (raw.customerId ?? "").trim();
  if (customerId === "") throw new AppError("مشتری را انتخاب کنید.");

  const issueDate = (raw.issueDate ?? "").trim();
  if (!isIsoDate(issueDate)) throw new AppError("تاریخ صدور معتبر نیست.");

  const dueDateRaw = (raw.dueDate ?? "").trim();
  let dueDate: string | null = null;
  if (dueDateRaw !== "") {
    if (!isIsoDate(dueDateRaw)) throw new AppError("تاریخ سرسید معتبر نیست.");
    if (dueDateRaw < issueDate) throw new AppError("تاریخ سرسید نباید قبل از تاریخ صدور باشد.");
    dueDate = dueDateRaw;
  }

  const notes = nullIfEmpty(cleanMultiline(raw.notes));
  if (notes && notes.length > 1000) throw new AppError("توضیحات حداکثر ۱۰۰۰ نویسه است.");

  const discountAmount = parseInvoiceMoney(raw.discountAmount, "تخفیف کل", true);
  const taxRateRaw = String(raw.taxRate ?? "").trim();
  const taxRate = taxRateRaw === "" ? null : parseInvoicePercent(taxRateRaw, "درصد مالیات");

  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  if (rawLines.length === 0) throw new AppError("حداقل یک سطر به صورتحساب اضافه کنید.");
  if (rawLines.length > MAX_INVOICE_LINES) {
    throw new AppError(`هر صورتحساب حداکثر ${toPersianNumber(MAX_INVOICE_LINES)} سطر می‌تواند داشته باشد.`);
  }

  const lines: InvoiceLineData[] = rawLines.map((line, index) => {
    const prefix = `سطر ${toPersianNumber(index + 1)}: `;

    const itemId = (line.itemId ?? "").trim() || null;
    const description = cleanText(line.description ?? "");
    if (description.length > 300) throw new AppError(`${prefix}شرح حداکثر ۳۰۰ نویسه است.`);
    if (itemId === null && description === "") {
      throw new AppError(`${prefix}کالا را انتخاب کنید یا شرح آزاد بنویسید.`);
    }

    const quantity = parseQuantity(line.quantity ?? "", prefix);
    const unitPrice = parseInvoiceMoney(line.unitPrice, `${prefix}قیمت واحد`);
    const discountRaw = String(line.discountPercent ?? "").trim();
    const discountPercent =
      discountRaw === "" ? 0 : parseInvoicePercent(discountRaw, `${prefix}درصد تخفیف سطر`);

    const unitRaw = (line.unit ?? "").trim();
    const unit = unitRaw === "" ? "piece" : unitRaw;
    if (!CATALOG_UNITS.some((option) => option.key === unit)) {
      throw new AppError(`${prefix}واحد معتبر نیست.`);
    }

    return { itemId, description, unit, quantity, unitPrice, discountPercent };
  });

  return {
    customerId,
    issueDate,
    dueDate,
    orderId: (raw.orderId ?? "").trim() || null,
    jobId: (raw.jobId ?? "").trim() || null,
    notes,
    discountAmount,
    taxRate,
    lines,
  };
}

// ---------- payment input ----------

export type PaymentFormRaw = {
  amount?: string;
  paidOn?: string;
  method?: string;
  reference?: string;
  chequeDueDate?: string;
  notes?: string;
};

export type PaymentData = {
  amount: number;
  paidOn: string;
  method: PaymentMethod;
  reference: string | null;
  chequeDueDate: string | null;
  notes: string | null;
};

export function validatePaymentInput(raw: PaymentFormRaw, today: string): PaymentData {
  const amount = parseInvoiceMoney(raw.amount, "مبلغ پرداخت");
  if (amount <= 0) throw new AppError("مبلغ پرداخت باید بیشتر از صفر باشد.");

  const paidOn = (raw.paidOn ?? "").trim() || today;
  if (!isIsoDate(paidOn)) throw new AppError("تاریخ پرداخت معتبر نیست.");

  const method = (raw.method ?? "").trim();
  if (!isPaymentMethod(method)) throw new AppError("روش پرداخت را انتخاب کنید.");

  const reference = nullIfEmpty(cleanText(raw.reference));
  if (reference && reference.length > 100) throw new AppError("شماره پیگیری / شماره چک حداکثر ۱۰۰ نویسه است.");

  let chequeDueDate: string | null = null;
  if (method === "cheque") {
    const dueRaw = (raw.chequeDueDate ?? "").trim();
    if (dueRaw === "") throw new AppError("تاریخ سرسید چک را وارد کنید.");
    if (!isIsoDate(dueRaw)) throw new AppError("تاریخ سرسید چک معتبر نیست.");
    if (dueRaw < paidOn) throw new AppError("تاریخ سرسید چک نباید قبل از تاریخ پرداخت باشد.");
    chequeDueDate = dueRaw;
  }

  const notes = nullIfEmpty(cleanMultiline(raw.notes));
  if (notes && notes.length > 500) throw new AppError("توضیحات پرداخت حداکثر ۵۰۰ نویسه است.");

  return { amount, paidOn, method, reference, chequeDueDate, notes };
}

export type ReturnPaymentRaw = { returnedOn?: string; note?: string };

export type ReturnPaymentData = { returnedOn: string; note: string | null };

export function validateReturnPaymentInput(
  raw: ReturnPaymentRaw,
  today: string,
  paidOn: string,
): ReturnPaymentData {
  const returnedOn = (raw.returnedOn ?? "").trim() || today;
  if (!isIsoDate(returnedOn)) throw new AppError("تاریخ برگشت معتبر نیست.");
  if (returnedOn < paidOn) throw new AppError("تاریخ برگشت نباید قبل از تاریخ پرداخت باشد.");

  const note = nullIfEmpty(cleanMultiline(raw.note));
  if (note && note.length > 300) throw new AppError("توضیح برگشت حداکثر ۳۰۰ نویسه است.");

  return { returnedOn, note };
}

export function validateInvoiceStatusNote(raw: string | null | undefined): string | null {
  const note = (raw ?? "").trim();
  if (note.length > 300) throw new AppError("یادداشت حداکثر ۳۰۰ نویسه است.");
  return note || null;
}
