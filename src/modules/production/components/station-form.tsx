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
};

/** One-screen form for a workstation (name and kind). */
export function StationForm({ mode, stationId = "", defaultName = "", defaultKind = "digital" }: Props) {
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
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <SubmitButton>{mode === "create" ? "افزودن ایستگاه" : "ذخیره تغییرات"}</SubmitButton>
    </form>
  );
}
