"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changeStageStatusAction, type ActionState } from "../actions";
import { allowedStageTransitions, stageStatusLabel } from "../status";

type Props = { stageId: string; jobId: string; status: string };

/** Changes the status of one stage (start, finish, pause, resume). */
export function StageStatusForm({ stageId, jobId, status }: Props) {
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
