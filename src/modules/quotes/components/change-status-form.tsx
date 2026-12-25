"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changeQuoteStatusAction, type ActionState } from "../actions";
import { QUOTE_STATUSES, allowedTransitions } from "../validation";

type Props = { quoteId: string; status: string };

/** Sends the quote to the next allowed status. Each change is recorded in the history. */
export function ChangeStatusForm({ quoteId, status }: Props) {
  const [state, formAction] = useActionState(changeQuoteStatusAction, {} as ActionState);
  const targets = allowedTransitions(status);
  if (targets.length === 0) return null;

  return (
    <form action={formAction} className="form">
      <input type="hidden" name="id" value={quoteId} />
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
      <div className="status-form-row">
        <label className="field">
          <span>تغییر وضعیت به</span>
          <select className="input" name="status" defaultValue={targets[0]}>
            {QUOTE_STATUSES.filter((item) => targets.includes(item.key)).map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          ثبت وضعیت
        </SubmitButton>
      </div>
      <p className="muted small">تغییر وضعیت با نام شما و تاریخ در سابقه پیش‌فاکتور ثبت می‌شود.</p>
    </form>
  );
}
