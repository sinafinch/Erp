"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createWarehouseAction, updateWarehouseAction, type ActionState } from "../actions";

type Props = {
  mode: "create" | "edit";
  warehouseId?: string;
  defaultName?: string;
  defaultDescription?: string;
};

/** One-screen form for a warehouse (name and description). */
export function WarehouseForm({
  mode,
  warehouseId = "",
  defaultName = "",
  defaultDescription = "",
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createWarehouseAction : updateWarehouseAction,
    {} as ActionState,
  );

  return (
    <form action={formAction} className="form warehouse-form">
      {warehouseId && <input type="hidden" name="warehouseId" value={warehouseId} />}
      <div className="form-row">
        <label className="field">
          <span>نام انبار</span>
          <input
            className="input"
            type="text"
            name="name"
            required
            maxLength={100}
            defaultValue={defaultName}
            placeholder="مثلاً انبار سالن چاپ"
          />
        </label>
        <label className="field">
          <span>توضیحات (اختیاری)</span>
          <input
            className="input"
            type="text"
            name="description"
            maxLength={300}
            defaultValue={defaultDescription}
            placeholder="مثلاً کاغذ و مقواهای سالن چاپ"
          />
        </label>
      </div>
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <SubmitButton>{mode === "create" ? "افزودن انبار" : "ذخیره تغییرات"}</SubmitButton>
    </form>
  );
}
