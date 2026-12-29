"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { todayIsoDate } from "@/lib/format";
import { createStockCountAction, type ActionState } from "../actions";

type Props = {
  warehouses: Array<{ id: string; name: string; isActive: boolean }>;
};

/** Starts a new stock count (انبارگردانی) for one active warehouse. */
export function StockCountForm({ warehouses }: Props) {
  const [state, formAction] = useActionState(createStockCountAction, {} as ActionState);
  return (
    <form action={formAction} className="form">
      <label className="field">
        <span>انبار</span>
        <select className="input" name="warehouseId" required defaultValue={warehouses[0]?.id ?? ""}>
          {warehouses.map((warehouse) => (
            <option key={warehouse.id} value={warehouse.id}>
              {warehouse.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>تاریخ شمارش</span>
        <input className="input" type="date" name="countedOn" defaultValue={todayIsoDate()} />
      </label>
      <label className="field">
        <span>یادداشت (اختیاری)</span>
        <input className="input" type="text" name="note" maxLength={300} />
      </label>
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <SubmitButton>شروع انبارگردانی</SubmitButton>
    </form>
  );
}
