"use client";

import { useActionState, useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createTemplateAction, updateTemplateAction, type ActionState } from "../actions";

type StationOption = { id: string; name: string; isActive: boolean };

type Row = { key: number; name: string; stationId: string; durationMinutes: string };

type Props = {
  mode: "create" | "edit";
  templateId?: string;
  defaultName?: string;
  defaultDescription?: string;
  defaultStages?: Array<{ name: string; stationId: string; durationMinutes: number }>;
  stations: StationOption[];
};

/** Route template form: name, description and ordered stage rows (add, remove, move). */
export function TemplateForm({
  mode,
  templateId = "",
  defaultName = "",
  defaultDescription = "",
  defaultStages = [],
  stations,
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createTemplateAction : updateTemplateAction,
    {} as ActionState,
  );
  const firstStation = stations.find((station) => station.isActive)?.id ?? stations[0]?.id ?? "";
  const [rows, setRows] = useState<Row[]>(() =>
    defaultStages.length > 0
      ? defaultStages.map((stage, index) => ({
          key: index + 1,
          name: stage.name,
          stationId: stage.stationId,
          durationMinutes: String(stage.durationMinutes),
        }))
      : [{ key: 0, name: "", stationId: firstStation, durationMinutes: "60" }],
  );
  const nextKey = useRef(rows.length + 1);

  const update = (key: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };
  const addRow = () => {
    const key = nextKey.current;
    nextKey.current += 1;
    setRows((current) => [...current, { key, name: "", stationId: firstStation, durationMinutes: "60" }]);
  };
  const removeRow = (key: number) => {
    setRows((current) => current.filter((row) => row.key !== key));
  };
  const moveRow = (index: number, direction: -1 | 1) => {
    setRows((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const copy = [...current];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  };

  const stagesJson = JSON.stringify(
    rows.map((row) => ({
      name: row.name,
      stationId: row.stationId,
      durationMinutes: row.durationMinutes,
    })),
  );

  return (
    <form action={formAction} className="form template-form">
      {templateId && <input type="hidden" name="templateId" value={templateId} />}
      <input type="hidden" name="stages" value={stagesJson} />

      <label className="field">
        <span>نام الگو</span>
        <input
          className="input"
          type="text"
          name="name"
          required
          maxLength={120}
          defaultValue={defaultName}
          placeholder="مثلاً چاپ دیجیتال + سلفون + برش"
        />
      </label>
      <label className="field">
        <span>توضیح کوتاه (اختیاری)</span>
        <input
          className="input"
          type="text"
          name="description"
          maxLength={300}
          defaultValue={defaultDescription}
        />
      </label>

      <div className="template-stages-head">
        <h3 className="card-title">مراحل به ترتیب اجرا</h3>
        <button type="button" className="btn btn-secondary btn-small" onClick={addRow}>
          افزودن مرحله
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="muted">هنوز مرحله‌ای ندارد. «افزودن مرحله» را بزنید.</p>
      ) : (
        <div className="table-wrap">
          <table className="table template-stages-table">
            <thead>
              <tr>
                <th>#</th>
                <th>نام مرحله</th>
                <th>ایستگاه</th>
                <th>مدت تخمینی (دقیقه)</th>
                <th>جابه‌جایی</th>
                <th>حذف</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.key}>
                  <td className="row-num">{index + 1}</td>
                  <td>
                    <input
                      className="input input-small"
                      type="text"
                      aria-label={`نام مرحله ${index + 1}`}
                      value={row.name}
                      maxLength={120}
                      onChange={(event) => update(row.key, { name: event.target.value })}
                      placeholder="مثلاً چاپ"
                    />
                  </td>
                  <td>
                    <select
                      className="input input-small"
                      aria-label={`ایستگاه مرحله ${index + 1}`}
                      value={row.stationId}
                      onChange={(event) => update(row.key, { stationId: event.target.value })}
                    >
                      {stations.map((station) => (
                        <option key={station.id} value={station.id}>
                          {station.name}
                          {station.isActive ? "" : " (غیرفعال)"}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="input input-small"
                      type="text"
                      inputMode="numeric"
                      aria-label={`مدت مرحله ${index + 1}`}
                      value={row.durationMinutes}
                      onChange={(event) => update(row.key, { durationMinutes: event.target.value })}
                    />
                  </td>
                  <td>
                    <div className="row-buttons">
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => moveRow(index, -1)}
                        disabled={index === 0}
                      >
                        بالا
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        onClick={() => moveRow(index, 1)}
                        disabled={index === rows.length - 1}
                      >
                        پایین
                      </button>
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => removeRow(row.key)}
                    >
                      حذف
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <div className="form-actions">
        <SubmitButton>{mode === "create" ? "ساختن الگو" : "ذخیره تغییرات"}</SubmitButton>
      </div>
    </form>
  );
}
