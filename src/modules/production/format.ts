import { toPersianDigits } from "../../lib/format";
import { formatTehranTime } from "./schedule";

/** Badge classes for a stage status. */
export function stageStatusBadgeClass(status: string): string {
  switch (status) {
    case "in_progress":
      return "badge badge-blue";
    case "done":
      return "badge badge-green";
    case "paused":
      return "badge badge-warning";
    default:
      return "badge badge-gray";
  }
}

/** «۴۵ دقیقه»، «۱ ساعت و ۳۰ دقیقه»، «۱ روز و ۲ ساعت» */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${toPersianDigits(days)} روز`);
  if (hours > 0) parts.push(`${toPersianDigits(hours)} ساعت`);
  if (mins > 0 || parts.length === 0) parts.push(`${toPersianDigits(mins)} دقیقه`);
  return parts.join(" و ");
}

/** «۱۴:۰۰ تا ۱۵:۳۰» or a dash when nothing is planned. */
export function formatTimeRange(start: Date | null, end: Date | null): string {
  if (!start && !end) return "—";
  if (start && end) return `${formatTehranTime(start)} تا ${formatTehranTime(end)}`;
  if (start) return `از ${formatTehranTime(start)}`;
  return `تا ${formatTehranTime(end)}`;
}
