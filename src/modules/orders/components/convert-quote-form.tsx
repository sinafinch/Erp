"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toPersianDigits } from "@/lib/format";
import { formatQuantity } from "@/modules/quotes/format";
import { convertQuoteAction, type ActionState } from "../actions";

type UserOption = { id: string; fullName: string };

type ConversionLine = {
  id: string;
  position: number;
  description: string;
  quantity: number;
  specSummary: string;
};

type Props = {
  quoteId: string;
  lines: ConversionLine[];
  users: UserOption[];
  defaultAssigneeId: string;
  today: string;
  defaultDelivery: string;
};

type JobRow = { key: string; assigneeId: string; runSize: string };

function initialRows(lines: ConversionLine[], defaultAssigneeId: string): JobRow[] {
  return lines.map((line) => ({
    key: line.id,
    assigneeId: defaultAssigneeId,
    runSize: Number.isInteger(line.quantity) ? String(line.quantity) : "",
  }));
}

/** Form of «convert quote to order»: delivery date, notes and per-job assignee and run size. */
export function ConvertQuoteForm({
  quoteId,
  lines,
  users,
  defaultAssigneeId,
  today,
  defaultDelivery,
}: Props) {
  const [state, formAction] = useActionState(convertQuoteAction, {} as ActionState);
  const [deliveryDate, setDeliveryDate] = useState(defaultDelivery);
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<JobRow[]>(() => initialRows(lines, defaultAssigneeId));

  const updateRow = (key: string, field: keyof JobRow, value: string) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  };

  const jobsJson = JSON.stringify(
    rows.map(({ key: _key, assigneeId, runSize }) => ({ assigneeId, runSize })),
  );

  return (
    <form action={formAction} className="form stack-lg">
      <input type="hidden" name="quoteId" value={quoteId} />
      <input type="hidden" name="deliveryDate" value={deliveryDate} />
      <input type="hidden" name="notes" value={notes} />
      <input type="hidden" name="jobs" value={jobsJson} />

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات سفارش</h2>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>تاریخ تحویل توافقی</span>
            <input
              className="input"
              type="date"
              dir="ltr"
              required
              min={today}
              value={deliveryDate}
              onChange={(event) => setDeliveryDate(event.target.value)}
            />
          </label>
          <label className="field field-wide">
            <span>توضیحات (اختیاری)</span>
            <textarea
              className="input"
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            کارها
            <span className="badge badge-gray">{toPersianDigits(lines.length)} کار</span>
          </h2>
          <span className="muted small">از سطرهای پیش‌فاکتور ساخته می‌شوند</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>شرح و مشخصات چاپ</th>
                <th>تعداد</th>
                <th>مسئول کار</th>
                <th>تعداد برگ یا تیراژ</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => {
                const row = rows[index];
                return (
                  <tr key={line.id}>
                    <td className="row-num">{toPersianDigits(index + 1)}</td>
                    <td>
                      <span className="line-desc">{line.description}</span>
                      {line.specSummary && <span className="item-sub">{line.specSummary}</span>}
                    </td>
                    <td>{formatQuantity(line.quantity)}</td>
                    <td>
                      <select
                        className="input input-sm"
                        value={row?.assigneeId ?? ""}
                        onChange={(event) => updateRow(line.id, "assigneeId", event.target.value)}
                        aria-label={`مسئول کار ${index + 1}`}
                      >
                        {users.map((user) => (
                          <option key={user.id} value={user.id}>
                            {user.fullName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="input input-sm num-input"
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        placeholder="اختیاری"
                        value={row?.runSize ?? ""}
                        onChange={(event) => updateRow(line.id, "runSize", event.target.value)}
                        aria-label={`تعداد برگ یا تیراژ کار ${index + 1}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          با ثبت، سفارش ساخته می‌شود و وضعیت پیش‌فاکتور «تبدیل‌شده به سفارش» می‌شود. سابقه پیش‌فاکتور
          با نام و تاریخ شما ثبت می‌شود. هر پیش‌فاکتور فقط یک بار قابل تبدیل است.
        </p>
      </section>

      <div className="quick-links">
        <SubmitButton className="btn btn-primary" pendingText="در حال تبدیل…">
          تبدیل به سفارش
        </SubmitButton>
      </div>
    </form>
  );
}
