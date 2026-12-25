import { toPersianDigits } from "../../lib/format";
import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";
import { addMinutes, tehranLocalToDate } from "./schedule";
import { isStationKind, type StationKind } from "./status";

export const MAX_STAGE_DURATION_MINUTES = 7 * 24 * 60;
export const MAX_TEMPLATE_STAGES = 30;
export const MIN_STAGE_DURATION_MINUTES = 5;

// ---------- stations ----------

export function validateStationInput(raw: { name: string; kind: string }): {
  name: string;
  kind: StationKind;
} {
  const name = (raw.name ?? "").trim();
  if (!name) throw new AppError("نام ایستگاه را بنویسید.");
  if (name.length > 80) throw new AppError("نام ایستگاه حداکثر ۸۰ نویسه است.");
  const kind = (raw.kind ?? "").trim();
  if (!isStationKind(kind)) throw new AppError("نوع ایستگاه را از فهرست انتخاب کنید.");
  return { name, kind };
}

// ---------- template stages ----------

/** Stage entries of a template that come from the browser, before validation. */
export type TemplateStageRaw = { name: string; stationId: string; durationMinutes: string };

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
    return {
      name: typeof record.name === "string" ? record.name : "",
      stationId: typeof record.stationId === "string" ? record.stationId : "",
      durationMinutes:
        typeof record.durationMinutes === "string"
          ? record.durationMinutes
          : String(record.durationMinutes ?? ""),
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

export type TemplateInput = {
  name: string;
  description: string | null;
  stages: Array<{ name: string; stationId: string; durationMinutes: number }>;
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
    return {
      name: stageName,
      stationId: stage.stationId,
      durationMinutes: parseDurationMinutes(stage.durationMinutes),
    };
  });

  return { name, description, stages };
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
};

export type StageData = {
  name: string;
  stationId: string;
  assigneeId: string | null;
  durationMinutes: number;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  note: string | null;
};

/**
 * Validates a stage of a job route. Times come as Tehran local values
 * ("YYYY-MM-DDTHH:mm" from datetime-local). When only the start is given,
 * the end is the start plus the estimated duration.
 */
export function validateStageInput(raw: StageFormRaw): StageData {
  const name = (raw.name ?? "").trim();
  if (!name) throw new AppError("نام مرحله را بنویسید.");
  if (name.length > 120) throw new AppError("نام مرحله حداکثر ۱۲۰ نویسه است.");

  const stationId = (raw.stationId ?? "").trim();
  if (!stationId) throw new AppError("ایستگاه مرحله را انتخاب کنید.");

  const durationMinutes = parseDurationMinutes(raw.durationMinutes);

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

  const assigneeId = (raw.assigneeId ?? "").trim() || null;
  const note = (raw.note ?? "").trim() || null;
  if (note && note.length > 500) throw new AppError("یادداشت حداکثر ۵۰۰ نویسه است.");

  return { name, stationId, assigneeId, durationMinutes, plannedStart, plannedEnd, note };
}

export function validateStageNote(raw: string): string | null {
  const note = (raw ?? "").trim();
  if (note.length > 500) throw new AppError("یادداشت حداکثر ۵۰۰ نویسه است.");
  return note || null;
}
