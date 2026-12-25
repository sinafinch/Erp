"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toPersianDigits } from "@/lib/format";
import { createTagAction, deleteTagAction, type ActionState } from "../actions";
import type { TagSummary } from "../service";

export function TagManager({ tags, canManage }: { tags: TagSummary[]; canManage: boolean }) {
  const [createState, createAction] = useActionState(createTagAction, {} as ActionState);
  const [deleteState, deleteAction] = useActionState(deleteTagAction, {} as ActionState);

  return (
    <div className="stack-lg">
      {deleteState.error && (
        <p className="alert alert-error" role="alert">
          {deleteState.error}
        </p>
      )}
      {deleteState.success && (
        <p className="alert alert-success" role="status">
          {deleteState.success}
        </p>
      )}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>برچسب</th>
              <th>تعداد مشتری</th>
              {canManage && <th></th>}
            </tr>
          </thead>
          <tbody>
            {tags.map((tag) => (
              <tr key={tag.id}>
                <td>
                  <span className="badge badge-gray">{tag.name}</span>
                </td>
                <td>{toPersianDigits(tag.customerCount)}</td>
                {canManage && (
                  <td>
                    <form
                      action={deleteAction}
                      onSubmit={(event) => {
                        const question =
                          tag.customerCount > 0
                            ? `برچسب «${tag.name}» از ${toPersianDigits(tag.customerCount)} مشتری برداشته شود؟`
                            : `برچسب «${tag.name}» حذف شود؟`;
                        if (!window.confirm(question)) event.preventDefault();
                      }}
                    >
                      <input type="hidden" name="id" value={tag.id} />
                      <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
                        حذف
                      </SubmitButton>
                    </form>
                  </td>
                )}
              </tr>
            ))}
            {tags.length === 0 && (
              <tr>
                <td colSpan={canManage ? 3 : 2} className="muted">
                  هنوز برچسبی ساخته نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {canManage && (
        <form action={createAction} className="form">
          <h3 className="card-title">برچسب جدید</h3>
          {createState.error && (
            <p className="alert alert-error" role="alert">
              {createState.error}
            </p>
          )}
          {createState.success && (
            <p className="alert alert-success" role="status">
              {createState.success}
            </p>
          )}
          <div className="two-col">
            <label className="field">
              <span>نام برچسب</span>
              <input className="input" name="name" required maxLength={60} placeholder="مثلاً مشتری ویژه" />
            </label>
            <div className="filter-actions">
              <SubmitButton pendingText="در حال ساختن…">افزودن برچسب</SubmitButton>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
