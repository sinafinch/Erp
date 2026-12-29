"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createTransactionsBatchAction, type ActionState } from "../actions";
import { transactionTypeLabel } from "../status";

type ItemOption = { id: string; code: string; name: string; unit: string };
type WarehouseOption = { id: string; name: string; isActive: boolean };

type Props = {
  allowedTypes: string[];
  items: ItemOption[];
  warehouses: WarehouseOption[];
  today: string;
};

type Row = { key: number; type: string };

/** Several inventory rows on one page; all rows are saved together or none. */
export function BatchTransactionForm({ allowedTypes, items, warehouses, today }: Props) {
  const [state, formAction] = useActionState(createTransactionsBatchAction, {} as ActionState);
  const [rows, setRows] = useState<Row[]>([{ key: 1, type: allowedTypes[0] ?? "out" }]);
  const [nextKey, setNextKey] = useState(2);
  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const defaultWarehouseId = activeWarehouses[0]?.id ?? "";

  const addRow = () => {
    setRows((current) => [...current, { key: nextKey, type: allowedTypes[0] ?? "out" }]);
    setNextKey((value) => value + 1);
  };
  const removeRow = (key: number) => {
    setRows((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : current));
  };
  const setType = (key: number, type: string) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, type } : row)));
  };

  return (
    <form action={formAction} className="form">
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <div className="form-row">
        <label className="field">
          <span>تاریخ گردش (برای همه سطرها)</span>
          <input className="input" type="date" name="occurredOn" defaultValue={today} dir="ltr" />
        </label>
      </div>

      <div className="stack">
        {rows.map((row, index) => (
          <div className="card" key={row.key}>
            <div className="card-head">
              <h3 className="card-title">سطر {index + 1}</h3>
              {rows.length > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  onClick={() => removeRow(row.key)}
                >
                  حذف سطر
                </button>
              )}
            </div>
            <div className="form-row">
              <label className="field">
                <span>کالا</span>
                <select className="input" name="itemId" required defaultValue="">
                  <option value="" disabled>
                    انتخاب کالا
                  </option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>انبار</span>
                <select className="input" name="warehouseId" required defaultValue={defaultWarehouseId}>
                  {activeWarehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>نوع گردش</span>
                <select
                  className="input"
                  name="type"
                  value={row.type}
                  onChange={(event) => setType(row.key, event.target.value)}
                >
                  {allowedTypes.map((key) => (
                    <option key={key} value={key}>
                      {transactionTypeLabel(key)}
                    </option>
                  ))}
                </select>
              </label>
              {row.type === "adjust" ? (
                <label className="field">
                  <span>موجودی شمارش‌شده</span>
                  <input
                    className="input"
                    name="countedQuantity"
                    dir="ltr"
                    inputMode="decimal"
                    required
                    maxLength={20}
                    placeholder="مثلاً 480"
                  />
                </label>
              ) : (
                <label className="field">
                  <span>تعداد</span>
                  <input
                    className="input"
                    name="quantity"
                    dir="ltr"
                    inputMode="decimal"
                    required
                    maxLength={20}
                    placeholder="مثلاً 100"
                  />
                </label>
              )}
              <label className="field">
                <span>توضیح (اختیاری)</span>
                <input className="input" type="text" name="note" maxLength={500} />
              </label>
            </div>
          </div>
        ))}
      </div>

      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={addRow}>
          افزودن سطر
        </button>
        <SubmitButton pendingText="در حال ثبت…">ثبت همه گردش‌ها</SubmitButton>
      </div>
    </form>
  );
}
