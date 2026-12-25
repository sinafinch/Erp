const dateTimeFormatter = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
});

const jalaliDateFormatter = new Intl.DateTimeFormat("fa-IR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const jalaliYearFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  year: "numeric",
  timeZone: "UTC",
});

const jalaliYearMonthFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  year: "numeric",
  month: "2-digit",
  timeZone: "UTC",
});

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Formats a date in the Persian calendar, or returns "—" when the value is empty. */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date);
}

/** Converts Latin digits to Persian digits for display. */
export function toPersianDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

// ---------- calendar dates (YYYY-MM-DD strings) ----------

/** True for a real date string like "2026-12-25". */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Today's date in Tehran as "YYYY-MM-DD". */
export function todayIsoDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Tehran",
  }).format(now);
}

/** Adds days to a date string. */
export function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function utcNoon(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`);
}

/** Formats a date string in the Persian calendar, for example «۴ دی ۱۴۰۴». */
export function formatJalaliDate(value: string | null | undefined): string {
  if (!value || !isIsoDate(value)) return "—";
  return jalaliDateFormatter.format(utcNoon(value));
}

/** The Persian calendar year of a date string, for example 1404. */
export function jalaliYear(iso: string): number {
  const part = jalaliYearFormatter.formatToParts(utcNoon(iso)).find((p) => p.type === "year");
  return Number(part?.value ?? 0);
}

/** Year and month key of the Persian calendar, for example "1404-10". */
export function jalaliYearMonthKey(iso: string): string {
  const parts = jalaliYearMonthFormatter.formatToParts(utcNoon(iso));
  const year = parts.find((p) => p.type === "year")?.value ?? "0";
  const month = parts.find((p) => p.type === "month")?.value ?? "1";
  return `${year}-${month.padStart(2, "0")}`;
}

/** The first day of the Persian calendar month that contains the date. */
export function jalaliMonthStart(iso: string): string {
  const key = jalaliYearMonthKey(iso);
  let current = iso;
  for (let i = 0; i < 40; i += 1) {
    const previous = addDaysIso(current, -1);
    if (jalaliYearMonthKey(previous) !== key) break;
    current = previous;
  }
  return current;
}
