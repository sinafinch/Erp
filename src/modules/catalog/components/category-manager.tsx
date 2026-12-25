"use client";

import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toPersianDigits } from "@/lib/format";
import {
  createCategoryAction,
  deleteCategoryAction,
  updateCategoryAction,
  type ActionState,
} from "../actions";
import type { CategorySummary } from "../service";
import { CATEGORY_KINDS } from "../validation";

function CategoryCreateForm() {
  const [state, formAction] = useActionState(createCategoryAction, {} as ActionState);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="form">
      <h3 className="card-title">دسته‌بندی جدید</h3>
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
          <span>نام دسته</span>
          <input className="input" name="name" required maxLength={100} placeholder="مثلاً خدمات ویژه" />
        </label>
        <label className="field">
          <span>نوع دسته</span>
          <select className="input" name="kind" defaultValue="general">
            {CATEGORY_KINDS.map((kind) => (
              <option key={kind.key} value={kind.key}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field field-wide">
          <span>توضیح (اختیاری)</span>
          <input className="input" name="description" maxLength={300} />
        </label>
      </div>
      <div className="form-actions">
        <SubmitButton pendingText="در حال ساختن…">ساختن دسته</SubmitButton>
      </div>
    </form>
  );
}

function CategoryRow({
  category,
  canManage,
}: {
  category: CategorySummary;
  canManage: boolean;
}) {
  const [updateState, updateAction] = useActionState(updateCategoryAction, {} as ActionState);
  const [deleteState, deleteAction] = useActionState(deleteCategoryAction, {} as ActionState);

  return (
    <div className="card">
      <div className="card-head">
        <h3 className="card-title">
          {category.name}
          <span className="badge badge-gray">{toPersianDigits(category.itemCount)} کالا</span>
        </h3>
      </div>

      <form action={updateAction} className="form">
        <input type="hidden" name="id" value={category.id} />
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
            <span>نام دسته</span>
            <input
              className="input"
              name="name"
              defaultValue={category.name}
              disabled={!canManage}
              required
              maxLength={100}
            />
          </label>
          <label className="field">
            <span>نوع دسته</span>
            <select className="input" name="kind" defaultValue={category.kind} disabled={!canManage}>
              {CATEGORY_KINDS.map((kind) => (
                <option key={kind.key} value={kind.key}>
                  {kind.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field field-wide">
            <span>توضیح (اختیاری)</span>
            <input
              className="input"
              name="description"
              defaultValue={category.description ?? ""}
              disabled={!canManage}
              maxLength={300}
            />
          </label>
        </div>
        <p className="muted small">
          نوع دسته تعیین می‌کند فرم کالا چه فیلدهای اضافه‌ای نشان دهد: «کاغذ» فیلدهای نوع، گراماژ و
          ابعاد؛ «خدمات پس از چاپ» فیلد نوع کار.
        </p>
        {canManage && (
          <div className="form-actions">
            <SubmitButton pendingText="در حال ذخیره…">ذخیره دسته</SubmitButton>
          </div>
        )}
      </form>

      {canManage && (
        <form
          action={deleteAction}
          onSubmit={(event) => {
            if (!window.confirm(`دسته «${category.name}» حذف شود؟`)) event.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={category.id} />
          {deleteState.error && (
            <p className="alert alert-error" role="alert">
              {deleteState.error}
            </p>
          )}
          <div className="form-actions" style={{ marginTop: 10 }}>
            <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
              حذف دسته
            </SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}

export function CategoryManager({
  categories,
  canManage,
}: {
  categories: CategorySummary[];
  canManage: boolean;
}) {
  return (
    <div className="stack-lg">
      {categories.map((category) => (
        <CategoryRow
          key={`${category.id}:${category.name}:${category.kind}:${category.description ?? ""}`}
          category={category}
          canManage={canManage}
        />
      ))}

      {categories.length === 0 && (
        <p className="muted">هنوز دسته‌بندی‌ای ساخته نشده است.</p>
      )}

      {canManage && <CategoryCreateForm />}
    </div>
  );
}
