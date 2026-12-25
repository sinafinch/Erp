"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { cancelOrderAction, type ActionState } from "../actions";

type Props = { orderId: string };

/** Manual cancel of an order. Open jobs become cancelled too. */
export function CancelOrderButton({ orderId }: Props) {
  const [state, formAction] = useActionState(cancelOrderAction, {} as ActionState);
  const router = useRouter();

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form
      action={formAction}
      className="inline-form-wrap"
      onSubmit={(event) => {
        if (!window.confirm("سفارش لغو شود؟ کارهای باز هم لغو می‌شوند.")) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <SubmitButton className="btn btn-danger btn-small" pendingText="در حال لغو…">
        لغو سفارش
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
