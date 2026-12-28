"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changeStageStatusAction, type ActionState } from "../actions";
import { allowedStageTransitions, stageStatusLabel } from "../status";

type Props = {
  stageId: string;
  jobId: string;
  status: string;
  printedQuantity: number | null;
  wasteQuantity: number | null;
  actualStart: string;
  actualEnd: string;
};

/**
 * Changes the status of one stage (start, finish, pause, resume) and records
 * the work log of the station: printed quantity, waste quantity and the real
 * start and end. With «بدون تغییر وضعیت» only the work log is saved.
 */
export function StageStatusForm({
  stageId,
  jobId,
  status,
  printedQuantity,
  wasteQuantity,
  actualStart,
  actualEnd,
}: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(changeStageStatusAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  const next = allowedStageTransitions(status);
  if (next.length === 0) return null;

  return (
    <form action={formAction} className="form stage-status-form">
      <input type="hidden" name="stageId" value={stageId} />
      <input type="hidden" name="jobId" value={jobId} />
      <div className="stage-status-row">
        <select className="input input-small" name="status" aria-label="وضعیت جدید" defaultValue={next[0]}>
          {next.map((item) => (
            <option key={item} value={item}>
              {stageStatusLabel(item)}
            </option>
          ))}
          <option value={status}>بدون تغییر وضعیت</option>
        </select>
        <input
          className="input input-small"
          type="text"
          name="note"
          maxLength={500}
          placeholder="یادداشت (اختیاری)"
          aria-label="یادداشت تغییر وضعیت"
        />
        <SubmitButton className="btn btn-primary btn-small" pendingText="در حال ثبت…">
          ثبت وضعیت
        </SubmitButton>
      </div>
      <details className="stage-worklog">
        <summary>اطلاعات کار: تولید، ضایعات، ساعت</summary>
        <div className="stage-worklog-grid">
          <label className="field">
            <span>شروع واقعی</span>
            <input className="input input-small" type="datetime-local" name="actualStart" defaultValue={actualStart} />
          </label>
          <label className="field">
            <span>پایان واقعی (هنگام تمام شدن)</span>
            <input className="input input-small" type="datetime-local" name="actualEnd" defaultValue={actualEnd} />
          </label>
          <label className="field">
            <span>تعداد تولید</span>
            <input
              className="input input-small"
              type="text"
              inputMode="decimal"
              name="printedQuantity"
              defaultValue={printedQuantity === null ? "" : String(printedQuantity)}
            />
          </label>
          <label className="field">
            <span>تعداد ضایعات</span>
            <input
              className="input input-small"
              type="text"
              inputMode="decimal"
              name="wasteQuantity"
              defaultValue={wasteQuantity === null ? "" : String(wasteQuantity)}
            />
          </label>
        </div>
        <p className="muted small">
          اگر خالی بگذارید، هنگام شروع یا تمام شدن، زمان همان لحظه ثبت می‌شود.
        </p>
      </details>
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="alert alert-success" role="status">
          {state.success}
        </p>
      )}
      {state.warning && (
        <p className="alert alert-warning" role="status">
          {state.warning}
        </p>
      )}
    </form>
  );
}
