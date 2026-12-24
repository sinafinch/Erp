"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { deleteUserAction, updateUserAction, type ActionState } from "../actions";
import type { RoleSummary, UserSummary } from "../service";

type Props = {
  user: UserSummary;
  roles: RoleSummary[];
  canManage: boolean;
  isSelf: boolean;
};

export function UserEditForm({ user, roles, canManage, isSelf }: Props) {
  const [updateState, updateAction] = useActionState(updateUserAction, {} as ActionState);
  const [deleteState, deleteAction] = useActionState(deleteUserAction, {} as ActionState);

  return (
    <div className="stack-lg">
      <form action={updateAction} className="form">
        <input type="hidden" name="id" value={user.id} />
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

        <label className="field">
          <span>نام و نام خانوادگی</span>
          <input
            className="input"
            name="fullName"
            defaultValue={user.fullName}
            disabled={!canManage}
            required
            maxLength={120}
          />
        </label>

        <label className="field">
          <span>ایمیل (قابل تغییر نیست)</span>
          <input className="input" dir="ltr" value={user.email} readOnly disabled />
        </label>

        <label className="field">
          <span>نقش</span>
          <select className="input" name="roleId" defaultValue={user.roleId} disabled={!canManage}>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>

        <label className="check">
          <input
            type="checkbox"
            name="isActive"
            defaultChecked={user.isActive}
            disabled={!canManage || isSelf}
          />
          <span>
            حساب فعال است
            {isSelf && <span className="muted"> (حساب خودتان را نمی‌توانید غیرفعال کنید)</span>}
          </span>
        </label>

        {canManage && (
          <label className="field">
            <span>رمز عبور جدید (اختیاری)</span>
            <input
              className="input"
              name="newPassword"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              minLength={8}
              placeholder="خالی بگذارید تا عوض نشود"
            />
          </label>
        )}

        {canManage && (
          <div className="form-actions">
            <SubmitButton pendingText="در حال ذخیره…">ذخیره تغییرات</SubmitButton>
          </div>
        )}
      </form>

      {canManage && !isSelf && (
        <form
          action={deleteAction}
          className="card card-danger"
          onSubmit={(event) => {
            if (!window.confirm(`کاربر «${user.fullName}» حذف شود؟ این کار برگشت‌پذیر نیست.`)) {
              event.preventDefault();
            }
          }}
        >
          <input type="hidden" name="id" value={user.id} />
          {deleteState.error && (
            <p className="alert alert-error" role="alert">
              {deleteState.error}
            </p>
          )}
          <p className="muted">
            حذف کاربر برای همیشه. اگر فقط می‌خواهید دسترسی او قطع شود، تیک «حساب فعال است» را
            بردارید و ذخیره کنید.
          </p>
          <div className="form-actions">
            <SubmitButton className="btn btn-danger" pendingText="در حال حذف…">
              حذف کاربر
            </SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}
