"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { returnPaymentAction, type ActionState } from "../actions";

type Props = { paymentId: string; paidOn: string; today: string };

/** Marks an active payment as returned (for example a bounced cheque). The payment row stays. */
export function ReturnPaymentButton({ paymentId, paidOn, today }: Props) {
  const [state, formAction] = useActionState(returnPaymentAction, {} as ActionState);

  return (
    <details className="return-box">
      <summary className="link-button">برگشت پرداخت / برگشت چک</summary>
      <form action={formAction} className="form">
        <input type="hidden" name="paymentId" value={paymentId} />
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
        <div className="two-col">
          <label className="field">
            <span>تاریخ برگشت</span>
            <input
              className="input input-sm"
              type="date"
              name="returnedOn"
              dir="ltr"
              defaultValue={today >= paidOn ? today : paidOn}
              min={paidOn}
              required
            />
          </label>
          <label className="field">
            <span>دلیل برگشت (اختیاری)</span>
            <input className="input input-sm" name="note" maxLength={300} placeholder="مثلاً چک برگشتی" />
          </label>
        </div>
        <p className="muted small">
          پرداخت حذف نمی‌شود؛ با وضعیت «برگشت‌خورده» می‌ماند و مانده صورت‌حساب دوباره حساب می‌شود.
        </p>
        <div className="form-actions">
          <SubmitButton className="btn btn-danger btn-small" pendingText="در حال ثبت…">
            ثبت برگشت
          </SubmitButton>
        </div>
      </form>
    </details>
  );
}
