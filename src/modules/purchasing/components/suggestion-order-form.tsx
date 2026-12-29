"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createSuggestedPurchaseAction, type ActionState } from "../actions";

type SupplierOption = { id: string; name: string };

type Props = {
  itemId: string;
  suppliers: SupplierOption[];
  defaultSupplierId: string;
  defaultQuantity: number;
  defaultUnitPrice: number;
};

/** One-click draft purchase invoice form for a suggested item. */
export function SuggestionOrderForm({
  itemId,
  suppliers,
  defaultSupplierId,
  defaultQuantity,
  defaultUnitPrice,
}: Props) {
  const [state, formAction] = useActionState(createSuggestedPurchaseAction, {} as ActionState);

  return (
    <form action={formAction} className="form suggestion-form">
      <input type="hidden" name="itemId" value={itemId} />
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <div className="form-row">
        <label className="field">
          <span>تأمین‌کننده</span>
          <select className="input" name="supplierId" required defaultValue={defaultSupplierId}>
            <option value="" disabled>
              انتخاب تأمین‌کننده
            </option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>تعداد</span>
          <input
            className="input"
            name="quantity"
            dir="ltr"
            inputMode="decimal"
            required
            defaultValue={defaultQuantity}
          />
        </label>
        <label className="field">
          <span>قیمت واحد</span>
          <input
            className="input"
            name="unitPrice"
            dir="ltr"
            inputMode="numeric"
            required
            defaultValue={defaultUnitPrice}
          />
        </label>
        <div className="field">
          <span>&nbsp;</span>
          <SubmitButton className="btn btn-primary btn-small" pendingText="در حال ساختن…">
            ساختن پیش‌نویس فاکتور خرید
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
