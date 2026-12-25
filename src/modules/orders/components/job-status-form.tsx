"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changeJobStatusAction, type ActionState } from "../actions";
import { JOB_STATUSES, allowedJobTransitions } from "../status";

type Props = { jobId: string; status: string };

/**
 * Changes the status of one job with an optional note. The order status is
 * derived again on the server; the page refresh brings the new badges.
 */
export function JobStatusForm({ jobId, status }: Props) {
  const [state, formAction] = useActionState(changeJobStatusAction, {} as ActionState);
  const router = useRouter();
  const targets = allowedJobTransitions(status);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  if (targets.length === 0) return null;

  return (
    <form action={formAction} className="job-status-form">
      <input type="hidden" name="jobId" value={jobId} />
      <select className="input" name="status" defaultValue={targets[0]} aria-label="وضعیت جدید کار">
        {JOB_STATUSES.filter((item) => targets.includes(item.key)).map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
      <input
        className="input note-input"
        type="text"
        name="note"
        maxLength={500}
        placeholder="یادداشت (اختیاری)"
        aria-label="یادداشت کار"
      />
      <SubmitButton className="btn btn-primary btn-small" pendingText="در حال ثبت…">
        ثبت وضعیت
      </SubmitButton>
      {state.error && (
        <p className="alert alert-error job-form-msg" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="alert alert-success job-form-msg" role="status">
          {state.success}
        </p>
      )}
      {state.warning && (
        <p className="alert alert-warning job-form-msg" role="status">
          {state.warning}
        </p>
      )}
    </form>
  );
}
