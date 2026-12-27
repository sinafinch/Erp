import Link from "next/link";
import { formatJalaliDate, toPersianDigits, todayIsoDate } from "@/lib/format";
import { matchPreset, rangePresets, type ReportRange } from "../dates";

type Props = {
  action: string;
  range: ReportRange;
  /** Extra query values that stay in the links and in the form. */
  extra?: Record<string, string>;
  csvHref: string;
};

/** Date range picker of a report: from/to inputs, quick presets and the CSV button. */
export function ReportRangeFilter({ action, range, extra = {}, csvHref }: Props) {
  const today = todayIsoDate();
  const presets = rangePresets(today);
  const activePreset = matchPreset(range, today);

  const hrefWith = (from: string, to: string) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
    params.set("from", from);
    params.set("to", to);
    return `${action}?${params.toString()}`;
  };

  return (
    <div className="card filters report-filter">
      <form method="get" action={action} className="quick-links">
        {Object.entries(extra).map(([key, value]) =>
          value ? <input key={key} type="hidden" name={key} value={value} /> : null,
        )}
        <label className="field">
          <span>از تاریخ</span>
          <input className="input" type="date" name="from" dir="ltr" defaultValue={range.from} />
        </label>
        <label className="field">
          <span>تا تاریخ</span>
          <input className="input" type="date" name="to" dir="ltr" defaultValue={range.to} />
        </label>
        <button className="btn btn-primary" type="submit">
          نمایش گزارش
        </button>
      </form>
      <div className="filter-actions">
        {presets.map((preset) => (
          <Link
            key={preset.key}
            href={hrefWith(preset.from, preset.to)}
            className={
              preset.key === activePreset ? "btn btn-primary btn-small" : "btn btn-secondary btn-small"
            }
          >
            {preset.label}
          </Link>
        ))}
        <a className="btn btn-secondary btn-small" href={csvHref}>
          خروجی CSV
        </a>
      </div>
      <p className="muted small">
        بازه گزارش: {formatJalaliDate(range.from)} تا {formatJalaliDate(range.to)} (
        {toPersianDigits(range.from)} تا {toPersianDigits(range.to)})
      </p>
    </div>
  );
}
