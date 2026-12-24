"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { changePasswordAction, type ActionState } from "../actions";

export function ChangePasswordForm() {
  const [state, formAction] = useActionState(changePasswordAction, {} as ActionState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="form">
      <h2 className="card-title">تغییر رمز عبور</h2>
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
        <span>رمز عبور فعلی</span>
        <input
          className="input"
          name="currentPassword"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
        />
      </label>
      <label className="field">
        <span>رمز عبور جدید</span>
        <input
          className="input"
          name="newPassword"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={8}
          required
          placeholder="حداقل ۸ کاراکتر"
        />
      </label>
      <label className="field">
        <span>تکرار رمز عبور جدید</span>
        <input
          className="input"
          name="confirmPassword"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…">تغییر رمز عبور</SubmitButton>
      </div>
    </form>
  );
}
