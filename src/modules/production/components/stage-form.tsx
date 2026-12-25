"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { addStageAction, updateStageAction, type ActionState } from "../actions";

type Option = { id: string; name: string };

type Props = {
  mode: "add" | "edit";
  jobId: string;
  stageId?: string;
  stations: Array<{ id: string; name: string; isActive?: boolean }>;
  users: Option[];
  defaults?: {
    name: string;
    stationId: string;
    assigneeId: string;
    durationMinutes: string;
    plannedStart: string;
    plannedEnd: string;
    note: string;
  };
};

const EMPTY = {
  name: "",
  stationId: "",
  assigneeId: "",
  durationMinutes: "60",
  plannedStart: "",
  plannedEnd: "",
  note: "",
};

/** Add or edit one stage of a job route. Times are Tehran local (datetime-local). */
export function StageForm({ mode, jobId, stageId = "", stations, users, defaults }: Props) {
  const router = useRouter();
  const initial = { ...EMPTY, ...defaults };
  const [state, formAction] = useActionState(
    mode === "add" ? addStageAction : updateStageAction,
    {} as ActionState,
  );

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="form stage-form">
      <input type="hidden" name="jobId" value={jobId} />
      {stageId && <input type="hidden" name="stageId" value={stageId} />}

      <div className="form-row">
        <label className="field">
          <span>نام مرحله</span>
          <input
            className="input"
            type="text"
            name="name"
            required
            maxLength={120}
            defaultValue={initial.name}
            placeholder="مثلاً چاپ، سلفون، برش"
          />
        </label>
        <label className="field">
          <span>ایستگاه</span>
          <select className="input" name="stationId" defaultValue={initial.stationId} required>
            <option value="" disabled>
              انتخاب ایستگاه
            </option>
            {stations.map((station) => (
              <option key={station.id} value={station.id}>
                {station.name}
                {station.isActive === false ? " (غیرفعال)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="form-row">
        <label className="field">
          <span>مسئول مرحله (اختیاری)</span>
          <select className="input" name="assigneeId" defaultValue={initial.assigneeId}>
            <option value="">بدون مسئول</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>مدت تخمینی (دقیقه)</span>
          <input
            className="input"
            type="text"
            inputMode="numeric"
            name="durationMinutes"
            defaultValue={initial.durationMinutes}
            required
          />
        </label>
      </div>

      <div className="form-row">
        <label className="field">
          <span>شروع برنامه‌ریزی‌شده</span>
          <input
            className="input"
            type="datetime-local"
            name="plannedStart"
            defaultValue={initial.plannedStart}
          />
        </label>
        <label className="field">
          <span>پایان برنامه‌ریزی‌شده</span>
          <input
            className="input"
            type="datetime-local"
            name="plannedEnd"
            defaultValue={initial.plannedEnd}
          />
        </label>
      </div>
      <p className="muted small">
        زمان‌ها به وقت تهران است. اگر پایان را خالی بگذارید، از روی مدت تخمینی حساب می‌شود.
      </p>

      <label className="field">
        <span>یادداشت (اختیاری)</span>
        <input className="input" type="text" name="note" maxLength={500} defaultValue={initial.note} />
      </label>

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="alert alert-success" role="status">
          {state.success}
          {mode === "edit" && (
            <>
              {" "}
              <Link className="link" href={`/jobs/${jobId}/production`}>
                بازگشت به مسیر تولید
              </Link>
            </>
          )}
        </p>
      )}
      {state.warning && (
        <p className="alert alert-warning" role="status">
          {state.warning}
        </p>
      )}

      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…">
          {mode === "add" ? "افزودن مرحله" : "ذخیره تغییرات"}
        </SubmitButton>
        {mode === "edit" && (
          <Link className="btn btn-secondary" href={`/jobs/${jobId}/production`}>
            بازگشت
          </Link>
        )}
      </div>
    </form>
  );
}
