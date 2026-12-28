import { addDaysIso } from "../../lib/format";

/**
 * Pure scheduling helpers: overlap/conflict detection, the back-to-back chain
 * of remaining stages, overdue check and Tehran local time conversion.
 * No database access here, so the tests and the pages use the same logic.
 */

const TEHRAN_TZ = "Asia/Tehran";

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Rounds a date up to the next multiple of stepMinutes (for example 5 minutes). */
export function roundUpToStep(date: Date, stepMinutes: number): Date {
  const step = stepMinutes * 60_000;
  return new Date(Math.ceil(date.getTime() / step) * step);
}

/** True when the half-open ranges [aStart, aEnd) and [bStart, bEnd) overlap. */
export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export type PlannedStageLike = {
  id: string;
  stationId: string;
  status: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
};

/**
 * Two stages conflict when they are on the same station, both are not done and
 * their planned times overlap. Conflicts are warnings only; nothing is blocked.
 */
export function findConflicts<T extends PlannedStageLike>(stages: readonly T[]): Array<[T, T]> {
  const pairs: Array<[T, T]> = [];
  const schedulable = stages.filter(
    (stage) =>
      stage.status !== "done" && stage.plannedStart !== null && stage.plannedEnd !== null,
  );
  for (let i = 0; i < schedulable.length; i += 1) {
    for (let j = i + 1; j < schedulable.length; j += 1) {
      const a = schedulable[i];
      const b = schedulable[j];
      if (a.stationId !== b.stationId) continue;
      if (rangesOverlap(a.plannedStart!, a.plannedEnd!, b.plannedStart!, b.plannedEnd!)) {
        pairs.push([a, b]);
      }
    }
  }
  return pairs;
}

/** Map of stage id → ids of the stages it conflicts with. */
export function conflictIdsByStage<T extends PlannedStageLike>(
  stages: readonly T[],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [a, b] of findConflicts(stages)) {
    map.set(a.id, [...(map.get(a.id) ?? []), b.id]);
    map.set(b.id, [...(map.get(b.id) ?? []), a.id]);
  }
  return map;
}

/** A stage is late when it is not done and its planned end has passed. */
export function isStageOverdue(
  stage: { status: string; plannedEnd: Date | null },
  now: Date,
): boolean {
  return stage.status !== "done" && stage.plannedEnd !== null && stage.plannedEnd < now;
}

export type ChainStage = {
  id: string;
  position: number;
  status: string;
  durationMinutes: number;
};

export type ChainSlot = { id: string; plannedStart: Date; plannedEnd: Date };

/**
 * Auto-scheduling: packs all remaining (not done) stages of one job back to
 * back, starting at anchor. Done stages keep their place in history and are
 * skipped.
 */
export function autoScheduleChain(stages: readonly ChainStage[], anchor: Date): ChainSlot[] {
  const remaining = stages
    .filter((stage) => stage.status !== "done")
    .slice()
    .sort((a, b) => a.position - b.position);
  const slots: ChainSlot[] = [];
  let cursor = anchor;
  for (const stage of remaining) {
    const plannedStart = cursor;
    const plannedEnd = addMinutes(plannedStart, stage.durationMinutes);
    slots.push({ id: stage.id, plannedStart, plannedEnd });
    cursor = plannedEnd;
  }
  return slots;
}

/**
 * Suggested plan for the stage after a finished one: it starts at the real
 * end of the previous stage and lasts its own estimated duration.
 */
export function nextStageSuggestion(
  next: { durationMinutes: number },
  previousActualEnd: Date,
): { plannedStart: Date; plannedEnd: Date } {
  return {
    plannedStart: previousActualEnd,
    plannedEnd: addMinutes(previousActualEnd, next.durationMinutes),
  };
}

// ---------- Tehran local time ----------

const tehranPartsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TEHRAN_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const tehranTimeFormatter = new Intl.DateTimeFormat("fa-IR", {
  timeZone: TEHRAN_TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const weekdayFormatter = new Intl.DateTimeFormat("fa-IR", {
  weekday: "long",
  timeZone: "UTC",
});

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function tehranParts(date: Date): { y: number; mo: number; d: number; hh: number; mm: number } {
  const parts = tehranPartsFormatter.formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return { y: pick("year"), mo: pick("month"), d: pick("day"), hh: pick("hour"), mm: pick("minute") };
}

/** Minutes that Tehran local time is ahead of UTC at that moment (usually 210). */
export function tehranOffsetMinutes(date: Date): number {
  const p = tehranParts(date);
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.hh, p.mm, 0);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** The Tehran calendar date of a moment, as "YYYY-MM-DD". */
export function toTehranDate(date: Date): string {
  const p = tehranParts(date);
  return `${p.y}-${pad2(p.mo)}-${pad2(p.d)}`;
}

/** The UTC range [start, end) that covers one Tehran calendar day. */
export function tehranDayRange(isoDate: string): { start: Date; end: Date } {
  const [y, mo, d] = isoDate.split("-").map(Number);
  const noonUtc = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  const offset = tehranOffsetMinutes(noonUtc);
  const start = new Date(Date.UTC(y, mo - 1, d, 0, 0, 0) - offset * 60_000);
  const nextStart = (() => {
    const nextIso = addDaysIso(isoDate, 1);
    const [ny, nmo, nd] = nextIso.split("-").map(Number);
    const nextNoon = new Date(Date.UTC(ny, nmo - 1, nd, 12, 0, 0));
    const nextOffset = tehranOffsetMinutes(nextNoon);
    return new Date(Date.UTC(ny, nmo - 1, nd, 0, 0, 0) - nextOffset * 60_000);
  })();
  return { start, end: nextStart };
}

/** Converts a Tehran local value like "2026-12-25T14:30" to a Date, or null when invalid. */
export function tehranLocalToDate(local: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec((local ?? "").trim());
  if (!match) return null;
  const [y, mo, d, hh, mm] = match.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return null;
  const offset = tehranOffsetMinutes(new Date(Date.UTC(y, mo - 1, d, 12, 0, 0)));
  const date = new Date(Date.UTC(y, mo - 1, d, hh, mm, 0) - offset * 60_000);
  return dateToTehranLocal(date) === `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`
    ? date
    : null;
}

/** Value for <input type="datetime-local"> in Tehran time, for example "2026-12-25T14:30". */
export function dateToTehranLocal(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return "";
  const p = tehranParts(date);
  return `${p.y}-${pad2(p.mo)}-${pad2(p.d)}T${pad2(p.hh)}:${pad2(p.mm)}`;
}

/** Clock time in Tehran with Persian digits, for example «۱۴:۳۰». */
export function formatTehranTime(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return "—";
  return tehranTimeFormatter.format(date);
}

/** Persian weekday name of a date string, for example «شنبه». */
export function weekdayLabel(isoDate: string): string {
  return weekdayFormatter.format(new Date(`${isoDate}T12:00:00Z`));
}

/** Saturday of the Persian week that contains the given date ("YYYY-MM-DD"). */
export function startOfWeekIso(isoDate: string): string {
  const [y, mo, d] = isoDate.split("-").map(Number);
  const dow = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0)).getUTCDay(); // 0 = Sunday … 6 = Saturday
  const diff = (dow + 1) % 7; // Saturday → 0, Sunday → 1, … Friday → 6
  return addDaysIso(isoDate, -diff);
}
