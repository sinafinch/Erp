import { todayIsoDate, toPersianDigits } from "../../lib/format";
import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";
import { addMinutes, tehranLocalToDate } from "./schedule";
import {
  isDowntimeReason,
  isStationKind,
  MAX_STAGE_DURATION_MINUTES,
  MIN_STAGE_DURATION_MINUTES,
  type DowntimeReason,
  type StationKind,
} from "./status";

export { MAX_STAGE_DURATION_MINUTES, MIN_STAGE_DURATION_MINUTES };
export const MAX_TEMPLATE_STAGES = 30;
export const MAX_STAGE_PAPER_LENGTH = 200;
export const MAX_STAGE_INK_CODE_LENGTH = 100;
/** Largest quantity that fits the numeric(14, 3) columns (تعداد چاپ و ضایعات). */
export const MAX_PRODUCED_QUANTITY = 1_000_000_000_000;

// ---------- stations ----------

export type StationFormRaw = {
  name: string;
  kind: string;
  hourlyRate?: string | number;
  serviceIntervalDays?: string | number;
  lastServiceOn?: string;
};

export type StationData = {
  name: string;
  kind: StationKind;
  /** Machine cost per hour (0 = not set). */
  hourlyRate: number;
  /** Days between services (null = no periodic service). */
  serviceIntervalDays: number | null;
  lastServiceOn: string | null;
};

/** Machine hourly rate: whole number, zero or more. Empty text gives zero. */
export function parseHourlyRate(raw: string | number | undefined): number {
  const textValue = String(raw ?? "").trim();
  if (textValue === "") return 0;
  const latin = toLatinDigits(textValue).replace(/[,\s٬،]/g, "");
  if (!/^\d+$/.test(latin)) {
    throw new AppError("هزینه ساعتی دستگاه باید عدد صحیح و صفر یا بیشتر باشد.");
  }
  const value = Number(latin);
  if (!Number.isSafeInteger(value) || value > 1_000_000_000_000) {
    throw new AppError("هزینه ساعتی دستگاه خیلی بزرگ است.");
  }
  return value;
}

/** Service interval in days: empty = no periodic service, else 1 to 3650. */
export function parseServiceIntervalDays(raw: string | number | undefined): number | null {
  const textValue = String(raw ?? "").trim();
  if (textValue === "") return null;
  const latin = toLatinDigits(textValue);
  if (!/^\d+$/.test(latin)) {
    throw new AppError("بازه سرویس را به روز و عدد صحیح وارد کنید.");
  }
  const value = Number(latin);
  if (value < 1 || value > 3650) {
    throw new AppError("بازه سرویس باید بین ۱ تا ۳۶۵۰ روز باشد.");
  }
  return value;
}

/** Last service date: empty = not set, else a valid ISO date (YYYY-MM-DD). */
export function parseOptionalIsoDate(raw: string | undefined, label: string): string | null {
  const textValue = (raw ?? "").trim();
  if (textValue === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(textValue)) throw new AppError(`${label} معتبر نیست.`);
  const [y, m, d] = textValue.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    throw new AppError(`${label} معتبر نیست.`);
  }
  return textValue;
}

export function validateStationInput(raw: StationFormRaw): StationData {
  const name = (raw.name ?? "").trim();
  if (!name) throw new AppError("نام ایستگاه را بنویسید.");
  if (name.length > 80) throw new AppError("نام ایستگاه حداکثر ۸۰ نویسه است.");
  const kind = (raw.kind ?? "").trim();
  if (!isStationKind(kind)) throw new AppError("نوع ایستگاه را از فهرست انتخاب کنید.");
  const hourlyRate = parseHourlyRate(raw.hourlyRate);
  const serviceIntervalDays = parseServiceIntervalDays(raw.serviceIntervalDays);
  const lastServiceOn = parseOptionalIsoDate(raw.lastServiceOn, "تاریخ آخرین سرویس");
  return { name, kind, hourlyRate, serviceIntervalDays, lastServiceOn };
}

// ---------- machine stops ----------

export type DowntimeInputRaw = {
  stationId?: string;
  reason?: string;
  minutes?: string | number;
  occurredOn?: string;
  note?: string;
};

export type DowntimeData = {
  stationId: string;
  reason: DowntimeReason;
  minutes: number;
  occurredOn: string;
  note: string | null;
};

export function validateDowntimeInput(raw: DowntimeInputRaw, today: string = todayIsoDate()): DowntimeData {
  const stationId = (raw.stationId ?? "").trim();
  if (!stationId) throw new AppError("ایستگاه را انتخاب کنید.");
  const reason = (raw.reason ?? "").trim();
  if (!isDowntimeReason(reason)) throw new AppError("دلیل توقف را از فهرست انتخاب کنید.");
  const minutesText = toLatinDigits(String(raw.minutes ?? "").trim());
  if (!/^\d+$/.test(minutesText)) throw new AppError("مدت توقف را به دقیقه و عدد صحیح وارد کنید.");
  const minutes = Number(minutesText);
  if (minutes < 1 || minutes > MAX_STAGE_DURATION_MINUTES) {
    throw new AppError("مدت توقف باید بین ۱ دقیقه و ۷ روز باشد.");
  }
  const occurredOn =
    parseOptionalIsoDate(raw.occurredOn, "تاریخ توقف") ?? today;
  const note = (raw.note ?? "").trim() || null;
  if (note && note.length > 300) throw new AppError("یادداشت توقف حداکثر ۳۰۰ نویسه است.");
  return { stationId, reason, minutes, occurredOn, note };
}

// ---------- template stages ----------

/** Stage entries of a template that come from the browser, before validation. */
export type TemplateStageRaw = {
  name: string;
  stationId: string;
  setupMinutes: string;
  minutesPer1000: string;
};

export function parseTemplateStagesJson(raw: unknown): TemplateStageRaw[] {
  let data: unknown;
  try {
    data = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    throw new AppError("فهرست مراحل الگو معتبر نیست.");
  }
  if (!Array.isArray(data)) throw new AppError("فهرست مراحل الگو معتبر نیست.");
  return data.map((item) => {
    if (!item || typeof item !== "object") throw new AppError("فهرست مراحل الگو معتبر نیست.");
    const record = item as Record<string, unknown>;
    const text = (value: unknown) =>
      typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
    return {
      name: text(record.name),
      stationId: text(record.stationId),
      setupMinutes: text(record.setupMinutes),
      minutesPer1000: text(record.minutesPer1000),
    };
  });
}

/** Estimated duration in minutes. Persian digits are accepted. */
export function parseDurationMinutes(raw: string): number {
  const value = Number(toLatinDigits((raw ?? "").trim()));
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new AppError("مدت تخمینی را به دقیقه و عدد صحیح وارد کنید.");
  }
  if (value < MIN_STAGE_DURATION_MINUTES || value > MAX_STAGE_DURATION_MINUTES) {
    throw new AppError("مدت تخمینی باید بین ۵ دقیقه و ۷ روز باشد.");
  }
  return value;
}

/** Setup time of a stage in minutes: zero or more, up to 7 days. Persian digits are accepted. */
export function parseSetupMinutes(raw: string): number {
  const text = (raw ?? "").trim();
  const value = text === "" ? NaN : Number(toLatinDigits(text));
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new AppError("زمان آماده‌سازی را به دقیقه و عدد صحیح وارد کنید.");
  }
  if (value < 0 || value > MAX_STAGE_DURATION_MINUTES) {
    throw new AppError("زمان آماده‌سازی باید بین ۰ تا ۷ روز باشد.");
  }
  return value;
}

/** Minutes needed per 1000 units of a stage: zero or more, up to 7 days. Persian digits are accepted. */
export function parseMinutesPer1000(raw: string): number {
  const text = (raw ?? "").trim();
  const value = text === "" ? NaN : Number(toLatinDigits(text));
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new AppError("مدت هر ۱۰۰۰ واحد را به دقیقه و عدد صحیح وارد کنید.");
  }
  if (value < 0 || value > MAX_STAGE_DURATION_MINUTES) {
    throw new AppError("مدت هر ۱۰۰۰ واحد باید بین ۰ تا ۷ روز باشد.");
  }
  return value;
}

export type TemplateInput = {
  name: string;
  description: string | null;
  stages: Array<{
    name: string;
    stationId: string;
    setupMinutes: number;
    minutesPer1000: number;
  }>;
};

export function validateTemplateInput(raw: {
  name: string;
  description: string;
  stages: TemplateStageRaw[];
}): TemplateInput {
  const name = (raw.name ?? "").trim();
  if (!name) throw new AppError("نام الگو را بنویسید.");
  if (name.length > 120) throw new AppError("نام الگو حداکثر ۱۲۰ نویسه است.");

  const description = (raw.description ?? "").trim() || null;
  if (description && description.length > 300) throw new AppError("توضیح الگو حداکثر ۳۰۰ نویسه است.");

  if (!raw.stages || raw.stages.length === 0) {
    throw new AppError("الگو باید حداقل یک مرحله داشته باشد.");
  }
  if (raw.stages.length > MAX_TEMPLATE_STAGES) {
    throw new AppError(`هر الگو حداکثر ${toPersianDigits(MAX_TEMPLATE_STAGES)} مرحله می‌تواند داشته باشد.`);
  }

  const stages = raw.stages.map((stage, index) => {
    const label = `مرحله ${toPersianDigits(index + 1)}`;
    const stageName = (stage.name ?? "").trim();
    if (!stageName) throw new AppError(`${label}: نام مرحله را بنویسید.`);
    if (stageName.length > 120) throw new AppError(`${label}: نام مرحله حداکثر ۱۲۰ نویسه است.`);
    if (!stage.stationId) throw new AppError(`${label}: ایستگاه را انتخاب کنید.`);
    let setupMinutes: number;
    let minutesPer1000: number;
    try {
      setupMinutes = parseSetupMinutes(stage.setupMinutes);
      minutesPer1000 = parseMinutesPer1000(stage.minutesPer1000);
    } catch (error) {
      throw new AppError(`${label}: ${(error as Error).message}`);
    }
    return {
      name: stageName,
      stationId: stage.stationId,
      setupMinutes,
      minutesPer1000,
    };
  });

  return { name, description, stages };
}

// ---------- quantities and real times ----------

function cleanQuantityText(raw: string | number | null | undefined): string {
  return toLatinDigits(String(raw ?? ""))
    .replace(/[,\s٬،]/g, "")
    .replace(/[٫\u066B]/g, ".");
}

/**
 * Parses an optional produced quantity (تعداد چاپ، تعداد ضایعات).
 * Empty text gives null; zero or more, up to three decimals; Persian digits are accepted.
 */
export function parseOptionalQuantity(
  raw: string | number | null | undefined,
  label: string,
): number | null {
  const cleaned = cleanQuantityText(raw);
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) {
    throw new AppError(`${label} باید عدد مثبت یا صفر باشد (حداکثر ۳ رقم اعشار).`);
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0 || value > MAX_PRODUCED_QUANTITY) {
    throw new AppError(`${label} باید عدد مثبت یا صفر باشد (حداکثر ۳ رقم اعشار).`);
  }
  return Math.round(value * 1000) / 1000;
}

/** Parses an optional Tehran local time from a datetime-local value. Empty text gives null. */
export function parseOptionalActualTime(raw: string | undefined, label: string): Date | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const date = tehranLocalToDate(text);
  if (!date) throw new AppError(`${label} معتبر نیست.`);
  return date;
}

// ---------- job stages ----------

export type StageFormRaw = {
  name: string;
  stationId: string;
  assigneeId: string;
  durationMinutes: string;
  plannedStart: string;
  plannedEnd: string;
  note: string;
  /** Optional: when omitted, the setup time equals the duration and the speed is zero. */
  setupMinutes?: string;
  minutesPer1000?: string;
  paper?: string;
  /** Tracked catalog item that is issued from the warehouse when the stage starts. */
  paperItemId?: string;
  inkCode?: string;
  printedQuantity?: string;
  wasteQuantity?: string;
  actualStart?: string;
  actualEnd?: string;
};

export type StageData = {
  name: string;
  stationId: string;
  assigneeId: string | null;
  durationMinutes: number;
  setupMinutes: number;
  minutesPer1000: number;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  printedQuantity: number | null;
  wasteQuantity: number | null;
  paper: string | null;
  paperItemId: string | null;
  inkCode: string | null;
  note: string | null;
};

/**
 * Validates a stage of a job route. Times come as Tehran local values
 * ("YYYY-MM-DDTHH:mm" from datetime-local). When only the planned start is given,
 * the planned end is the start plus the estimated duration.
 */
export function validateStageInput(raw: StageFormRaw): StageData {
  const name = (raw.name ?? "").trim();
  if (!name) throw new AppError("نام مرحله را بنویسید.");
  if (name.length > 120) throw new AppError("نام مرحله حداکثر ۱۲۰ نویسه است.");

  const stationId = (raw.stationId ?? "").trim();
  if (!stationId) throw new AppError("ایستگاه مرحله را انتخاب کنید.");

  const durationMinutes = parseDurationMinutes(raw.durationMinutes);
  const setupMinutes =
    raw.setupMinutes === undefined ? durationMinutes : parseSetupMinutes(raw.setupMinutes);
  const minutesPer1000 =
    raw.minutesPer1000 === undefined ? 0 : parseMinutesPer1000(raw.minutesPer1000);

  const startRaw = (raw.plannedStart ?? "").trim();
  const endRaw = (raw.plannedEnd ?? "").trim();
  let plannedStart: Date | null = null;
  let plannedEnd: Date | null = null;

  if (startRaw) {
    plannedStart = tehranLocalToDate(startRaw);
    if (!plannedStart) throw new AppError("زمان شروع برنامه‌ریزی‌شده معتبر نیست.");
  }
  if (endRaw) {
    plannedEnd = tehranLocalToDate(endRaw);
    if (!plannedEnd) throw new AppError("زمان پایان برنامه‌ریزی‌شده معتبر نیست.");
  }
  if (!plannedStart && plannedEnd) {
    throw new AppError("برای زمان پایان، زمان شروع را هم وارد کنید.");
  }
  if (plannedStart && !plannedEnd) {
    plannedEnd = addMinutes(plannedStart, durationMinutes);
  }
  if (plannedStart && plannedEnd && plannedEnd.getTime() <= plannedStart.getTime()) {
    throw new AppError("زمان پایان باید بعد از زمان شروع باشد.");
  }

  const actualStart = parseOptionalActualTime(raw.actualStart, "زمان شروع واقعی");
  const actualEnd = parseOptionalActualTime(raw.actualEnd, "زمان پایان واقعی");
  if (actualEnd && !actualStart) {
    throw new AppError("برای زمان پایان واقعی، زمان شروع واقعی را هم وارد کنید.");
  }
  if (actualStart && actualEnd && actualEnd.getTime() <= actualStart.getTime()) {
    throw new AppError("زمان پایان واقعی باید بعد از زمان شروع واقعی باشد.");
  }

  const printedQuantity = parseOptionalQuantity(raw.printedQuantity, "تعداد تولید");
  const wasteQuantity = parseOptionalQuantity(raw.wasteQuantity, "تعداد ضایعات");

  const paper = (raw.paper ?? "").trim() || null;
  if (paper && paper.length > MAX_STAGE_PAPER_LENGTH) {
    throw new AppError(`کاغذ حداکثر ${toPersianDigits(MAX_STAGE_PAPER_LENGTH)} نویسه است.`);
  }
  const paperItemId = (raw.paperItemId ?? "").trim() || null;
  const inkCode = (raw.inkCode ?? "").trim() || null;
  if (inkCode && inkCode.length > MAX_STAGE_INK_CODE_LENGTH) {
    throw new AppError(`کد مرکب حداکثر ${toPersianDigits(MAX_STAGE_INK_CODE_LENGTH)} نویسه است.`);
  }

  const assigneeId = (raw.assigneeId ?? "").trim() || null;
  const note = (raw.note ?? "").trim() || null;
  if (note && note.length > 500) throw new AppError("یادداشت حداکثر ۵۰۰ نویسه است.");

  return {
    name,
    stationId,
    assigneeId,
    durationMinutes,
    setupMinutes,
    minutesPer1000,
    plannedStart,
    plannedEnd,
    actualStart,
    actualEnd,
    printedQuantity,
    wasteQuantity,
    paper,
    paperItemId,
    inkCode,
    note,
  };
}

export function validateStageNote(raw: string): string | null {
  const note = (raw ?? "").trim();
  if (note.length > 500) throw new AppError("یادداشت حداکثر ۵۰۰ نویسه است.");
  return note || null;
}
