"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { deletePriceListAction, updatePriceListAction, type ActionState } from "../actions";
import type { PriceListSummary } from "../service";

export function PriceListEditForm({ list }: { list: PriceListSummary }) {
  const [updateState, updateAction] = useActionState(updatePriceListAction, {} as ActionState);
  const [deleteState, deleteAction] = useActionState(deletePriceListAction, {} as ActionState);

  return (
    <div className="stack-lg">
      <form action={updateAction} className="form">
        <input type="hidden" name="id" value={list.id} />
        <h3 className="card-title">مشخصات لیست قیمت</h3>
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
            <span>نام لیست</span>
            <input
              className="input"
              name="name"
              defaultValue={list.name}
              required
              maxLength={100}
            />
          </label>
          <label className="field">
            <span>توضیح (اختیاری)</span>
            <input
              className="input"
              name="description"
              defaultValue={list.description ?? ""}
              maxLength={300}
            />
          </label>
        </div>
        <div className="form-actions">
          <SubmitButton pendingText="در حال ذخیره…">ذخیره مشخصات</SubmitButton>
        </div>
      </form>

      <form
        action={deleteAction}
        onSubmit={(event) => {
          if (!window.confirm(`لیست «${list.name}» حذف شود؟ قیمت‌های این لیست پاک می‌شوند و قیمت پایه اعمال می‌شود.`)) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="id" value={list.id} />
        {deleteState.error && (
          <p className="alert alert-error" role="alert">
            {deleteState.error}
          </p>
        )}
        <div className="form-actions">
          <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
            حذف این لیست قیمت
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
