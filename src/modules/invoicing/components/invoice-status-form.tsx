"use client";

import { useActionState } from "react";
import { changeInvoiceStatusAction, type ActionState } from "../actions";
import { manualInvoiceTargets, invoiceStatusLabel } from "../validation";

type Props = { invoiceId: string; status: string };

const BUTTON_CLASS: Record<string, string> = {
  issued: "btn btn-primary",
  cancelled: "btn btn-danger",
};

/** Manual status change of an invoice: issue a draft, or cancel a draft/issued invoice. */
export function InvoiceStatusForm({ invoiceId, status }: Props) {
  const [state, formAction] = useActionState(changeInvoiceStatusAction, {} as ActionState);
  const targets = manualInvoiceTargets(status);
  if (targets.length === 0) return null;

  return (
    <form action={formAction} className="status-form">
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
      <label className="field">
        <span>یادداشت تغییر وضعیت (اختیاری)</span>
        <input
          className="input input-sm"
          name="note"
          maxLength={300}
          placeholder={status === "draft" ? "مثلاً تأیید مشتری" : "مثلاً درخواست مشتری"}
        />
      </label>
      <div className="quick-links">
        {targets.map((target) => (
          <button
            key={target}
            type="submit"
            name="status"
            value={target}
            className={BUTTON_CLASS[target] ?? "btn btn-secondary"}
          >
            {target === "issued" ? "صدور صورت‌حساب" : `لغو صورت‌حساب (${invoiceStatusLabel(target)})`}
          </button>
        ))}
      </div>
    </form>
  );
}
