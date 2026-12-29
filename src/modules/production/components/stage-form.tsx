"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toPersianDigits } from "@/lib/format";
import { addStageAction, updateStageAction, type ActionState } from "../actions";
import { estimateStageDuration } from "../status";

type Option = { id: string; name: string };

type Props = {
  mode: "add" | "edit";
  jobId: string;
  stageId?: string;
  /** Quantity (تیراژ) of the job; the suggested duration is calculated from it. */
  jobQuantity: number;
  stations: Array<{ id: string; name: string; isActive?: boolean }>;
  users: Option[];
  /** Tracked catalog items that can be issued as the paper of the stage. */
  paperItems: Array<{ id: string; name: string; code?: string }>;
  defaults?: {
    name: string;
    stationId: string;
    assigneeId: string;
    setupMinutes: string;
    minutesPer1000: string;
    durationMinutes: string;
    plannedStart: string;
    plannedEnd: string;
    paper: string;
    paperItemId?: string;
    inkCode: string;
    actualStart: string;
    actualEnd: string;
    printedQuantity: string;
    wasteQuantity: string;
    note: string;
  };
};

const DEFAULT_SETUP = "20";
const DEFAULT_PER_1000 = "20";

function digitsToNumber(text: string): number {
  const latin = text
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .trim();
  const value = Number(latin);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Add or edit one stage of a job route. Times are Tehran local (datetime-local).
 * The duration is suggested from the job quantity, the setup time and the
 * minutes per 1000 units; the manager can overwrite it by hand.
 */
export function StageForm({
  mode,
  jobId,
  stageId = "",
  jobQuantity,
  stations,
  users,
  paperItems,
  defaults,
}: Props) {
  const router = useRouter();
  const [setupMinutes, setSetupMinutes] = useState(defaults?.setupMinutes ?? DEFAULT_SETUP);
  const [minutesPer1000, setMinutesPer1000] = useState(defaults?.minutesPer1000 ?? DEFAULT_PER_1000);
  const [durationMinutes, setDurationMinutes] = useState(
    defaults?.durationMinutes ??
      String(estimateStageDuration(Number(DEFAULT_SETUP), Number(DEFAULT_PER_1000), jobQuantity)),
  );
  const [state, formAction] = useActionState(
    mode === "add" ? addStageAction : updateStageAction,
    {} as ActionState,
  );

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  const recalcDuration = (nextSetup: string, nextPer1000: string) => {
    setDurationMinutes(
      String(
        estimateStageDuration(digitsToNumber(nextSetup), digitsToNumber(nextPer1000), jobQuantity),
      ),
    );
  };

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
            defaultValue={defaults?.name ?? ""}
            placeholder="مثلاً چاپ، سلفون، برش"
          />
        </label>
        <label className="field">
          <span>ایستگاه</span>
          <select className="input" name="stationId" defaultValue={defaults?.stationId ?? ""} required>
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
          <select className="input" name="assigneeId" defaultValue={defaults?.assigneeId ?? ""}>
            <option value="">بدون مسئول</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="form-row">
        <label className="field">
          <span>زمان آماده‌سازی (دقیقه)</span>
          <input
            className="input"
            type="text"
            inputMode="numeric"
            name="setupMinutes"
            value={setupMinutes}
            onChange={(event) => {
              setSetupMinutes(event.target.value);
              recalcDuration(event.target.value, minutesPer1000);
            }}
          />
        </label>
        <label className="field">
          <span>مدت هر ۱۰۰۰ واحد (دقیقه)</span>
          <input
            className="input"
            type="text"
            inputMode="numeric"
            name="minutesPer1000"
            value={minutesPer1000}
            onChange={(event) => {
              setMinutesPer1000(event.target.value);
              recalcDuration(setupMinutes, event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>مدت تخمینی (دقیقه)</span>
          <input
            className="input"
            type="text"
            inputMode="numeric"
            name="durationMinutes"
            value={durationMinutes}
            required
            onChange={(event) => setDurationMinutes(event.target.value)}
          />
        </label>
      </div>
      <p className="muted small">
        تعداد کار: {toPersianDigits(jobQuantity)}. مدت پیشنهادی از روی زمان آماده‌سازی و مدت هر ۱۰۰۰
        واحد حساب می‌شود؛ می‌توانید آن را دستی عوض کنید.
      </p>

      <div className="form-row">
        <label className="field">
          <span>شروع برنامه‌ریزی‌شده</span>
          <input
            className="input"
            type="datetime-local"
            name="plannedStart"
            defaultValue={defaults?.plannedStart ?? ""}
          />
        </label>
        <label className="field">
          <span>پایان برنامه‌ریزی‌شده</span>
          <input
            className="input"
            type="datetime-local"
            name="plannedEnd"
            defaultValue={defaults?.plannedEnd ?? ""}
          />
        </label>
      </div>
      <p className="muted small">
        زمان‌ها به وقت تهران است. اگر پایان را خالی بگذارید، از روی مدت تخمینی حساب می‌شود.
      </p>

      <div className="form-row">
        <label className="field">
          <span>کاغذ (اختیاری)</span>
          <input
            className="input"
            type="text"
            name="paper"
            maxLength={200}
            defaultValue={defaults?.paper ?? ""}
            placeholder="مثلاً گلاسه ۳۰۰ گرم"
          />
        </label>
        <label className="field">
          <span>کاغذ از انبار (اختیاری)</span>
          <select className="input" name="paperItemId" defaultValue={defaults?.paperItemId ?? ""}>
            <option value="">بدون برداشت خودکار</option>
            {paperItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.code ? ` (${item.code})` : ""}
              </option>
            ))}
          </select>
          <span className="muted small">
            وقتی این مرحله شروع شود، کاغذ به اندازه‌ی تیراژ، ابعاد و ۵٪ ضایعات از انبار خارج می‌شود.
          </span>
        </label>
        <label className="field">
          <span>کد مرکب (اختیاری)</span>
          <input
            className="input"
            type="text"
            name="inkCode"
            maxLength={100}
            defaultValue={defaults?.inkCode ?? ""}
            placeholder="مثلاً CMYK"
          />
        </label>
      </div>

      {mode === "edit" && (
        <>
          <div className="form-row">
            <label className="field">
              <span>شروع واقعی (اختیاری)</span>
              <input
                className="input"
                type="datetime-local"
                name="actualStart"
                defaultValue={defaults?.actualStart ?? ""}
              />
            </label>
            <label className="field">
              <span>پایان واقعی (اختیاری)</span>
              <input
                className="input"
                type="datetime-local"
                name="actualEnd"
                defaultValue={defaults?.actualEnd ?? ""}
              />
            </label>
          </div>
          <div className="form-row">
            <label className="field">
              <span>تعداد تولید (اختیاری)</span>
              <input
                className="input"
                type="text"
                inputMode="decimal"
                name="printedQuantity"
                defaultValue={defaults?.printedQuantity ?? ""}
              />
            </label>
            <label className="field">
              <span>تعداد ضایعات (اختیاری)</span>
              <input
                className="input"
                type="text"
                inputMode="decimal"
                name="wasteQuantity"
                defaultValue={defaults?.wasteQuantity ?? ""}
              />
            </label>
          </div>
        </>
      )}

      <label className="field">
        <span>یادداشت (اختیاری)</span>
        <input
          className="input"
          type="text"
          name="note"
          maxLength={500}
          defaultValue={defaults?.note ?? ""}
        />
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
