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
