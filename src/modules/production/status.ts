/**
 * Station kinds and stage status rules. Pure functions only: the server, the
 * tests and the browser components all use this file.
 */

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
