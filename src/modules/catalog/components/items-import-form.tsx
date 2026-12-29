"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  commitItemsImportAction,
  previewItemsImportAction,
  type ActionState,
} from "../actions";

const ACTION_LABEL: Record<string, string> = {
  create: "کالای جدید",
  update: "به‌روزرسانی",
  error: "خطا",
};
const ACTION_CLASS: Record<string, string> = {
  create: "badge badge-green",
  update: "badge badge-blue",
  error: "badge badge-red",
};

/** Two-step items CSV import: read the file, show a preview, then save the valid rows. */
export function ItemsImportForm() {
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [readError, setReadError] = useState("");
  const [previewState, previewAction] = useActionState(previewItemsImportAction, {} as ActionState);
  const [commitState, commitAction] = useActionState(commitItemsImportAction, {} as ActionState);
  const preview = previewState.itemPreview;
  const summary = commitState.summary;

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setReadError("");
    if (file.size > 2 * 1024 * 1024) {
      setReadError("حجم فایل حداکثر ۲ مگابایت است.");
      return;
    }
    setFileName(file.name);
    setCsvText(await file.text());
  };

  return (
    <div className="stack">
      <form action={previewAction} className="form">
        <input type="hidden" name="csvText" value={csvText} />
        <label className="field">
          <span>فایل CSV کالاها</span>
          <input className="input" type="file" accept=".csv,text/csv" onChange={onFile} />
          <span className="muted small">
            {fileName ? `فایل انتخاب‌شده: ${fileName}` : "فایل را با همان قالب خروجی CSV کالاها بسازید."}
          </span>
        </label>
        {readError && (
          <p className="alert alert-error" role="alert">
            {readError}
          </p>
        )}
        {previewState.error && (
          <p className="alert alert-error" role="alert">
            {previewState.error}
          </p>
        )}
        <SubmitButton className="btn btn-secondary" disabled={!csvText} pendingText="در حال بررسی…">
          بررسی فایل
        </SubmitButton>
      </form>

      {commitState.error && (
        <p className="alert alert-error" role="alert">
          {commitState.error}
        </p>
      )}

      {commitState.success && summary && (
        <div className="stack">
          <p className="alert alert-success" role="status">
            {commitState.success}
          </p>
          {summary.errors.length > 0 && (
            <div className="alert alert-warning" role="status">
              <strong>سطرهای ثبت‌نشده:</strong>
              <ul className="alert-list">
                {summary.errors.map((item) => (
                  <li key={`${item.line}-${item.message}`}>
                    سطر {item.line}: {item.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {preview && !commitState.success && (
        <div className="stack">
          <div className="quick-links">
            <span className="badge badge-gray">{preview.totalRows} سطر</span>
            <span className="badge badge-green">{preview.createCount} کالای جدید</span>
            <span className="badge badge-blue">{preview.updateCount} به‌روزرسانی</span>
            <span className="badge badge-red">{preview.errorCount} خطا</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>سطر</th>
                  <th>کد</th>
                  <th>نام</th>
                  <th>دسته‌بندی</th>
                  <th>واحد</th>
                  <th>قیمت پایه</th>
                  <th>نتیجه</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.line} className={row.action === "error" ? "overdue-row" : undefined}>
                    <td>{row.line}</td>
                    <td className="code-cell">{row.code || "—"}</td>
                    <td>{row.name || "—"}</td>
                    <td>{row.category || "—"}</td>
                    <td>{row.unit || "—"}</td>
                    <td className="price-num">{row.basePrice || "—"}</td>
                    <td>
                      <span className={ACTION_CLASS[row.action]}>{ACTION_LABEL[row.action]}</span>
                      {row.messages.length > 0 && (
                        <span className="item-sub">{row.messages.join(" ")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.createCount + preview.updateCount > 0 ? (
            <form action={commitAction} className="form">
              <input type="hidden" name="csvText" value={csvText} />
              <SubmitButton pendingText="در حال ذخیره…">
                ثبت {preview.createCount + preview.updateCount} سطر معتبر
              </SubmitButton>
              <p className="muted small">سطرهای دارای خطا ثبت نمی‌شوند.</p>
            </form>
          ) : (
            <p className="alert alert-warning" role="status">
              هیچ سطر معتبری در فایل نیست؛ چیزی ثبت نمی‌شود.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
