"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  commitPricesImportAction,
  previewPricesImportAction,
  type ActionState,
} from "../actions";

type ListOption = { id: string; name: string };

/** Two-step price list CSV import: choose a list, preview the file, then save the valid rows. */
export function PricesImportForm({ priceLists }: { priceLists: ListOption[] }) {
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [readError, setReadError] = useState("");
  const [listId, setListId] = useState(priceLists[0]?.id ?? "");
  const [previewState, previewAction] = useActionState(previewPricesImportAction, {} as ActionState);
  const [commitState, commitAction] = useActionState(commitPricesImportAction, {} as ActionState);
  const preview = previewState.pricePreview;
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

  if (priceLists.length === 0) {
    return (
      <p className="muted">
        هنوز لیست قیمت غیر از لیست اصلی نساخته‌اید. اول در «لیست‌های قیمت» یک لیست مثل «قیمت عمده» بسازید.
      </p>
    );
  }

  return (
    <div className="stack">
      <form action={previewAction} className="form">
        <input type="hidden" name="csvText" value={csvText} />
        <div className="form-row">
          <label className="field">
            <span>لیست قیمت</span>
            <select
              className="input"
              name="priceListId"
              value={listId}
              onChange={(event) => setListId(event.target.value)}
            >
              {priceLists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>فایل CSV قیمت‌ها</span>
            <input className="input" type="file" accept=".csv,text/csv" onChange={onFile} />
            <span className="muted small">
              {fileName
                ? `فایل انتخاب‌شده: ${fileName}`
                : "ستون‌های لازم: کد و «قیمت این لیست» (یا «قیمت»)."}
            </span>
          </label>
        </div>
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
            <span className="badge badge-gray">لیست: {preview.listName}</span>
            <span className="badge badge-green">{preview.validCount} سطر معتبر</span>
            <span className="badge badge-red">{preview.errorCount} خطا</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>سطر</th>
                  <th>کد کالا</th>
                  <th>نام کالا</th>
                  <th>قیمت</th>
                  <th>نتیجه</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.line} className={row.action === "error" ? "overdue-row" : undefined}>
                    <td>{row.line}</td>
                    <td className="code-cell">{row.code || "—"}</td>
                    <td>{row.name || "—"}</td>
                    <td className="price-num">{row.price || "—"}</td>
                    <td>
                      {row.action === "error" ? (
                        <span className="badge badge-red">خطا</span>
                      ) : (
                        <span className="badge badge-green">قیمت ثبت می‌شود</span>
                      )}
                      {row.messages.length > 0 && (
                        <span className="item-sub">{row.messages.join(" ")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.validCount > 0 ? (
            <form action={commitAction} className="form">
              <input type="hidden" name="csvText" value={csvText} />
              <input type="hidden" name="priceListId" value={listId} />
              <SubmitButton pendingText="در حال ذخیره…">
                ثبت قیمت {preview.validCount} سطر معتبر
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
