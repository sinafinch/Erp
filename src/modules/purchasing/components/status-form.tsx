"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changePurchaseStatusAction, type ActionState } from "../actions";
import { purchaseStatusLabel, type PurchaseStatus } from "../validation";

type Props = {
  invoiceId: string;
  targets: PurchaseStatus[];
  todayIso: string;
};

/**
 * Changes the purchase invoice status along the allowed paths.
 * When the target is «دریافت‌شده», the receive date can be set (default: today).
 */
export function ChangeStatusForm({ invoiceId, targets, todayIso }: Props) {
  const [state, formAction] = useActionState(changePurchaseStatusAction, {} as ActionState);
  const [selected, setSelected] = useState<PurchaseStatus>(targets[0]);
  if (targets.length === 0) return null;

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
      <div className="status-form-row">
        <label className="field">
          <span>تغییر وضعیت به</span>
          <select
            className="input"
            name="status"
            value={selected}
            onChange={(event) => setSelected(event.target.value as PurchaseStatus)}
          >
            {targets.map((target) => (
              <option key={target} value={target}>
                {purchaseStatusLabel(target)}
                {target === "received" ? " (ثبت ورود انبار)" : ""}
                {target === "cancelled" ? " (لغو فاکتور)" : ""}
              </option>
            ))}
          </select>
        </label>
        {selected === "received" && (
          <label className="field">
            <span>تاریخ دریافت</span>
            <input
              className="input"
              type="date"
              name="receivedDate"
              dir="ltr"
              defaultValue={todayIso}
              key="received-date"
            />
          </label>
        )}
        <label className="field">
          <span>یادداشت (اختیاری)</span>
          <input className="input" name="note" maxLength={300} />
        </label>
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          ثبت وضعیت
        </SubmitButton>
      </div>
      <p className="muted small">
        {selected === "received"
          ? "با «دریافت‌شده» برای هر سطر کالای انبارداری‌شده یک گردش «ورود (خرید)» در انبار همان سطر ساخته می‌شود."
          : selected === "cancelled"
            ? "فاکتور لغو‌شده نهایی است. اگر فاکتور دریافت شده باشد، گردش‌های ورود آن «معکوس» می‌شوند."
            : "تغییر وضعیت با نام شما و تاریخ در سابقه فاکتور ثبت می‌شود."}
      </p>
    </form>
  );
}
