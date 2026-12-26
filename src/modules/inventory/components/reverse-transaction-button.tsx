"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { reverseTransactionAction, type ActionState } from "../actions";

type Props = { transactionId: string };

/** Reverses a wrong transaction by adding the opposite row. Rows are never deleted. */
export function ReverseTransactionButton({ transactionId }: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(reverseTransactionAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form
      action={formAction}
      className="row-action-form"
      onSubmit={(event) => {
        if (!window.confirm("گردش معکوس ثبت شود؟ موجودی به حالت قبل برمی‌گردد و هر دو گردش می‌مانند.")) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="transactionId" value={transactionId} />
      <SubmitButton className="btn btn-secondary btn-small" pendingText="در حال ثبت…">
        معکوس
      </SubmitButton>
      {state.success && (
        <span className="alert alert-success" role="status">
          {state.success}
        </span>
      )}
      {state.error && (
        <span className="alert alert-error" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
