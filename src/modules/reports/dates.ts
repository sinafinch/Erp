import { addDaysIso, isIsoDate, jalaliMonthStart, todayIsoDate } from "@/lib/format";
import { AppError } from "../auth/errors";
import { weekStartOf } from "../employees/attendance";

export type ReportRange = { from: string; to: string };
export type RangePreset = ReportRange & { key: string; label: string };

/** Quick date ranges of the report pages. The week starts on Saturday. */
export function rangePresets(today: string = todayIsoDate()): RangePreset[] {
  const monthStart = jalaliMonthStart(today);
  const prevMonthEnd = addDaysIso(monthStart, -1);
  const prevMonthStart = jalaliMonthStart(prevMonthEnd);
  return [
    { key: "today", label: "امروز", from: today, to: today },
    { key: "week", label: "این هفته", from: weekStartOf(today), to: today },
    { key: "month", label: "این ماه", from: monthStart, to: today },
    { key: "prev-month", label: "ماه قبل", from: prevMonthStart, to: prevMonthEnd },
  ];
}

/** Reads from/to of the query; the default is the current Persian month until today. */
export function resolveReportRange(
  fromRaw?: string | null,
  toRaw?: string | null,
  today: string = todayIsoDate(),
): ReportRange {
  const from = fromRaw && isIsoDate(fromRaw) ? fromRaw : jalaliMonthStart(today);
  const to = toRaw && isIsoDate(toRaw) ? toRaw : today;
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");
  return { from, to };
}

/** Matches from/to to one of the presets, for highlighting its button. */
export function matchPreset(range: ReportRange, today: string = todayIsoDate()): string | null {
  return rangePresets(today).find((preset) => preset.from === range.from && preset.to === range.to)?.key ?? null;
}
