"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { loginAction, type ActionState } from "../actions";

export function LoginForm() {
  const [state, formAction] = useActionState(loginAction, {} as ActionState);

  return (
    <form action={formAction} className="form">
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <label className="field">
        <span>ایمیل</span>
        <input
          className="input"
          name="email"
          type="email"
          dir="ltr"
          autoComplete="username"
          placeholder="admin@chapkhane.local"
          required
        />
      </label>
      <label className="field">
        <span>رمز عبور</span>
        <input
          className="input"
          name="password"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
        />
      </label>
      <SubmitButton pendingText="در حال ورود…">ورود به سامانه</SubmitButton>
    </form>
  );
}
