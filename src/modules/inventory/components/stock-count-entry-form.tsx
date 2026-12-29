"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { saveStockCountAction, type ActionState } from "../actions";

type Line = {
  itemId: string;
  code: string;
  name: string;
  unit: string;
  systemQuantity: number;
  countedQuantity: number | null;
};

type Props = {
  countId: string;
  lines: Line[];
};

const numberFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });

/** Draft count sheet: one counted amount per item, saved together. */
export function StockCountEntryForm({ countId, lines }: Props) {
  const [state, formAction] = useActionState(saveStockCountAction, {} as ActionState);

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="countId" value={countId} />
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
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>کد</th>
              <th>کالا</th>
              <th>واحد</th>
              <th>موجودی سیستم هنگام شروع</th>
              <th>مقدار شمارش‌شده</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.itemId}>
                <td className="code-cell">{line.code}</td>
                <td>
                  <span className="line-desc">{line.name}</span>
                </td>
                <td>{line.unit}</td>
                <td>{numberFormatter.format(line.systemQuantity)}</td>
                <td>
                  <input
                    className="input"
                    type="text"
                    name={`item_${line.itemId}`}
                    inputMode="decimal"
                    defaultValue={line.countedQuantity === null ? "" : String(line.countedQuantity)}
                    placeholder="خالی = شمارش نشده"
                    aria-label={`مقدار شمارش‌شده ${line.name}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="quick-links">
        <SubmitButton>ذخیره شمارش</SubmitButton>
      </div>
      <p className="muted small">
        مقدار خالی یعنی این کالا هنوز شمارش نشده و هنگام اعمال نادیده گرفته می‌شود. اعمال انبارگردانی
        فقط کالاهایی را اصلاح می‌کند که مقدار شمارش‌شده‌شان با موجودی آن لحظه فرق دارد.
      </p>
    </form>
  );
}
