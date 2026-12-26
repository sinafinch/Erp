"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addDaysIso } from "@/lib/format";
import { recordPaymentAction, type ActionState } from "../actions";
import { PAYMENT_METHODS, paymentReferenceLabel } from "../validation";

type Props = {
  invoiceId: string;
  remaining: number;
  today: string;
  currencyLabel: string;
};

/** Records a payment (full or partial) on an invoice. */
export function PaymentForm({ invoiceId, remaining, today, currencyLabel }: Props) {
  const [state, formAction] = useActionState(recordPaymentAction, {} as ActionState);
  const [method, setMethod] = useState("cash");

  return (
    <form action={formAction} className="form">
      <input type="hidden" name="invoiceId" value={invoiceId} />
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
          <span>مبلغ پرداخت ({currencyLabel}) — مانده: {remaining.toLocaleString("fa-IR")}</span>
          <input
            className="input num-input"
            name="amount"
            inputMode="numeric"
            dir="ltr"
            defaultValue={String(remaining)}
            required
          />
        </label>

        <label className="field">
          <span>تاریخ پرداخت</span>
          <input className="input" type="date" name="paidOn" dir="ltr" defaultValue={today} required />
        </label>

        <label className="field">
          <span>روش پرداخت</span>
          <select
            className="input"
            name="method"
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          >
            {PAYMENT_METHODS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>{paymentReferenceLabel(method)}</span>
          <input className="input" name="reference" dir="ltr" maxLength={100} />
        </label>

        {method === "cheque" && (
          <label className="field">
            <span>تاریخ سرسید چک</span>
            <input
              className="input"
              type="date"
              name="chequeDueDate"
              dir="ltr"
              defaultValue={addDaysIso(today, 30)}
              required
            />
          </label>
        )}

        <label className="field field-wide">
          <span>توضیحات (اختیاری)</span>
          <textarea className="input" name="notes" rows={2} maxLength={500} />
        </label>
      </div>

      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          ثبت پرداخت
        </SubmitButton>
      </div>
    </form>
  );
}
