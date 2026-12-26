import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";

export { toLatinDigits };

// ---------- fixed lists ----------

export const CATEGORY_KINDS = [
  { key: "paper", label: "کاغذ" },
  { key: "postpress", label: "خدمات پس از چاپ" },
  { key: "general", label: "عمومی" },
] as const;

export type CategoryKind = (typeof CATEGORY_KINDS)[number]["key"];

export function categoryKindLabel(kind: string): string {
  return CATEGORY_KINDS.find((item) => item.key === kind)?.label ?? kind;
}

export const CATALOG_UNITS = [
  { key: "sheet", label: "برگ" },
  { key: "piece", label: "عدد" },
  { key: "sqm", label: "متر مربع" },
  { key: "kg", label: "کیلوگرم" },
  { key: "roll", label: "رول" },
] as const;

export type UnitKey = (typeof CATALOG_UNITS)[number]["key"];

export function unitLabel(unit: string): string {
  return CATALOG_UNITS.find((item) => item.key === unit)?.label ?? unit;
}

export const PAPER_TYPE_SUGGESTIONS = [
  "تحریر",
  "گلاسه",
  "کرافت",
  "مقوا",
  "ایندربرد",
  "کارتی",
  "پشت‌طوسی",
];

export const WORK_TYPE_SUGGESTIONS = [
  "سلفون",
  "یووی",
  "برش",
  "صحافی",
  "دایکات",
  "طلاکوب",
  "شماره‌زنی",
];

const CODE_RE = /^[A-Za-z0-9_-]{2,30}$/;
const MAX_PRICE = 1_000_000_000_000;

function cleanText(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function cleanMultiline(value: string | null | undefined): string {
  return (value ?? "").replace(/\r\n/g, "\n").trim();
}

function optional(value: string): string | null {
  return value === "" ? null : value;
}

// ---------- numbers ----------

/** Converts Persian digits to Latin digits and removes thousands separators and spaces. */
export function normalizeNumberText(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  return toLatinDigits(String(raw)).replace(/[,\s٬،]/g, "");
}

export function parsePriceInput(raw: string | number | null | undefined): number | null {
  const cleaned = normalizeNumberText(raw);
  if (cleaned === "" || !/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isSafeInteger(value) && value <= MAX_PRICE ? value : null;
}

/** Validates a price (whole number, zero or more). Throws a Persian error. */
export function validatePrice(raw: string | number | null | undefined, label = "قیمت"): number {
  const cleaned = normalizeNumberText(raw);
  if (cleaned === "") throw new AppError(`${label} را وارد کنید.`);
  const value = parsePriceInput(cleaned);
  if (value === null) throw new AppError(`${label} باید عدد صحیح و صفر یا بیشتر باشد.`);
  return value;
}

// ---------- category ----------

export type CategoryInputRaw = {
  name?: string;
  kind?: string;
  description?: string;
};

export type CategoryData = {
  name: string;
  kind: CategoryKind;
  description: string | null;
};

export function validateCategoryInput(raw: CategoryInputRaw): CategoryData {
  const name = cleanText(raw.name);
  if (name === "") throw new AppError("نام دسته‌بندی را وارد کنید.");
  if (name.length < 2) throw new AppError("نام دسته‌بندی باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 100) throw new AppError("نام دسته‌بندی خیلی بلند است.");

  const kind = CATEGORY_KINDS.find((item) => item.key === raw.kind)?.key;
  if (!kind) throw new AppError("نوع دسته‌بندی را انتخاب کنید.");

  const description = optional(cleanMultiline(raw.description));
  if (description && description.length > 300) throw new AppError("توضیحات دسته‌بندی خیلی بلند است.");

  return { name, kind, description };
}

// ---------- item ----------

export type ItemInputRaw = {
  code?: string;
  name?: string;
  categoryId?: string;
  unit?: string;
  basePrice?: string | number;
  description?: string;
  paperType?: string;
  grammage?: string | number;
  paperSize?: string;
  workType?: string;
  trackInventory?: boolean;
  minStock?: string | number;
  isActive?: boolean;
};

export type ItemData = {
  code: string | null;
  name: string;
  categoryId: string;
  unit: UnitKey;
  basePrice: number;
  description: string | null;
  paperType: string | null;
  grammage: number | null;
  paperSize: string | null;
  workType: string | null;
  trackInventory: boolean;
  minStock: number | null;
  isActive: boolean;
};

/**
 * Parses a stock quantity (minimum stock level): empty means "no level", otherwise
 * a number with up to three decimals. Persian digits and separators are accepted.
 */
export function parseStockLevel(raw: string | number | null | undefined): number | null {
  let cleaned = normalizeNumberText(raw).replace(/٫/g, ".").replace(/\u066B/g, ".");
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) {
    throw new AppError("حداقل موجودی باید عدد صفر یا بیشتر باشد (حداکثر ۳ رقم اعشار).");
  }
  // Persian digits may have stayed after the decimal point handling.
  cleaned = toLatinDigits(cleaned);
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000_000) {
    throw new AppError("حداقل موجودی معتبر نیست.");
  }
  return value;
}

export function validateItemInput(raw: ItemInputRaw, categoryKind: CategoryKind): ItemData {
  const name = cleanText(raw.name);
  if (name === "") throw new AppError("نام کالا یا خدمت را وارد کنید.");
  if (name.length < 2) throw new AppError("نام کالا یا خدمت باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 200) throw new AppError("نام کالا یا خدمت خیلی بلند است.");

  const categoryId = (raw.categoryId ?? "").trim();
  if (categoryId === "") throw new AppError("دسته‌بندی را انتخاب کنید.");

  const unit = CATALOG_UNITS.find((item) => item.key === raw.unit)?.key;
  if (!unit) throw new AppError("واحد را انتخاب کنید.");

  const basePrice = validatePrice(raw.basePrice, "قیمت پایه");

  let code: string | null = null;
  const codeInput = toLatinDigits(cleanText(raw.code)).toUpperCase();
  if (codeInput !== "") {
    if (!CODE_RE.test(codeInput)) {
      throw new AppError(
        "کد باید ۲ تا ۳۰ حرف انگلیسی یا رقم باشد. خط تیره و زیرخط هم مجاز است.",
      );
    }
    code = codeInput;
  }

  const description = optional(cleanMultiline(raw.description));
  if (description && description.length > 1000) throw new AppError("توضیحات خیلی بلند است.");

  // Extra fields depend on the kind of the chosen category.
  let paperType: string | null = null;
  let grammage: number | null = null;
  let paperSize: string | null = null;
  let workType: string | null = null;

  if (categoryKind === "paper") {
    paperType = optional(cleanText(raw.paperType));
    if (paperType && paperType.length > 80) throw new AppError("نوع کاغذ خیلی بلند است.");

    const gramText = normalizeNumberText(raw.grammage);
    if (gramText !== "") {
      if (!/^\d+$/.test(gramText)) throw new AppError("گراماژ باید عدد صحیح باشد.");
      const grams = Number(gramText);
      if (grams < 20 || grams > 2000) throw new AppError("گراماژ باید بین ۲۰ تا ۲۰۰۰ گرم باشد.");
      grammage = grams;
    }

    paperSize = optional(toLatinDigits(cleanText(raw.paperSize)));
    if (paperSize && paperSize.length > 60) throw new AppError("ابعاد کاغذ خیلی بلند است.");
  } else if (categoryKind === "postpress") {
    workType = optional(cleanText(raw.workType));
    if (workType && workType.length > 80) throw new AppError("نوع کار خیلی بلند است.");
  }

  const trackInventory = raw.trackInventory === true;
  const minStock = trackInventory ? parseStockLevel(raw.minStock) : null;

  return {
    code,
    name,
    categoryId,
    unit,
    basePrice,
    description,
    paperType,
    grammage,
    paperSize,
    workType,
    trackInventory,
    minStock,
    isActive: raw.isActive !== false,
  };
}

// ---------- price list ----------

export type PriceListInputRaw = {
  name?: string;
  description?: string;
};

export function validatePriceListInput(raw: PriceListInputRaw): {
  name: string;
  description: string | null;
} {
  const name = cleanText(raw.name);
  if (name === "") throw new AppError("نام لیست قیمت را وارد کنید.");
  if (name.length < 2) throw new AppError("نام لیست قیمت باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 100) throw new AppError("نام لیست قیمت خیلی بلند است.");

  const description = optional(cleanMultiline(raw.description));
  if (description && description.length > 300) throw new AppError("توضیحات لیست قیمت خیلی بلند است.");

  return { name, description };
}
