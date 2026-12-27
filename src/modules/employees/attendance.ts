/**
 * Pure attendance helpers (no server imports). Used by the service and by tests.
 *
 * Weekday convention: 0 = شنبه (Saturday) ... 6 = جمعه (Friday).
 * Week start is the Saturday of that week.
 * Times are «HH:MM» strings. A shift whose end is not after its start crosses
 * midnight (for example 24:00–08:00 or 22:00–06:00).
 */

export const WEEKDAYS = [
  { key: 0, label: "شنبه" },
  { key: 1, label: "یکشنبه" },
  { key: 2, label: "دوشنبه" },
  { key: 3, label: "سه‌شنبه" },
  { key: 4, label: "چهارشنبه" },
  { key: 5, label: "پنجشنبه" },
  { key: 6, label: "جمعه" },
] as const;

export function weekdayLabel(weekday: number): string {
  return WEEKDAYS.find((day) => day.key === weekday)?.label ?? String(weekday);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTES_IN_DAY = 24 * 60;
const NOON = 12 * 60;

function isoToUtcMs(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`);
}

function utcMsToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Day of the Persian week of an ISO date: 0 = شنبه ... 6 = جمعه. */
export function weekdayOf(iso: string): number {
  const jsDay = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = Sunday ... 6 = Saturday
  return (jsDay + 1) % 7;
}

/** ISO date of the Saturday that starts the week of the given date. */
export function weekStartOf(iso: string): string {
  return utcMsToIso(isoToUtcMs(iso) - weekdayOf(iso) * DAY_MS);
}

/** Seven ISO dates of the week that starts at weekStart (Saturday ... Friday). */
export function weekDates(weekStart: string): Array<{ date: string; weekday: number }> {
  const startMs = isoToUtcMs(weekStart);
  return WEEKDAYS.map((day) => ({
    date: utcMsToIso(startMs + day.key * DAY_MS),
    weekday: day.key,
  }));
}

/** Whole days between two ISO dates (to − from). */
export function daysBetweenIso(fromIso: string, toIso: string): number {
  return Math.round((isoToUtcMs(toIso) - isoToUtcMs(fromIso)) / DAY_MS);
}

/** Inclusive list of ISO dates from fromIso to toIso. */
export function eachDate(fromIso: string, toIso: string): string[] {
  const result: string[] = [];
  const from = isoToUtcMs(fromIso);
  const to = isoToUtcMs(toIso);
  for (let ms = from; ms <= to; ms += DAY_MS) result.push(utcMsToIso(ms));
  return result;
}

/** Number of calendar days in an inclusive range (at least 1). */
export function inclusiveDays(fromIso: string, toIso: string): number {
  return daysBetweenIso(fromIso, toIso) + 1;
}

/** Parses «HH:MM» to minutes from midnight. «24:00» is allowed and gives 1440. */
export function parseTimeToMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const text = raw.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes < 0 || minutes > 59) return null;
  if (hours === 24 && minutes === 0) return MINUTES_IN_DAY;
  if (hours < 0 || hours > 23) return null;
  return hours * 60 + minutes;
}

/** Normalizes «HH:MM» to two-digit hours and minutes, or null if invalid. */
export function normalizeTime(raw: string | null | undefined): string | null {
  const minutes = parseTimeToMinutes(raw);
  if (minutes === null) return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export type ShiftLike = { startTime: string; endTime: string; breakMinutes: number };

export function isNightShift(shift: Pick<ShiftLike, "startTime" | "endTime">): boolean {
  const start = parseTimeToMinutes(shift.startTime);
  const end = parseTimeToMinutes(shift.endTime);
  if (start === null || end === null) return false;
  return end <= start;
}

/** Length of a shift in minutes (end − start, plus a day for a night shift). */
export function shiftLengthMinutes(shift: Pick<ShiftLike, "startTime" | "endTime">): number {
  const start = parseTimeToMinutes(shift.startTime);
  const end = parseTimeToMinutes(shift.endTime);
  if (start === null || end === null) return 0;
  const endAbs = end <= start ? end + MINUTES_IN_DAY : end;
  return endAbs - start;
}

export type AttendanceMetricsInput = {
  status: string;
  checkIn: string | null;
  checkOut: string | null;
};

export type AttendanceMetrics = {
  lateMinutes: number;
  overtimeMinutes: number;
  workedMinutes: number;
};

/**
 * Computes late minutes, overtime minutes and worked minutes for one day.
 *
 * - Only a «present» day has late/overtime; all other statuses give zero.
 * - Without a shift of that day, late and overtime are zero.
 * - A night shift (end <= start) crosses midnight. A check-in or check-out
 *   before noon belongs to the next calendar day (added 1440 minutes).
 * - Worked minutes = check-out − check-in, minus the shift break (not below zero).
 */
export function computeAttendanceMetrics(
  shift: ShiftLike | null,
  input: AttendanceMetricsInput,
): AttendanceMetrics {
  const empty: AttendanceMetrics = { lateMinutes: 0, overtimeMinutes: 0, workedMinutes: 0 };
  if (input.status !== "present") return empty;

  const inMin = parseTimeToMinutes(input.checkIn);
  const outMinRaw = parseTimeToMinutes(input.checkOut);

  if (!shift) {
    if (inMin === null || outMinRaw === null) return empty;
    const out = outMinRaw < inMin ? outMinRaw + MINUTES_IN_DAY : outMinRaw;
    return { lateMinutes: 0, overtimeMinutes: 0, workedMinutes: Math.max(0, out - inMin) };
  }

  const startRaw = parseTimeToMinutes(shift.startTime);
  const endRaw = parseTimeToMinutes(shift.endTime);
  if (startRaw === null || endRaw === null) return empty;

  const night = endRaw <= startRaw;
  const endAbs = night ? endRaw + MINUTES_IN_DAY : endRaw;

  let checkInAbs: number | null = inMin;
  if (checkInAbs !== null && night && checkInAbs < NOON) checkInAbs += MINUTES_IN_DAY;

  let checkOutAbs: number | null = outMinRaw;
  if (checkOutAbs !== null) {
    if (night && checkOutAbs < NOON) checkOutAbs += MINUTES_IN_DAY;
    else if (!night && checkInAbs !== null && checkOutAbs < checkInAbs) {
      checkOutAbs += MINUTES_IN_DAY;
    }
  }

  const lateMinutes = checkInAbs === null ? 0 : Math.max(0, checkInAbs - startRaw);
  const overtimeMinutes =
    checkInAbs !== null && checkOutAbs !== null ? Math.max(0, checkOutAbs - endAbs) : 0;

  let workedMinutes = 0;
  if (checkInAbs !== null && checkOutAbs !== null) {
    const span = Math.max(0, checkOutAbs - checkInAbs);
    const breakMinutes = Number.isFinite(shift.breakMinutes) ? Math.max(0, shift.breakMinutes) : 0;
    workedMinutes = Math.max(0, span - Math.min(breakMinutes, span));
  }

  return { lateMinutes, overtimeMinutes, workedMinutes };
}

/** Persian-digit «HH:MM» for display, for example «۰۸:۰۵». */
export function formatTimeDisplay(time: string | null | undefined): string {
  if (!time) return "—";
  const normalized = normalizeTime(time) ?? time;
  return normalized.replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

/** «۲ ساعت و ۱۵ دقیقه» / «۴۵ دقیقه» / «۰ دقیقه». */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const toFa = (value: number) => String(value).replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
  if (hours === 0) return `${toFa(rest)} دقیقه`;
  if (rest === 0) return `${toFa(hours)} ساعت`;
  return `${toFa(hours)} ساعت و ${toFa(rest)} دقیقه`;
}

/** «08:30» (hours:minutes) for exports. */
export function minutesToClock(minutes: number): string {
  const total = Math.max(0, Math.round(minutes || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/** Persian-digit minutes for tables, for example «۱۲ دقیقه». */
export function formatMinutesShort(minutes: number): string {
  const value = Math.max(0, Math.round(minutes || 0));
  return `${String(value).replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)])} دقیقه`;
}
