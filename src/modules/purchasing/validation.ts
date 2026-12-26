import { isIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import {
  normalizeMobile,
  normalizePhone,
  toLatinDigits,
} from "../customers/validation";

// ---------- statuses ----------

export const PURCHASE_STATUSES = [
  { key: "draft", label: "پیش‌نویس" },
  { key: "ordered", label: "سفارش خرید" },
  { key: "received", label: "دریافت‌شده" },
  { key: "cancelled", label: "لغو‌شده" },
] as const;

export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number]["key"];

export function purchaseStatusLabel(status: string): string {
  return PURCHASE_STATUSES.find((item) => item.key === status)?.label ?? status;
}

export function isPurchaseStatus(value: string): value is PurchaseStatus {
  return PURCHASE_STATUSES.some((item) => item.key === value);
}

/** Allowed status changes. «لغو‌شده» is final. */
export const PURCHASE_TRANSITIONS: Record<PurchaseStatus, PurchaseStatus[]> = {
  draft: ["ordered", "received", "cancelled"],
  ordered: ["received", "cancelled", "draft"],
  received: ["cancelled"],
  cancelled: [],
};

export function allowedPurchaseTransitions(from: string): PurchaseStatus[] {
  if (!isPurchaseStatus(from)) return [];
  return PURCHASE_TRANSITIONS[from];
}

export function canPurchaseTransition(from: string, to: string): boolean {
  if (!isPurchaseStatus(from) || !isPurchaseStatus(to)) return false;
  return PURCHASE_TRANSITIONS[from].includes(to);
}

// ---------- numbers & text ----------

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

/** Whole currency amount (unit price or discount). Zero is allowed; empty means zero when allowEmpty. */
export function parsePurchaseMoney(raw: string | number | null | undefined, label: string, allowEmpty = false): number {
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

/** Percent between 0 and 100 with at most two decimals. Empty is an error. */
export function parsePurchasePercent(raw: string | number | null | undefined, label: string): number {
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toPersianNumber(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

// ---------- supplier ----------

export type SupplierInputRaw = {
  type?: string;
  name?: string;
  economicCode?: string;
  contactPerson?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  city?: string;
  address?: string;
  paymentTerms?: string;
  notes?: string;
  isActive?: boolean;
  itemIds?: string[];
};

export type SupplierData = {
  type: "individual" | "company";
  name: string;
  economicCode: string | null;
  contactPerson: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  paymentTerms: string | null;
  notes: string | null;
  isActive: boolean;
  itemIds: string[];
};

export function validateSupplierInput(raw: SupplierInputRaw): SupplierData {
  const type = raw.type === "company" ? "company" : raw.type === "individual" ? "individual" : null;
  if (!type) throw new AppError("نوع تأمین‌کننده را انتخاب کنید.");

  const name = cleanText(raw.name);
  if (name === "") {
    throw new AppError(
      type === "company" ? "نام شرکت را وارد کنید." : "نام و نام خانوادگی را وارد کنید.",
    );
  }
  if (name.length < 2) throw new AppError("نام تأمین‌کننده باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 200) throw new AppError("نام تأمین‌کننده خیلی بلند است.");

  // شناسه ملی / کد اقتصادی only for companies.
  let economicCode: string | null = null;
  if (type === "company") {
    const code = toLatinDigits(cleanText(raw.economicCode)).replace(/[\s-]/g, "");
    if (code !== "") {
      if (!/^\d{10,14}$/.test(code)) {
        throw new AppError("شناسه ملی یا کد اقتصادی باید ۱۰ تا ۱۴ رقم باشد.");
      }
      economicCode = code;
    }
  }

  const contactPerson = nullIfEmpty(cleanText(raw.contactPerson));
  if (contactPerson && contactPerson.length > 120) throw new AppError("نام شخص رابط خیلی بلند است.");

  const phone = nullIfEmpty(normalizePhone(raw.phone ?? ""));
  if (phone && !/^\+?\d{7,15}$/.test(phone)) throw new AppError("شماره تلفن معتبر نیست.");

  const mobile = nullIfEmpty(normalizeMobile(raw.mobile ?? ""));
  if (mobile && !/^09\d{9}$/.test(mobile)) {
    throw new AppError("شماره موبایل معتبر نیست. باید ۱۱ رقم باشد و با ۰۹ شروع شود.");
  }

  const email = nullIfEmpty(cleanText(raw.email).toLowerCase());
  if (email && (!EMAIL_RE.test(email) || email.length > 200)) throw new AppError("ایمیل معتبر نیست.");

  const city = nullIfEmpty(cleanText(raw.city));
  if (city && city.length > 100) throw new AppError("نام شهر خیلی بلند است.");

  const address = nullIfEmpty(cleanMultiline(raw.address));
  if (address && address.length > 1000) throw new AppError("آدرس خیلی بلند است.");

  const paymentTerms = nullIfEmpty(cleanMultiline(raw.paymentTerms));
  if (paymentTerms && paymentTerms.length > 500) throw new AppError("شرایط پرداخت حداکثر ۵۰۰ نویسه است.");

  const notes = nullIfEmpty(cleanMultiline(raw.notes));
  if (notes && notes.length > 2000) throw new AppError("توضیحات خیلی بلند است.");

  const itemIds = [...new Set((raw.itemIds ?? []).map((id) => (id ?? "").trim()).filter(Boolean))];
  if (itemIds.length > 500) throw new AppError("تعداد کالاهای این تأمین‌کننده خیلی زیاد است.");

  return {
    type,
    name,
    economicCode,
    contactPerson,
    phone,
    mobile,
    email,
    city,
    address,
    paymentTerms,
    notes,
    isActive: raw.isActive !== false,
    itemIds,
  };
}

// ---------- purchase invoice ----------

export type InvoiceLineFormRaw = {
  /** Id of an existing line while editing; empty for a new line. */
  id: string;
  itemId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  warehouseId: string;
};

export type InvoiceFormRaw = {
  supplierId: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  warehouseId: string;
  notes: string;
  discountAmount: string;
  /** Empty means «use the VAT percent of the settings». */
  taxRate: string;
  lines: InvoiceLineFormRaw[];
};

export type InvoiceLineData = {
  id: string | null;
  itemId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  /** Empty when the line uses the invoice warehouse. */
  warehouseId: string | null;
};

export type InvoiceData = {
  supplierId: string;
  supplierInvoiceNumber: string | null;
  invoiceDate: string;
  warehouseId: string;
  notes: string | null;
  discountAmount: number;
  /** null means «use the VAT percent of the settings». */
  taxRate: number | null;
  lines: InvoiceLineData[];
};

const LINE_FIELDS: (keyof InvoiceLineFormRaw)[] = [
  "id",
  "itemId",
  "description",
  "quantity",
  "unitPrice",
  "discountPercent",
  "warehouseId",
];

/** Reads the lines JSON that the invoice form sends in a hidden field. */
export function parseInvoiceLinesJson(raw: unknown): InvoiceLineFormRaw[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("اطلاعات سطرهای فاکتور خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("اطلاعات سطرهای فاکتور خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (parsed.length > MAX_INVOICE_LINES + 1) {
    throw new AppError(`هر فاکتور حداکثر ${toPersianNumber(MAX_INVOICE_LINES)} سطر می‌تواند داشته باشد.`);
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
  const supplierId = (raw.supplierId ?? "").trim();
  if (supplierId === "") throw new AppError("تأمین‌کننده را انتخاب کنید.");

  const warehouseId = (raw.warehouseId ?? "").trim();
  if (warehouseId === "") throw new AppError("انبار پیش‌فرض فاکتور را انتخاب کنید.");

  const invoiceDate = (raw.invoiceDate ?? "").trim();
  if (!isIsoDate(invoiceDate)) throw new AppError("تاریخ فاکتور معتبر نیست.");

  const supplierInvoiceNumber = nullIfEmpty(cleanText(raw.supplierInvoiceNumber));
  if (supplierInvoiceNumber && supplierInvoiceNumber.length > 60) {
    throw new AppError("شماره فاکتور تأمین‌کننده حداکثر ۶۰ نویسه است.");
  }

  const notes = nullIfEmpty(cleanMultiline(raw.notes));
  if (notes && notes.length > 1000) throw new AppError("توضیحات حداکثر ۱۰۰۰ نویسه است.");

  const discountAmount = parsePurchaseMoney(raw.discountAmount, "تخفیف کل", true);
  const taxRateRaw = String(raw.taxRate ?? "").trim();
  const taxRate = taxRateRaw === "" ? null : parsePurchasePercent(taxRateRaw, "درصد مالیات");

  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  if (rawLines.length === 0) throw new AppError("حداقل یک سطر به فاکتور اضافه کنید.");
  if (rawLines.length > MAX_INVOICE_LINES) {
    throw new AppError(`هر فاکتور حداکثر ${toPersianNumber(MAX_INVOICE_LINES)} سطر می‌تواند داشته باشد.`);
  }

  const lines: InvoiceLineData[] = rawLines.map((line, index) => {
    const prefix = `سطر ${toPersianNumber(index + 1)}: `;

    const itemId = (line.itemId ?? "").trim();
    if (itemId === "") throw new AppError(`${prefix}کالا را انتخاب کنید.`);

    const description = cleanText(line.description ?? "");
    if (description.length > 300) throw new AppError(`${prefix}شرح حداکثر ۳۰۰ نویسه است.`);

    const quantity = parseQuantity(line.quantity ?? "", prefix);
    const unitPrice = parsePurchaseMoney(line.unitPrice, `${prefix}قیمت واحد`);
    const discountRaw = String(line.discountPercent ?? "").trim();
    const discountPercent = discountRaw === "" ? 0 : parsePurchasePercent(discountRaw, `${prefix}درصد تخفیف سطر`);
    const lineWarehouseId = (line.warehouseId ?? "").trim() || null;

    return {
      id: (line.id ?? "").trim() || null,
      itemId,
      description,
      quantity,
      unitPrice,
      discountPercent,
      warehouseId: lineWarehouseId,
    };
  });

  return {
    supplierId,
    supplierInvoiceNumber,
    invoiceDate,
    warehouseId,
    notes,
    discountAmount,
    taxRate,
    lines,
  };
}

export function validateStatusNote(raw: string | null | undefined): string | null {
  const note = (raw ?? "").trim();
  if (note.length > 300) throw new AppError("یادداشت حداکثر ۳۰۰ نویسه است.");
  return note || null;
}
