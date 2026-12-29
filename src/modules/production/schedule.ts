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

export type PackStageInput = {
  id: string;
  jobId: string;
  position: number;
  stationId: string;
  durationMinutes: number;
  status: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualStart: Date | null;
};

export type PackJobInput = { jobId: string; stages: readonly PackStageInput[] };

type BusyInterval = { start: Date; end: Date };

/** True when a pending stage still has no planned start or end. */
export function isUnscheduledStage(stage: {
  status: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
}): boolean {
  return stage.status === "pending" && (!stage.plannedStart || !stage.plannedEnd);
}

/** Time a stage that keeps its own plan (or is running now) blocks its station. */
function occupiedInterval(stage: PackStageInput, now: Date): BusyInterval | null {
  if (stage.status === "done") return null;
  if (stage.plannedStart && stage.plannedEnd) {
    return { start: stage.plannedStart, end: stage.plannedEnd };
  }
  if (stage.actualStart) {
    const start = stage.actualStart;
    const estimate = addMinutes(start, stage.durationMinutes);
    const end = now.getTime() > estimate.getTime() ? now : estimate;
    return { start, end };
  }
  return null;
}

/**
 * First moment from `earliest` where a job of `durationMinutes` fits on the
 * station without touching any busy interval.
 */
function earliestFreeSlot(
  intervals: readonly BusyInterval[],
  earliest: Date,
  durationMinutes: number,
): { plannedStart: Date; plannedEnd: Date } {
  let candidate = earliest;
  for (const interval of intervals) {
    const candidateEnd = addMinutes(candidate, durationMinutes);
    if (interval.start.getTime() >= candidateEnd.getTime()) break;
    if (interval.end.getTime() > candidate.getTime()) candidate = interval.end;
  }
  return { plannedStart: candidate, plannedEnd: addMinutes(candidate, durationMinutes) };
}

/**
 * Week-planner auto-scheduling: packs every unscheduled pending stage on its
 * station, back to back and without overlap. Jobs come in the given order
 * (earliest delivery first) and the stages of one job keep their route order:
 * a stage starts after the previous stage of the same job ends. Stages that
 * already have a plan keep it and block their station for that time.
 */
export function packUnscheduledStages(
  jobs: readonly PackJobInput[],
  anchor: Date,
  now: Date = anchor,
): ChainSlot[] {
  const stationBusy = new Map<string, BusyInterval[]>();
  const addBusy = (stationId: string, interval: BusyInterval) => {
    const list = stationBusy.get(stationId) ?? [];
    list.push(interval);
    stationBusy.set(stationId, list);
  };

  const orderedJobs = jobs.map((job) => ({
    jobId: job.jobId,
    stages: job.stages.slice().sort((a, b) => a.position - b.position),
  }));
  // Every fixed stage blocks its station before the first new slot is chosen.
  for (const job of orderedJobs) {
    for (const stage of job.stages) {
      const interval = occupiedInterval(stage, now);
      if (interval) addBusy(stage.stationId, interval);
    }
  }

  const slots: ChainSlot[] = [];
  for (const job of orderedJobs) {
    let cursor = anchor;
    for (const stage of job.stages) {
      if (stage.status === "done") continue;
      if (isUnscheduledStage(stage)) {
        const busy = (stationBusy.get(stage.stationId) ?? [])
          .slice()
          .sort((a, b) => a.start.getTime() - b.start.getTime());
        const slot = earliestFreeSlot(busy, cursor, stage.durationMinutes);
        const chainSlot = { id: stage.id, plannedStart: slot.plannedStart, plannedEnd: slot.plannedEnd };
        slots.push(chainSlot);
        addBusy(stage.stationId, { start: slot.plannedStart, end: slot.plannedEnd });
        cursor = slot.plannedEnd;
        continue;
      }
      const interval = occupiedInterval(stage, now);
      if (interval && interval.end.getTime() > cursor.getTime()) cursor = interval.end;
    }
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

// ---------- paper estimate for automatic material issue ----------

/** Default waste added to the paper estimate (percent). */
export const DEFAULT_PAPER_WASTE_PERCENT = 5;

/** Standard print sizes in centimeters (used when a size is written as a name like «A4»). */
const NAMED_SIZES_CM: Record<string, [number, number]> = {
  A3: [29.7, 42],
  A4: [21, 29.7],
  A5: [14.8, 21],
  A6: [10.5, 14.8],
  B5: [17.6, 25],
};

/** Parses a size like «70x100», «70*100», «۲۰ در ۳۰» or «A4» into centimeters. */
export function parseSizeCm(text: string | null | undefined): { w: number; h: number } | null {
  const raw = (text ?? "")
    .trim()
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toUpperCase();
  if (!raw) return null;
  const named = NAMED_SIZES_CM[raw.replace(/\s+/g, "")];
  if (named) return { w: named[0], h: named[1] };
  const match = /^(\d+(?:\.\d+)?)\s*(?:X|×|\*|در)\s*(\d+(?:\.\d+)?)$/.exec(raw);
  if (!match) return null;
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!(w > 0) || !(h > 0)) return null;
  return { w, h };
}

/** How many pieces of printSize fit on one paper sheet (rotation allowed, at least 1). */
export function piecesPerSheet(
  paperSize: string | null | undefined,
  printSize: string | null | undefined,
): number {
  const paper = parseSizeCm(paperSize);
  const item = parseSizeCm(printSize);
  if (!paper || !item) return 1;
  const straight = Math.floor(paper.w / item.w) * Math.floor(paper.h / item.h);
  const rotated = Math.floor(paper.w / item.h) * Math.floor(paper.h / item.w);
  return Math.max(1, straight, rotated);
}

export type PaperEstimateInput = {
  /** Job quantity (تیراژ). */
  quantity: number;
  /** Run size in sheets (تعداد برگ) when it is set on the job. */
  runSize?: number | null;
  printSize?: string | null;
  paperSize?: string | null;
  wastePercent?: number;
};

/**
 * Sheets of paper a print run needs: the number of pieces (تیراژ) divided by
 * how many fit on one sheet, plus waste (5% by default), rounded up to whole sheets.
 * When the sizes cannot be read, one piece per sheet is assumed.
 */
export function estimatePaperSheets(input: PaperEstimateInput): number {
  const base = input.runSize && input.runSize > 0 ? input.runSize : input.quantity;
  if (!Number.isFinite(base) || base <= 0) return 0;
  const pieces = piecesPerSheet(input.paperSize, input.printSize);
  const sheets = Math.ceil(base / pieces);
  const waste = Math.max(0, input.wastePercent ?? DEFAULT_PAPER_WASTE_PERCENT);
  return Math.ceil(sheets * (1 + waste / 100));
}
