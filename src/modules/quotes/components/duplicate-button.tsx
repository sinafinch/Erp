"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { duplicateQuoteAction, type ActionState } from "../actions";

/** Makes a new draft copy of the quote with a new number. */
export function DuplicateButton({ quoteId }: { quoteId: string }) {
  const [state, formAction] = useActionState(duplicateQuoteAction, {} as ActionState);

  return (
    <form action={formAction} className="inline-form-wrap">
      <input type="hidden" name="id" value={quoteId} />
      <SubmitButton className="btn btn-secondary" pendingText="در حال رونوشت…">
        رونوشت
      </SubmitButton>
      {state.error && (
        <span className="price-feedback err" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
