"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createPriceListAction, type ActionState } from "../actions";

export function PriceListCreateForm() {
  const [state, formAction] = useActionState(createPriceListAction, {} as ActionState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="form">
      <h3 className="card-title">لیست قیمت جدید</h3>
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
          <span>نام لیست قیمت</span>
          <input
            className="input"
            name="name"
            required
            maxLength={100}
            placeholder="مثلاً قیمت عمده یا قیمت دولتی"
          />
        </label>
        <label className="field">
          <span>توضیح (اختیاری)</span>
          <input className="input" name="description" maxLength={300} />
        </label>
      </div>
      <p className="muted small">
        قیمت‌هایی که در این لیست وارد می‌کنید فقط برای همین لیست هستند. کالاهایی که در این لیست
        قیمت ندارند، با قیمت پایه حساب می‌شوند.
      </p>
      <div className="form-actions">
        <SubmitButton pendingText="در حال ساختن…">ساختن لیست قیمت</SubmitButton>
      </div>
    </form>
  );
}
