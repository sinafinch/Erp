/**
 * Station kinds and stage status rules. Pure functions only: the server, the
 * tests and the browser components all use this file.
 */

import { addDaysIso, todayIsoDate } from "../../lib/format";

export const STATION_KINDS = [
  { key: "digital", label: "چاپ دیجیتال" },
  { key: "offset", label: "افست" },
  { key: "lamination", label: "سلفون" },
  { key: "cutting", label: "برش" },
  { key: "binding", label: "صحافی" },
  { key: "diecut", label: "دایکات" },
  { key: "uv", label: "یووی" },
  { key: "letterpress", label: "لترپرس" },
  { key: "gluing", label: "چسبانی جعبه" },
  { key: "other", label: "سایر" },
] as const;

export type StationKind = (typeof STATION_KINDS)[number]["key"];

export function isStationKind(value: string): value is StationKind {
  return STATION_KINDS.some((item) => item.key === value);
}

export function stationKindLabel(kind: string): string {
  return STATION_KINDS.find((item) => item.key === kind)?.label ?? kind;
}

export const STAGE_STATUSES = [
  { key: "pending", label: "در انتظار" },
  { key: "in_progress", label: "در حال انجام" },
  { key: "done", label: "تمام‌شده" },
  { key: "paused", label: "متوقف" },
] as const;

export type StageStatus = (typeof STAGE_STATUSES)[number]["key"];

export function isStageStatus(value: string): value is StageStatus {
  return STAGE_STATUSES.some((item) => item.key === value);
}

export function stageStatusLabel(status: string): string {
  return STAGE_STATUSES.find((item) => item.key === status)?.label ?? status;
}

/** Which stage status changes are allowed from each status. */
export const STAGE_TRANSITIONS: Record<StageStatus, StageStatus[]> = {
  pending: ["in_progress"],
  in_progress: ["done", "paused"],
  paused: ["in_progress"],
  done: ["in_progress"],
};

export function allowedStageTransitions(from: string): StageStatus[] {
  if (!isStageStatus(from)) return [];
  return STAGE_TRANSITIONS[from];
}

export function canChangeStageStatus(from: string, to: string): boolean {
  if (!isStageStatus(from) || !isStageStatus(to)) return false;
  return STAGE_TRANSITIONS[from].includes(to);
}

/** Limits of the estimated duration of a stage, in minutes. */
export const MIN_STAGE_DURATION_MINUTES = 5;
export const MAX_STAGE_DURATION_MINUTES = 7 * 24 * 60;

// ---------- machine stops (توقف دستگاه) ----------

export const DOWNTIME_REASONS = [
  { key: "breakdown", label: "خرابی دستگاه" },
  { key: "setup", label: "تنظیم و آماده‌سازی" },
  { key: "material", label: "نبود مواد" },
  { key: "operator", label: "نبود اپراتور" },
  { key: "other", label: "سایر" },
] as const;

export type DowntimeReason = (typeof DOWNTIME_REASONS)[number]["key"];

export function isDowntimeReason(value: string): value is DowntimeReason {
  return DOWNTIME_REASONS.some((item) => item.key === value);
}

export function downtimeReasonLabel(reason: string): string {
  return DOWNTIME_REASONS.find((item) => item.key === reason)?.label ?? reason;
}

// ---------- periodic service of machines ----------

export type ServiceInfo = { nextServiceOn: string; daysLeft: number };

/**
 * Next service date of a machine and how many days are left (negative = late).
 * Null when the station has no interval or no last-service date.
 */
export function serviceInfo(
  lastServiceOn: string | null | undefined,
  intervalDays: number | null | undefined,
  today: string = todayIsoDate(),
): ServiceInfo | null {
  if (!lastServiceOn || !/^\d{4}-\d{2}-\d{2}$/.test(lastServiceOn)) return null;
  if (!intervalDays || !Number.isInteger(intervalDays) || intervalDays <= 0) return null;
  const nextServiceOn = addDaysIso(lastServiceOn, intervalDays);
  const daysLeft = Math.round(
    (Date.parse(`${nextServiceOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  return { nextServiceOn, daysLeft };
}

// ---------- real speed: remaining minutes of a running stage ----------

export type RemainingInput = {
  status: string;
  actualStart: Date | null;
  printedQuantity: number | null;
  /** Target amount: the job quantity (تیراژ). */
  targetQuantity: number | null;
  now?: Date;
};

/**
 * Remaining minutes of an in-progress stage from its real speed: the elapsed
 * minutes since the real start divided by what has been printed so far, then
 * multiplied by what is still missing. Null when there is not enough data
 * (stage not running, no real start, no produced amount or no target).
 */
export function estimateRemainingMinutes(input: RemainingInput): number | null {
  if (input.status !== "in_progress") return null;
  if (!input.actualStart) return null;
  const printed = input.printedQuantity;
  const target = input.targetQuantity;
  if (printed === null || target === null) return null;
  if (!Number.isFinite(printed) || !Number.isFinite(target) || printed <= 0 || target <= 0) return null;
  if (printed >= target) return 0;
  const now = input.now ?? new Date();
  const elapsed = (now.getTime() - input.actualStart.getTime()) / 60_000;
  if (!Number.isFinite(elapsed) || elapsed <= 0) return null;
  const remaining = Math.ceil((elapsed / printed) * (target - printed));
  return Math.min(MAX_STAGE_DURATION_MINUTES, Math.max(0, remaining));
}

/**
 * Estimated minutes of a stage for a job quantity (تیراژ):
 * setup minutes + minutes per 1000 units (rounded up), kept between 5 minutes and 7 days.
 */
export function estimateStageDuration(
  setupMinutes: number,
  minutesPer1000: number,
  quantity: number,
): number {
  const setup = Number.isFinite(setupMinutes) ? Math.max(0, setupMinutes) : 0;
  const speed = Number.isFinite(minutesPer1000) ? Math.max(0, minutesPer1000) : 0;
  const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  const raw = Math.round(setup) + Math.ceil((qty * speed) / 1000);
  return Math.min(MAX_STAGE_DURATION_MINUTES, Math.max(MIN_STAGE_DURATION_MINUTES, raw));
}
