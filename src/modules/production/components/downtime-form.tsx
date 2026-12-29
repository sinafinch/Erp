"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { todayIsoDate } from "@/lib/format";
import { createDowntimeAction, type ActionState } from "../actions";
import { DOWNTIME_REASONS } from "../status";

type Props = {
  stations: Array<{ id: string; name: string; isActive: boolean }>;
};

/** Small form to record why and for how long a machine stopped. */
export function DowntimeForm({ stations }: Props) {
  const [state, formAction] = useActionState(createDowntimeAction, {} as ActionState);
  const today = todayIsoDate();

  return (
    <form action={formAction} className="form">
      <label className="field">
        <span>ایستگاه</span>
        <select className="input" name="stationId" required defaultValue="">
          <option value="" disabled>
            انتخاب ایستگاه
          </option>
          {stations.map((station) => (
            <option key={station.id} value={station.id}>
              {station.name}
              {station.isActive ? "" : " (غیرفعال)"}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>دلیل توقف</span>
        <select className="input" name="reason" required defaultValue="breakdown">
          {DOWNTIME_REASONS.map((reason) => (
            <option key={reason.key} value={reason.key}>
              {reason.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>مدت توقف (دقیقه)</span>
        <input
          className="input"
          type="text"
          name="minutes"
          inputMode="numeric"
          required
          placeholder="مثلاً ۳۰"
        />
      </label>
      <label className="field">
        <span>تاریخ</span>
        <input className="input" type="date" name="occurredOn" defaultValue={today} />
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
      {state.success && (
        <p className="alert alert-success" role="status">
          {state.success}
        </p>
      )}
      <SubmitButton>ثبت توقف</SubmitButton>
    </form>
  );
}
