import { isIsoDate, todayIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";
import { isManualTransactionType, type TransactionType } from "./status";

export const MAX_QUANTITY = 1_000_000_000_000;

// ---------- quantities ----------

/** Turns a quantity text into a plain number text (Latin digits, dot decimal, no separators). */
function cleanQuantityText(raw: string | number | null | undefined): string {
  return toLatinDigits(String(raw ?? ""))
    .replace(/[,\s٬،]/g, "")
    .replace(/[٫\u066B]/g, ".");
}

/**
 * Parses a positive quantity (in, out, return). Persian digits and separators are
 * accepted; at most three decimals.
 */
export function parsePositiveQuantity(raw: string | number | null | undefined, label = "تعداد"): number {
  const cleaned = cleanQuantityText(raw);
  if (cleaned === "") throw new AppError(`${label} را وارد کنید.`);
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) {
    throw new AppError(`${label} باید عدد مثبت باشد (حداکثر ۳ رقم اعشار).`);
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_QUANTITY) {
    throw new AppError(`${label} باید عدد مثبت باشد (حداکثر ۳ رقم اعشار).`);
  }
  return Math.round(value * 1000) / 1000;
}

/** Parses a counted stock level (adjust): zero or more, up to three decimals. */
export function parseCountedQuantity(raw: string | number | null | undefined): number {
  const cleaned = cleanQuantityText(raw);
  if (cleaned === "") throw new AppError("موجودی شمارش‌شده را وارد کنید.");
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) {
    throw new AppError("موجودی شمارش‌شده باید عدد صفر یا بیشتر باشد (حداکثر ۳ رقم اعشار).");
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0 || value > MAX_QUANTITY) {
    throw new AppError("موجودی شمارش‌شده باید عدد صفر یا بیشتر باشد (حداکثر ۳ رقم اعشار).");
  }
  return Math.round(value * 1000) / 1000;
}

// ---------- warehouse ----------

export type WarehouseInputRaw = { name?: string; description?: string };

export function validateWarehouseInput(raw: WarehouseInputRaw): {
  name: string;
  description: string | null;
} {
  const name = (raw.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new AppError("نام انبار را بنویسید.");
  if (name.length > 100) throw new AppError("نام انبار حداکثر ۱۰۰ نویسه است.");

  const description = (raw.description ?? "").trim().replace(/\r\n/g, "\n") || null;
  if (description && description.length > 300) throw new AppError("توضیح انبار حداکثر ۳۰۰ نویسه است.");

  return { name, description };
}

// ---------- transaction ----------

export type TransactionInputRaw = {
  itemId?: string;
  warehouseId?: string;
  type?: string;
  quantity?: string | number;
  countedQuantity?: string | number;
  occurredOn?: string;
  note?: string;
  orderId?: string;
  jobId?: string;
};

export type TransactionData = {
  type: TransactionType;
  itemId: string;
  warehouseId: string;
  /** Positive amount typed by the user (null for an adjustment). */
  quantity: number | null;
  /** Counted stock of an adjustment (null for other types). */
  countedQuantity: number | null;
  occurredOn: string;
  note: string | null;
  orderId: string | null;
  jobId: string | null;
};

export function validateTransactionInput(
  raw: TransactionInputRaw,
  today: string = todayIsoDate(),
): TransactionData {
  const type = (raw.type ?? "").trim();
  if (!isManualTransactionType(type)) throw new AppError("نوع گردش را از فهرست انتخاب کنید.");

  const itemId = (raw.itemId ?? "").trim();
  if (!itemId) throw new AppError("کالا را انتخاب کنید.");

  const warehouseId = (raw.warehouseId ?? "").trim();
  if (!warehouseId) throw new AppError("انبار را انتخاب کنید.");

  let quantity: number | null = null;
  let countedQuantity: number | null = null;
  if (type === "adjust") {
    countedQuantity = parseCountedQuantity(raw.countedQuantity);
  } else {
    quantity = parsePositiveQuantity(raw.quantity);
  }

  let occurredOn = (raw.occurredOn ?? "").trim();
  if (occurredOn === "") {
    occurredOn = today;
  } else if (!isIsoDate(occurredOn)) {
    throw new AppError("تاریخ گردش معتبر نیست.");
  }

  const note = (raw.note ?? "").trim() || null;
  if (note && note.length > 500) throw new AppError("توضیح گردش حداکثر ۵۰۰ نویسه است.");

  const orderId = (raw.orderId ?? "").trim() || null;
  const jobId = (raw.jobId ?? "").trim() || null;

  return { type, itemId, warehouseId, quantity, countedQuantity, occurredOn, note, orderId, jobId };
}

export function validateReversalNote(raw: string): string | null {
  const note = (raw ?? "").trim();
  if (note.length > 300) throw new AppError("توضیح حداکثر ۳۰۰ نویسه است.");
  return note || null;
}
