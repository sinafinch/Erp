"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { autoScheduleAction, type ActionState } from "../actions";

type Props = { jobId: string; disabled?: boolean };

/** Packs the remaining stages of one job back to back. */
export function AutoScheduleButton({ jobId, disabled = false }: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(autoScheduleAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="form auto-schedule-form">
      <input type="hidden" name="jobId" value={jobId} />
      <SubmitButton className="btn btn-primary btn-small" pendingText="در حال زمان‌بندی…" disabled={disabled}>
        زمان‌بندی خودکار
      </SubmitButton>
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
