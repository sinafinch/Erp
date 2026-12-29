"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { applyStockCountAction, type ActionState } from "../actions";

/** Applies a draft stock count: writes the adjustment rows and locks it. */
export function ApplyStockCountButton({ countId }: { countId: string }) {
  const [state, formAction] = useActionState(applyStockCountAction, {} as ActionState);

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="countId" value={countId} />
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
      <div className="quick-links">
        <SubmitButton>اعمال انبارگردانی و اصلاح موجودی</SubmitButton>
      </div>
    </form>
  );
}
