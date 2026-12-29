"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createStationAction, updateStationAction, type ActionState } from "../actions";
import { STATION_KINDS } from "../status";

type Props = {
  mode: "create" | "edit";
  stationId?: string;
  defaultName?: string;
  defaultKind?: string;
  defaultHourlyRate?: number | string;
  defaultServiceIntervalDays?: number | string | null;
  defaultLastServiceOn?: string | null;
};

/** One-screen form for a workstation (name, kind, hourly rate and service interval). */
export function StationForm({
  mode,
  stationId = "",
  defaultName = "",
  defaultKind = "digital",
  defaultHourlyRate = "",
  defaultServiceIntervalDays = "",
  defaultLastServiceOn = "",
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createStationAction : updateStationAction,
    {} as ActionState,
  );

  return (
    <form action={formAction} className="form station-form">
      {stationId && <input type="hidden" name="stationId" value={stationId} />}
      <label className="field">
        <span>نام ایستگاه</span>
        <input
          className="input"
          type="text"
          name="name"
          required
          maxLength={80}
          defaultValue={defaultName}
          placeholder="مثلاً چاپ دیجیتال سالن ۲"
        />
      </label>
      <label className="field">
        <span>نوع ایستگاه</span>
        <select className="input" name="kind" defaultValue={defaultKind}>
          {STATION_KINDS.map((kind) => (
            <option key={kind.key} value={kind.key}>
              {kind.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>هزینه ساعتی دستگاه (تومان، با اپراتور)</span>
        <input
          className="input"
          type="text"
          name="hourlyRate"
          inputMode="numeric"
          defaultValue={defaultHourlyRate === 0 ? "" : String(defaultHourlyRate)}
          placeholder="مثلاً ۵۰۰۰۰۰؛ خالی یعنی ثبت نشده"
        />
      </label>
      <label className="field">
        <span>بازه سرویس (روز)</span>
        <input
          className="input"
          type="text"
          name="serviceIntervalDays"
          inputMode="numeric"
          defaultValue={defaultServiceIntervalDays === null ? "" : String(defaultServiceIntervalDays)}
          placeholder="مثلاً ۹۰؛ خالی یعنی سرویس دورهای ندارد"
        />
      </label>
      <label className="field">
        <span>تاریخ آخرین سرویس</span>
        <input
          className="input"
          type="date"
          name="lastServiceOn"
          defaultValue={defaultLastServiceOn ?? ""}
        />
      </label>
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <SubmitButton>{mode === "create" ? "افزودن ایستگاه" : "ذخیره تغییرات"}</SubmitButton>
    </form>
  );
}
