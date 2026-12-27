"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  removeEmployeePhotoAction,
  uploadEmployeePhotoAction,
  type ActionState,
} from "../actions";

type Props = { employeeId: string; hasPhoto: boolean };

/** Upload or remove the employee photo (JPG/PNG/WebP, at most 2 MB). */
export function PhotoForm({ employeeId, hasPhoto }: Props) {
  const [uploadState, uploadAction] = useActionState(uploadEmployeePhotoAction, {} as ActionState);
  const [removeState, removeAction] = useActionState(removeEmployeePhotoAction, {} as ActionState);

  return (
    <div className="stack">
      <form action={uploadAction} className="form">
        <input type="hidden" name="employeeId" value={employeeId} />
        <div className="quick-links">
          <label className="field">
            <span>عکس کارمند (JPG، PNG یا WebP — حداکثر ۲ مگابایت)</span>
            <input className="input" type="file" name="photo" accept="image/jpeg,image/png,image/webp" required />
          </label>
          <SubmitButton className="btn btn-secondary" pendingText="در حال بارگذاری…">
            {hasPhoto ? "جایگزینی عکس" : "بارگذاری عکس"}
          </SubmitButton>
        </div>
        {uploadState.error && (
          <p className="alert alert-error" role="alert">
            {uploadState.error}
          </p>
        )}
        {uploadState.success && (
          <p className="alert alert-success" role="status">
            {uploadState.success}
          </p>
        )}
      </form>

      {hasPhoto && (
        <form action={removeAction} className="form">
          <input type="hidden" name="employeeId" value={employeeId} />
          <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
            حذف عکس
          </SubmitButton>
          {removeState.error && (
            <p className="alert alert-error" role="alert">
              {removeState.error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
