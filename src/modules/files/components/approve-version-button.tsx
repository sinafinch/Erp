"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { approveVersionAction, type ActionState } from "../actions";

type Props = { versionId: string };

/** Marks this version as the approved version of the file. */
export function ApproveVersionButton({ versionId }: Props) {
  const [state, formAction] = useActionState(approveVersionAction, {} as ActionState);
  const router = useRouter();

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="inline-form-wrap">
      <input type="hidden" name="versionId" value={versionId} />
      <SubmitButton className="btn btn-primary btn-small" pendingText="در حال ثبت…">
        تأیید این نسخه
      </SubmitButton>
      {state.error && (
        <span className="alert alert-error" role="alert">
          {state.error}
        </span>
      )}
      {state.success && (
        <span className="alert alert-success" role="status">
          {state.success}
        </span>
      )}
    </form>
  );
}
