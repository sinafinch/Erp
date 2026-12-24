"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createRoleAction, type ActionState } from "../actions";
import { PERMISSIONS } from "../permissions";

export function RoleCreateForm() {
  const [state, formAction] = useActionState(createRoleAction, {} as ActionState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="form">
      <h3 className="card-title">نقش جدید</h3>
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
          <span>نام نقش</span>
          <input className="input" name="name" required maxLength={120} />
        </label>
        <label className="field">
          <span>توضیح (اختیاری)</span>
          <input className="input" name="description" maxLength={300} />
        </label>
      </div>

      <fieldset className="checks">
        <legend>دسترسی‌ها</legend>
        {PERMISSIONS.map((permission) => (
          <label key={permission.key} className="check">
            <input type="checkbox" name="permissions" value={permission.key} />
            <span>{permission.label}</span>
          </label>
        ))}
      </fieldset>

      <div className="form-actions">
        <SubmitButton pendingText="در حال ساختن…">ساختن نقش</SubmitButton>
      </div>
    </form>
  );
}
