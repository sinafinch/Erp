"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createUserAction, type ActionState } from "../actions";
import { SYSTEM_ROLE_KEYS } from "../permissions";
import type { RoleSummary } from "../service";

export function UserCreateForm({ roles }: { roles: RoleSummary[] }) {
  const [state, formAction] = useActionState(createUserAction, {} as ActionState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  const defaultRoleId =
    roles.find((r) => r.key === SYSTEM_ROLE_KEYS.operator)?.id ?? roles.at(-1)?.id;

  return (
    <form ref={formRef} action={formAction} className="form form-grid">
      <h3 className="card-title">کاربر جدید</h3>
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
        <span>نام و نام خانوادگی</span>
        <input className="input" name="fullName" required maxLength={120} />
      </label>
      <label className="field">
        <span>ایمیل</span>
        <input
          className="input"
          name="email"
          type="email"
          dir="ltr"
          placeholder="name@example.com"
          required
        />
      </label>
      <label className="field">
        <span>رمز عبور اولیه</span>
        <input
          className="input"
          name="password"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={8}
          required
          placeholder="حداقل ۸ کاراکتر"
        />
      </label>
      <label className="field">
        <span>نقش</span>
        <select className="input" name="roleId" defaultValue={defaultRoleId} required>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
      </label>
      <div className="form-actions">
        <SubmitButton pendingText="در حال ساختن…">ساختن کاربر</SubmitButton>
      </div>
    </form>
  );
}
