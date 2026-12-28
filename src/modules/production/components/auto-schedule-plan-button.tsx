"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { autoScheduleUnscheduledAction, type ActionState } from "../actions";

/** Schedules every stage without planned time on the week planner, back to back. */
export function AutoSchedulePlanButton() {
  const router = useRouter();
  const [state, formAction] = useActionState(autoScheduleUnscheduledAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="form auto-schedule-form">
      <SubmitButton className="btn btn-primary btn-small" pendingText="در حال زمان‌بندی…">
        زمان‌بندی خودکار همه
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
