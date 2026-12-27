"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  copyPreviousWeekAction,
  saveWeekShiftsAction,
  type ActionState,
} from "../actions";
import { shiftCellStyle, toFa } from "../format";
import type { ShiftPatternOption, WeekShiftRow } from "../service";

type Props = {
  weekStart: string;
  weekEnd: string;
  days: Array<{ date: string; weekday: number; label: string }>;
  shifts: ShiftPatternOption[];
  rows: WeekShiftRow[];
  previousWeekCount: number;
  canManage: boolean;
};

/** Weekly shift grid: one row per employee, one column per day, a select in every cell. */
export function WeekShiftsGrid({
  weekStart,
  weekEnd,
  days,
  shifts,
  rows,
  previousWeekCount,
  canManage,
}: Props) {
  const [saveState, saveAction] = useActionState(saveWeekShiftsAction, {} as ActionState);
  const [copyState, copyAction] = useActionState(copyPreviousWeekAction, {} as ActionState);

  const [cells, setCells] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const row of rows) {
      days.forEach((day, index) => {
        initial[`${row.employeeId}:${day.weekday}`] = row.cells[index] ?? "";
      });
    }
    return initial;
  });

  const shiftMap = useMemo(() => new Map(shifts.map((shift) => [shift.id, shift])), [shifts]);

  // After «کپی هفته قبل» or a reload, the server sends new rows: update the grid cells.
  const rowsSignature = `${weekStart}|${rows.map((row) => `${row.employeeId}:${row.cells.join(",")}`).join(";")}`;
  useEffect(() => {
    const fresh: Record<string, string> = {};
    for (const row of rows) {
      days.forEach((day, index) => {
        fresh[`${row.employeeId}:${day.weekday}`] = row.cells[index] ?? "";
      });
    }
    setCells(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsSignature]);

  const entries = useMemo(() => {
    const list: Array<{ employeeId: string; weekday: number; shiftId: string }> = [];
    for (const [key, shiftId] of Object.entries(cells)) {
      if (shiftId === "") continue;
      const [employeeId, weekday] = key.split(":");
      list.push({ employeeId, weekday: Number(weekday), shiftId });
    }
    return JSON.stringify(list);
  }, [cells]);

  const filled = entries === "[]" ? 0 : (JSON.parse(entries) as unknown[]).length;

  return (
    <div className="stack">
      {(saveState.error || saveState.success) && (
        <p className={saveState.error ? "alert alert-error" : "alert alert-success"} role="status">
          {saveState.error ?? saveState.success}
        </p>
      )}
      {(copyState.error || copyState.success) && (
        <p className={copyState.error ? "alert alert-error" : "alert alert-success"} role="status">
          {copyState.error ?? copyState.success}
        </p>
      )}

      {!canManage && (
        <p className="alert alert-warning" role="status">
          ویرایش برنامه هفته با مدیر چاپخانه است؛ شما فقط می‌بینید.
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">برنامه هفته</h2>
          <span className="muted small">
            {toFa(weekStart)} تا {toFa(weekEnd)} · {toFa(rows.length)} کارمند · {toFa(filled)} شیفت
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="muted">هنوز کارمندی ثبت نشده است.</p>
        ) : shifts.length === 0 ? (
          <p className="muted">اول یک الگوی شیفت بسازید (مثلاً صبح ۰۸:۰۰ تا ۱۶:۰۰).</p>
        ) : (
          <div className="table-wrap">
            <table className="table shift-grid">
              <thead>
                <tr>
                  <th>کارمند</th>
                  {days.map((day) => (
                    <th key={day.weekday}>
                      {day.label}
                      <div className="muted small">{toFa(day.date)}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.employeeId}>
                    <td>
                      <strong>{row.fullName}</strong>
                      <div className="muted small">
                        {row.code}
                        {row.department ? ` · ${row.department}` : ""}
                        {row.isActive ? "" : " · غیرفعال"}
                      </div>
                    </td>
                    {days.map((day) => {
                      const key = `${row.employeeId}:${day.weekday}`;
                      const value = cells[key] ?? "";
                      const shift = value ? shiftMap.get(value) : undefined;
                      return (
                        <td key={day.weekday} className="shift-cell" style={shiftCellStyle(shift?.color ?? null)}>
                          <select
                            className="input input-sm"
                            aria-label={`شیفت ${row.fullName} ${day.label}`}
                            value={value}
                            disabled={!canManage}
                            onChange={(event) =>
                              setCells((current) => ({ ...current, [key]: event.target.value }))
                            }
                          >
                            <option value="">تعطیل</option>
                            {shifts.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
          هر خانه یا یک شیفت است یا «تعطیل». هر هفته برنامه خودش را دارد؛ برای پرکردن سریع از «کپی هفته قبل» استفاده کنید.
        </p>
      </section>

      {canManage && rows.length > 0 && shifts.length > 0 && (
        <div className="quick-links">
          <form action={saveAction} className="form">
            <input type="hidden" name="weekStart" value={weekStart} />
            <input type="hidden" name="entries" value={entries} />
            <SubmitButton className="btn btn-primary" pendingText="در حال ذخیره…">
              ذخیره برنامه هفته
            </SubmitButton>
          </form>
          <form action={copyAction} className="form">
            <input type="hidden" name="weekStart" value={weekStart} />
            <SubmitButton
              className="btn btn-secondary"
              pendingText="در حال کپی…"
              disabled={previousWeekCount === 0}
              title={previousWeekCount === 0 ? "هفته قبل شیفتی ندارد" : undefined}
            >
              کپی هفته قبل
            </SubmitButton>
          </form>
          <span className="muted small">
            {previousWeekCount === 0
              ? "هفته قبل شیفتی ندارد."
              : "کپی هفته قبل برنامه فعلی این هفته را با برنامه هفته قبل جایگزین می‌کند."}
          </span>
        </div>
      )}
    </div>
  );
}
