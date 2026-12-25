import { isIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";
import type { DiscountType } from "./pricing";

// ---------- statuses ----------

export const QUOTE_STATUSES = [
  { key: "draft", label: "پیش‌نویس" },
  { key: "sent", label: "ارسال‌شده" },
  { key: "approved", label: "تأیید مشتری" },
  { key: "rejected", label: "رد‌شده" },
  { key: "expired", label: "منقضی" },
  { key: "converted", label: "تبدیل‌شده به سفارش" },
] as const;

export type QuoteStatus = (typeof QUOTE_STATUSES)[number]["key"];

export function quoteStatusLabel(status: string): string {
  return QUOTE_STATUSES.find((item) => item.key === status)?.label ?? status;
}

export function isQuoteStatus(value: string): value is QuoteStatus {
  return QUOTE_STATUSES.some((item) => item.key === value);
}

/** Which status changes are allowed from each status. */
export const STATUS_TRANSITIONS: Record<QuoteStatus, QuoteStatus[]> = {
  draft: ["sent", "approved", "rejected"],
  sent: ["approved", "rejected", "expired", "draft"],
  // «تبدیل‌شده به سفارش» only happens through converting the quote to an order (orders module).
  approved: ["expired"],
  rejected: ["draft"],
  expired: ["draft", "sent"],
  converted: [],
};

export function allowedTransitions(from: string): QuoteStatus[] {
  if (!isQuoteStatus(from)) return [];
  return STATUS_TRANSITIONS[from];
}

export function canTransition(from: string, to: string): boolean {
  if (!isQuoteStatus(from) || !isQuoteStatus(to)) return false;
  return STATUS_TRANSITIONS[from].includes(to);
}

export const COLOR_MODES = [
  { key: "one", label: "یک‌رو" },
  { key: "two", label: "دورو" },
] as const;

export type ColorMode = (typeof COLOR_MODES)[number]["key"];

export function colorModeLabel(mode: string | null | undefined): string {
  return COLOR_MODES.find((item) => item.key === mode)?.label ?? "";
}

export const MAX_QUOTE_LINES = 100;
export const MAX_QUANTITY = 1_000_000;
export const MAX_PRICE = 1_000_000_000_000;

// ---------- numbers ----------

function cleanNumberText(raw: string): string {
  return toLatinDigits(raw)
    .replace(/[,\s٬،]/g, "")
    .replace(/٫/g, ".");
}

/** Parses a positive decimal or zero. Accepts Persian digits, separators and «٫». */
export function parseDecimal(raw: string): number | null {
  const cleaned = cleanNumberText(raw);
  if (cleaned === "" || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function hasAtMostDecimals(value: number, decimals: number): boolean {
  const factor = 10 ** decimals;
  return Math.abs(Math.round(value * factor) - value * factor) < 1e-6;
}

/** Parses a whole currency amount (unit price). Zero is allowed. */
export function parseMoneyInput(raw: string, label: string): number {
  const cleaned = cleanNumberText(raw);
  if (cleaned === "") throw new AppError(`${label} را وارد کنید.`);
  if (!/^\d+$/.test(cleaned)) throw new AppError(`${label} باید عدد صحیح باشد (بدون اعشار).`);
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value > MAX_PRICE) {
    throw new AppError(`${label} خیلی بزرگ است.`);
  }
  return value;
}

/** Parses a percent between 0 and 100 with at most two decimals. Empty means zero. */
export function parsePercentInput(raw: string, label: string): number {
  if (raw.trim() === "") return 0;
  const value = parseDecimal(raw);
  if (value === null) throw new AppError(`${label} باید عدد بین ۰ تا ۱۰۰ باشد.`);
  if (value > 100) throw new AppError(`${label} نباید بیشتر از ۱۰۰ باشد.`);
  if (!hasAtMostDecimals(value, 2)) throw new AppError(`${label} حداکثر دو رقم اعشار دارد.`);
  return value;
}

function parseQuantity(raw: string, errorPrefix: string): number {
  if (raw.trim() === "") throw new AppError(`${errorPrefix}تعداد را وارد کنید.`);
  const value = parseDecimal(raw);
  if (value === null) throw new AppError(`${errorPrefix}تعداد باید عدد مثبت باشد.`);
  if (value <= 0) throw new AppError(`${errorPrefix}تعداد باید بیشتر از صفر باشد.`);
  if (value > MAX_QUANTITY) throw new AppError(`${errorPrefix}تعداد خیلی بزرگ است.`);
  if (!hasAtMostDecimals(value, 3)) {
    throw new AppError(`${errorPrefix}تعداد حداکثر سه رقم اعشار دارد.`);
  }
  return value;
}

function cleanText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function cleanMultiline(value: string): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function nullIfEmpty(value: string): string | null {
  return value === "" ? null : value;
}

// ---------- quote input ----------

export type QuoteLineFormRaw = {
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
};

export type QuoteFormRaw = {
  customerId: string;
  priceListId: string;
  issueDate: string;
  validUntil: string;
  notes: string;
  discountType: string;
  discountValue: string;
  lines: QuoteLineFormRaw[];
};

export type QuoteLineData = {
  itemId: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  wastePercent: number;
  priceReason: string;
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: ColorMode | null;
  colorCount: number | null;
  postPress: string | null;
};

export type QuoteData = {
  customerId: string;
  priceListId: string;
  issueDate: string;
  validUntil: string | null;
  notes: string | null;
  discountType: DiscountType;
  /** Amount in currency, or percent * 100 (basis points) when discountType is "percent". */
  discountValue: number;
  lines: QuoteLineData[];
};

const LINE_FIELDS: (keyof QuoteLineFormRaw)[] = [
  "itemId",
  "description",
  "quantity",
  "unitPrice",
  "discountPercent",
  "wastePercent",
  "priceReason",
  "printSize",
  "paperType",
  "grammage",
  "colorMode",
  "colorCount",
  "postPress",
];

/** Reads the lines JSON that the quote form sends in a hidden field. */
export function parseQuoteLinesJson(raw: unknown): QuoteLineFormRaw[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("اطلاعات سطرهای پیش‌فاکتور خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("اطلاعات سطرهای پیش‌فاکتور خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (parsed.length > MAX_QUOTE_LINES + 1) {
    throw new AppError(`هر پیش‌فاکتور حداکثر ${MAX_QUOTE_LINES} سطر می‌تواند داشته باشد.`);
  }
  return parsed.map((entry) => {
    const source = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const line = {} as QuoteLineFormRaw;
    for (const field of LINE_FIELDS) {
      const value = source[field];
      line[field] = typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
    }
    return line;
  });
}

export function validateQuoteInput(raw: QuoteFormRaw): QuoteData {
  const customerId = (raw.customerId ?? "").trim();
  if (customerId === "") throw new AppError("مشتری را انتخاب کنید.");

  const priceListId = (raw.priceListId ?? "").trim();
  if (priceListId === "") throw new AppError("لیست قیمت را انتخاب کنید.");

  const issueDate = (raw.issueDate ?? "").trim();
  if (!isIsoDate(issueDate)) throw new AppError("تاریخ صدور معتبر نیست.");

  const validUntilRaw = (raw.validUntil ?? "").trim();
  let validUntil: string | null = null;
  if (validUntilRaw !== "") {
    if (!isIsoDate(validUntilRaw)) throw new AppError("تاریخ اعتبار معتبر نیست.");
    if (validUntilRaw < issueDate) {
      throw new AppError("تاریخ اعتبار نباید قبل از تاریخ صدور باشد.");
    }
    validUntil = validUntilRaw;
  }

  const notes = nullIfEmpty(cleanMultiline(raw.notes ?? ""));
  if (notes && notes.length > 1000) throw new AppError("توضیحات حداکثر ۱۰۰۰ حرف است.");

  const discountTypeRaw = (raw.discountType ?? "amount").trim();
  if (discountTypeRaw !== "amount" && discountTypeRaw !== "percent") {
    throw new AppError("نوع تخفیف معتبر نیست.");
  }
  const discountType: DiscountType = discountTypeRaw;

  let discountValue: number;
  if (discountType === "percent") {
    discountValue = Math.round(parsePercentInput(raw.discountValue ?? "", "درصد تخفیف کل") * 100);
  } else {
    const rawAmount = (raw.discountValue ?? "").trim();
    discountValue = rawAmount === "" ? 0 : parseMoneyInput(rawAmount, "تخفیف کل");
  }

  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  if (rawLines.length === 0) throw new AppError("حداقل یک سطر به پیش‌فاکتور اضافه کنید.");
  if (rawLines.length > MAX_QUOTE_LINES) {
    throw new AppError(`هر پیش‌فاکتور حداکثر ${MAX_QUOTE_LINES} سطر می‌تواند داشته باشد.`);
  }

  const lines: QuoteLineData[] = rawLines.map((line, index) => {
    const prefix = `سطر ${toPersianNumber(index + 1)}: `;

    const itemId = (line.itemId ?? "").trim();
    if (itemId === "") throw new AppError(`${prefix}کالا یا خدمت را انتخاب کنید.`);

    const description = cleanText(line.description ?? "");
    if (description.length > 300) throw new AppError(`${prefix}شرح حداکثر ۳۰۰ حرف است.`);

    const quantity = parseQuantity(line.quantity ?? "", prefix);
    const unitPrice = parseMoneyInput(line.unitPrice ?? "", `${prefix}قیمت واحد`);
    const discountPercent = parsePercentInput(line.discountPercent ?? "", `${prefix}درصد تخفیف سطر`);
    const wastePercent = parsePercentInput(line.wastePercent ?? "", `${prefix}درصد ضایعات`);

    const priceReason = cleanText(line.priceReason ?? "");
    if (priceReason.length > 300) throw new AppError(`${prefix}دلیل تغییر قیمت حداکثر ۳۰۰ حرف است.`);

    const printSize = nullIfEmpty(cleanText(line.printSize ?? ""));
    if (printSize && printSize.length > 60) throw new AppError(`${prefix}ابعاد حداکثر ۶۰ حرف است.`);

    const paperType = nullIfEmpty(cleanText(line.paperType ?? ""));
    if (paperType && paperType.length > 80) throw new AppError(`${prefix}نوع کاغذ حداکثر ۸۰ حرف است.`);

    const postPress = nullIfEmpty(cleanText(line.postPress ?? ""));
    if (postPress && postPress.length > 200) throw new AppError(`${prefix}خدمات پس از چاپ حداکثر ۲۰۰ حرف است.`);

    let grammage: number | null = null;
    if ((line.grammage ?? "").trim() !== "") {
      const parsed = parseDecimal(line.grammage);
      if (parsed === null || !Number.isInteger(parsed) || parsed < 30 || parsed > 1000) {
        throw new AppError(`${prefix}گراماژ باید عدد صحیح بین ۳۰ تا ۱۰۰۰ باشد.`);
      }
      grammage = parsed;
    }

    let colorMode: ColorMode | null = null;
    if ((line.colorMode ?? "").trim() !== "") {
      const mode = line.colorMode.trim();
      if (mode !== "one" && mode !== "two") {
        throw new AppError(`${prefix}رنگ باید یک‌رو یا دورو باشد.`);
      }
      colorMode = mode;
    }

    let colorCount: number | null = null;
    if ((line.colorCount ?? "").trim() !== "") {
      const parsed = parseDecimal(line.colorCount);
      if (parsed === null || !Number.isInteger(parsed) || parsed < 1 || parsed > 12) {
        throw new AppError(`${prefix}تعداد رنگ باید عدد صحیح بین ۱ تا ۱۲ باشد.`);
      }
      colorCount = parsed;
    }

    return {
      itemId,
      description,
      quantity,
      unitPrice,
      discountPercent,
      wastePercent,
      priceReason,
      printSize,
      paperType,
      grammage,
      colorMode,
      colorCount,
      postPress,
    };
  });

  return {
    customerId,
    priceListId,
    issueDate,
    validUntil,
    notes,
    discountType,
    discountValue,
    lines,
  };
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toPersianNumber(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}
