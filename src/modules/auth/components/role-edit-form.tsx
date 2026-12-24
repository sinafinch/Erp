"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { deleteRoleAction, updateRoleAction, type ActionState } from "../actions";
import { PERMISSIONS, SYSTEM_ROLE_KEYS } from "../permissions";
import type { RoleSummary } from "../service";

type Props = {
  role: RoleSummary;
  canManage: boolean;
};

export function RoleEditForm({ role, canManage }: Props) {
  const [updateState, updateAction] = useActionState(updateRoleAction, {} as ActionState);
  const [deleteState, deleteAction] = useActionState(deleteRoleAction, {} as ActionState);

  const isAdminRole = role.key === SYSTEM_ROLE_KEYS.admin;
  const editable = canManage && !isAdminRole;
  const granted = new Set(role.permissions);

  return (
    <div className="stack">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            {role.name}
            {role.isSystem && <span className="badge badge-blue role-tag">پیش‌فرض</span>}
          </h2>
          {role.description && <p className="muted">{role.description}</p>}
        </div>
        <span className="muted small">کاربران: {role.userCount}</span>
      </div>

      {editable ? (
        <form action={updateAction} className="form">
          <input type="hidden" name="id" value={role.id} />
          {updateState.error && (
            <p className="alert alert-error" role="alert">
              {updateState.error}
            </p>
          )}
          {updateState.success && (
            <p className="alert alert-success" role="status">
              {updateState.success}
            </p>
          )}

          <div className="two-col">
            <label className="field">
              <span>نام نقش</span>
              <input className="input" name="name" defaultValue={role.name} required maxLength={120} />
            </label>
            <label className="field">
              <span>توضیح (اختیاری)</span>
              <input
                className="input"
                name="description"
                defaultValue={role.description ?? ""}
                maxLength={300}
              />
            </label>
          </div>

          <fieldset className="checks">
            <legend>دسترسی‌ها</legend>
            {PERMISSIONS.map((permission) => (
              <label key={permission.key} className="check">
                <input
                  type="checkbox"
                  name="permissions"
                  value={permission.key}
                  defaultChecked={granted.has(permission.key)}
                />
                <span>{permission.label}</span>
              </label>
            ))}
          </fieldset>

          <div className="form-actions">
            <SubmitButton pendingText="در حال ذخیره…">ذخیره نقش</SubmitButton>
          </div>
        </form>
      ) : (
        <div className="badges">
          {isAdminRole ? (
            <span className="muted">این نقش همه دسترسی‌ها را دارد و قابل تغییر نیست.</span>
          ) : role.permissions.length === 0 ? (
            <span className="muted">این نقش هیچ دسترسی‌ای ندارد.</span>
          ) : (
            PERMISSIONS.filter((p) => granted.has(p.key)).map((p) => (
              <span key={p.key} className="badge badge-gray">
                {p.label}
              </span>
            ))
          )}
        </div>
      )}

      {canManage && !role.isSystem && (
        <form
          action={deleteAction}
          onSubmit={(event) => {
            if (!window.confirm(`نقش «${role.name}» حذف شود؟`)) event.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={role.id} />
          {deleteState.error && (
            <p className="alert alert-error" role="alert">
              {deleteState.error}
            </p>
          )}
          <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
            حذف نقش
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
