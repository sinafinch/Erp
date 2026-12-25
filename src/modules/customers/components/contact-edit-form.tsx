"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { deleteContactAction, updateContactAction, type ActionState } from "../actions";
import type { ContactSummary } from "../service";

type Props = {
  customerId: string;
  contact: ContactSummary;
};

export function ContactEditForm({ customerId, contact }: Props) {
  const [updateState, updateAction] = useActionState(updateContactAction, {} as ActionState);
  const [deleteState, deleteAction] = useActionState(deleteContactAction, {} as ActionState);

  return (
    <div className="stack-lg">
      <form action={updateAction} className="form">
        <input type="hidden" name="customerId" value={customerId} />
        <input type="hidden" name="contactId" value={contact.id} />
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
            <span>نام رابط</span>
            <input className="input" name="name" defaultValue={contact.name} required maxLength={120} />
          </label>
          <label className="field">
            <span>سمت (اختیاری)</span>
            <input
              className="input"
              name="position"
              defaultValue={contact.position ?? ""}
              maxLength={120}
              placeholder="مثلاً مدیر خرید"
            />
          </label>
          <label className="field">
            <span>تلفن (اختیاری)</span>
            <input
              className="input"
              name="phone"
              dir="ltr"
              inputMode="tel"
              defaultValue={contact.phone ?? ""}
            />
          </label>
          <label className="field">
            <span>ایمیل (اختیاری)</span>
            <input
              className="input"
              name="email"
              type="email"
              dir="ltr"
              defaultValue={contact.email ?? ""}
            />
          </label>
        </div>

        <div className="form-actions">
          <SubmitButton pendingText="در حال ذخیره…">ذخیره تغییرات</SubmitButton>
        </div>
      </form>

      <form
        action={deleteAction}
        className="card card-danger"
        onSubmit={(event) => {
          if (!window.confirm(`رابط «${contact.name}» حذف شود؟`)) event.preventDefault();
        }}
      >
        <input type="hidden" name="customerId" value={customerId} />
        <input type="hidden" name="contactId" value={contact.id} />
        {deleteState.error && (
          <p className="alert alert-error" role="alert">
            {deleteState.error}
          </p>
        )}
        <p className="muted">این رابط از فهرست مخاطبان این مشتری حذف می‌شود.</p>
        <div className="form-actions">
          <SubmitButton className="btn btn-danger" pendingText="در حال حذف…">
            حذف رابط
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
