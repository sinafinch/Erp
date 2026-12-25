"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addContactAction, type ActionState } from "../actions";

export function ContactAddForm({ customerId }: { customerId: string }) {
  const [state, formAction] = useActionState(addContactAction, {} as ActionState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="form">
      <input type="hidden" name="customerId" value={customerId} />
      <h3 className="card-title">افزودن رابط جدید</h3>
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
          <span>نام رابط</span>
          <input className="input" name="name" required maxLength={120} />
        </label>
        <label className="field">
          <span>سمت (اختیاری)</span>
          <input className="input" name="position" maxLength={120} placeholder="مثلاً مدیر خرید" />
        </label>
        <label className="field">
          <span>تلفن (اختیاری)</span>
          <input className="input" name="phone" dir="ltr" inputMode="tel" placeholder="09121234567" />
        </label>
        <label className="field">
          <span>ایمیل (اختیاری)</span>
          <input
            className="input"
            name="email"
            type="email"
            dir="ltr"
            placeholder="name@example.com"
          />
        </label>
      </div>
      <div className="form-actions">
        <SubmitButton pendingText="در حال افزودن…">افزودن رابط</SubmitButton>
      </div>
    </form>
  );
}
