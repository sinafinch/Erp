"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { setCurrencyAction, type ActionState } from "../actions";

const CURRENCY_OPTIONS = [
  { key: "toman", label: "تومان" },
  { key: "rial", label: "ریال" },
] as const;

type Props = {
  current: string;
  locked: boolean;
};

export function CurrencyForm({ current, locked }: Props) {
  const [state, formAction] = useActionState(setCurrencyAction, {} as ActionState);

  return (
    <form action={formAction} className="form">
      <h2 className="card-title">واحد پول قیمت‌ها</h2>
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

      <div className="radio-row">
        {CURRENCY_OPTIONS.map((currency) => (
          <label key={currency.key} className="check">
            <input
              type="radio"
              name="currency"
              value={currency.key}
              defaultChecked={currency.key === current}
              disabled={locked}
            />
            <span>{currency.label}</span>
          </label>
        ))}
      </div>

      <p className="note">
        {locked
          ? "چون کالا یا خدمت ثبت شده است، واحد پول دیگر عوض نمی‌شود. اگر اشتباه انتخاب شده، اول کالاها را حذف کنید."
          : "واحد پول را یک بار انتخاب کنید. بعد از ثبت اولین کالا، دیگر قابل تغییر نیست."}
      </p>

      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…" disabled={locked}>
          ذخیره واحد پول
        </SubmitButton>
      </div>
    </form>
  );
}
