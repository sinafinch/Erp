import { isIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";
import { parseDecimal } from "../quotes/validation";

export const MAX_JOBS = 100;
export const MAX_QUANTITY = 1_000_000;
export const MAX_RUN_SIZE = 10_000_000;
export const MAX_NOTE_LENGTH = 500;

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toPersianNumber(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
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

function hasAtMostDecimals(value: number, decimals: number): boolean {
  const factor = 10 ** decimals;
  return Math.abs(Math.round(value * factor) - value * factor) < 1e-6;
}

// ---------- form input shapes ----------

export type OrderJobFormRaw = {
  description: string;
  quantity: string;
  runSize: string;
  assigneeId: string;
  printSize: string;
  paperType: string;
  grammage: string;
  colorMode: string;
  colorCount: string;
  postPress: string;
};

export type OrderFormRaw = {
  customerId: string;
  orderDate: string;
  deliveryDate: string;
  notes: string;
  jobs: OrderJobFormRaw[];
};

export type OrderConvertJobRaw = {
  assigneeId: string;
  runSize: string;
};

export type OrderConvertFormRaw = {
  deliveryDate: string;
  notes: string;
  jobs: OrderConvertJobRaw[];
};

export type JobData = {
  description: string;
  quantity: number;
  runSize: number | null;
  /** For manual orders this is required; null means the current user (quote conversion). */
  assigneeId: string | null;
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: "one" | "two" | null;
  colorCount: number | null;
  postPress: string | null;
};

export type OrderData = {
  customerId: string;
  orderDate: string;
  deliveryDate: string;
  notes: string | null;
  jobs: JobData[];
};

export type OrderConvertData = {
  deliveryDate: string;
  notes: string | null;
  jobs: { assigneeId: string | null; runSize: number | null }[];
};

const JOB_FIELDS: (keyof OrderJobFormRaw)[] = [
  "description",
  "quantity",
  "runSize",
  "assigneeId",
  "printSize",
  "paperType",
  "grammage",
  "colorMode",
  "colorCount",
  "postPress",
];

const CONVERT_FIELDS: (keyof OrderConvertJobRaw)[] = ["assigneeId", "runSize"];

function readField(source: Record<string, unknown>, field: string): string {
  const value = source[field];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** Reads the jobs JSON that the manual order form sends in a hidden field. */
export function parseOrderJobsJson(raw: unknown): OrderJobFormRaw[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("اطلاعات کارهای سفارش خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("اطلاعات کارهای سفارش خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (parsed.length > MAX_JOBS + 1) {
    throw new AppError(`هر سفارش حداکثر ${toPersianNumber(MAX_JOBS)} کار می‌تواند داشته باشد.`);
  }
  return parsed.map((entry) => {
    const source = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const job = {} as OrderJobFormRaw;
    for (const field of JOB_FIELDS) job[field] = readField(source, field);
    return job;
  });
}

/** Reads the per-job JSON that the quote conversion form sends in a hidden field. */
export function parseConvertJobsJson(raw: unknown): OrderConvertJobRaw[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("اطلاعات کارهای سفارش خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("اطلاعات کارهای سفارش خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (parsed.length > MAX_JOBS + 1) {
    throw new AppError(`هر سفارش حداکثر ${toPersianNumber(MAX_JOBS)} کار می‌تواند داشته باشد.`);
  }
  return parsed.map((entry) => {
    const source = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const job = {} as OrderConvertJobRaw;
    for (const field of CONVERT_FIELDS) job[field] = readField(source, field);
    return job;
  });
}

// ---------- field parsers ----------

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

/** Parses «تعداد برگ یا تیراژ». Empty means not set. */
export function parseRunSizeInput(raw: string, label: string): number | null {
  const cleaned = toLatinDigits(raw).replace(/[,\s٬،]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+$/.test(cleaned)) {
    throw new AppError(`${label} باید عدد صحیح باشد (بدون اعشار).`);
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 1) {
    throw new AppError(`${label} باید بیشتر از صفر باشد.`);
  }
  if (value > MAX_RUN_SIZE) throw new AppError(`${label} خیلی بزرگ است.`);
  return value;
}

/** Optional note written with a job change. Empty means no note. */
export function validateJobNote(raw: string): string | null {
  const note = nullIfEmpty(cleanMultiline(raw ?? ""));
  if (note && note.length > MAX_NOTE_LENGTH) {
    throw new AppError(`یادداشت حداکثر ${toPersianNumber(MAX_NOTE_LENGTH)} حرف است.`);
  }
  return note;
}

function parseDeliveryDate(raw: string, notBefore: string | null): string {
  const deliveryDate = (raw ?? "").trim();
  if (deliveryDate === "") throw new AppError("تاریخ تحویل توافقی را وارد کنید.");
  if (!isIsoDate(deliveryDate)) throw new AppError("تاریخ تحویل توافقی معتبر نیست.");
  if (notBefore !== null && deliveryDate < notBefore) {
    throw new AppError("تاریخ تحویل نباید قبل از تاریخ ثبت باشد.");
  }
  return deliveryDate;
}

function parseNotes(raw: string): string | null {
  const notes = nullIfEmpty(cleanMultiline(raw ?? ""));
  if (notes && notes.length > 1000) throw new AppError("توضیحات حداکثر ۱۰۰۰ حرف است.");
  return notes;
}

// ---------- validators ----------

/** Validates a manual order (without a quote) and its jobs. */
export function validateOrderInput(raw: OrderFormRaw): OrderData {
  const customerId = (raw.customerId ?? "").trim();
  if (customerId === "") throw new AppError("مشتری را انتخاب کنید.");

  const orderDate = (raw.orderDate ?? "").trim();
  if (!isIsoDate(orderDate)) throw new AppError("تاریخ ثبت معتبر نیست.");

  const deliveryDate = parseDeliveryDate(raw.deliveryDate ?? "", orderDate);
  const notes = parseNotes(raw.notes ?? "");

  const rawJobs = Array.isArray(raw.jobs) ? raw.jobs : [];
  if (rawJobs.length === 0) throw new AppError("حداقل یک کار به سفارش اضافه کنید.");
  if (rawJobs.length > MAX_JOBS) {
    throw new AppError(`هر سفارش حداکثر ${toPersianNumber(MAX_JOBS)} کار می‌تواند داشته باشد.`);
  }

  const jobs: JobData[] = rawJobs.map((job, index) => {
    const prefix = `کار ${toPersianNumber(index + 1)}: `;

    const description = cleanText(job.description ?? "");
    if (description === "") throw new AppError(`${prefix}شرح کار را بنویسید.`);
    if (description.length > 300) throw new AppError(`${prefix}شرح کار حداکثر ۳۰۰ حرف است.`);

    const quantity = parseQuantity(job.quantity ?? "", prefix);
    const runSize = parseRunSizeInput(job.runSize ?? "", `${prefix}تعداد برگ یا تیراژ`);

    const assigneeId = (job.assigneeId ?? "").trim();
    if (assigneeId === "") throw new AppError(`${prefix}مسئول کار را انتخاب کنید.`);

    const printSize = nullIfEmpty(cleanText(job.printSize ?? ""));
    if (printSize && printSize.length > 60) throw new AppError(`${prefix}ابعاد حداکثر ۶۰ حرف است.`);

    const paperType = nullIfEmpty(cleanText(job.paperType ?? ""));
    if (paperType && paperType.length > 80) throw new AppError(`${prefix}نوع کاغذ حداکثر ۸۰ حرف است.`);

    const postPress = nullIfEmpty(cleanText(job.postPress ?? ""));
    if (postPress && postPress.length > 200) {
      throw new AppError(`${prefix}خدمات پس از چاپ حداکثر ۲۰۰ حرف است.`);
    }

    let grammage: number | null = null;
    if ((job.grammage ?? "").trim() !== "") {
      const parsed = parseDecimal(job.grammage);
      if (parsed === null || !Number.isInteger(parsed) || parsed < 30 || parsed > 1000) {
        throw new AppError(`${prefix}گراماژ باید عدد صحیح بین ۳۰ تا ۱۰۰۰ باشد.`);
      }
      grammage = parsed;
    }

    let colorMode: "one" | "two" | null = null;
    if ((job.colorMode ?? "").trim() !== "") {
      const mode = job.colorMode.trim();
      if (mode !== "one" && mode !== "two") {
        throw new AppError(`${prefix}رنگ باید یک‌رو یا دورو باشد.`);
      }
      colorMode = mode;
    }

    let colorCount: number | null = null;
    if ((job.colorCount ?? "").trim() !== "") {
      const parsed = parseDecimal(job.colorCount);
      if (parsed === null || !Number.isInteger(parsed) || parsed < 1 || parsed > 12) {
        throw new AppError(`${prefix}تعداد رنگ باید عدد صحیح بین ۱ تا ۱۲ باشد.`);
      }
      colorCount = parsed;
    }

    return {
      description,
      quantity,
      runSize,
      assigneeId,
      printSize,
      paperType,
      grammage,
      colorMode,
      colorCount,
      postPress,
    };
  });

  return { customerId, orderDate, deliveryDate, notes, jobs };
}

/** Validates the form of «convert quote to order». Jobs align with the quote lines by index. */
export function validateConversionInput(raw: OrderConvertFormRaw): OrderConvertData {
  const deliveryDate = parseDeliveryDate(raw.deliveryDate ?? "", null);
  const notes = parseNotes(raw.notes ?? "");

  const rawJobs = Array.isArray(raw.jobs) ? raw.jobs : [];
  if (rawJobs.length > MAX_JOBS) {
    throw new AppError(`هر سفارش حداکثر ${toPersianNumber(MAX_JOBS)} کار می‌تواند داشته باشد.`);
  }

  const jobs = rawJobs.map((job, index) => {
    const prefix = `کار ${toPersianNumber(index + 1)}: `;
    const assigneeId = nullIfEmpty((job.assigneeId ?? "").trim());
    const runSize = parseRunSizeInput(job.runSize ?? "", `${prefix}تعداد برگ یا تیراژ`);
    return { assigneeId, runSize };
  });

  return { deliveryDate, notes, jobs };
}
