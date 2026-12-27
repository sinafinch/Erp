"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createShiftPatternAction, updateShiftPatternAction, type ActionState } from "../actions";
import { SHIFT_COLORS } from "../validation";

export type ShiftPatternFormInitial = {
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: string;
  color: string;
};

type Props = {
  mode: "create" | "edit";
  shiftId?: string;
  initial: ShiftPatternFormInitial;
};

/** Shift pattern form: name, start/end time (24:00 allowed for night shifts), break and color. */
export function ShiftPatternForm({ mode, shiftId, initial }: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createShiftPatternAction : updateShiftPatternAction,
    {} as ActionState,
  );
  const [color, setColor] = useState(initial.color || "#3b82f6");

  return (
    <form action={formAction} className="form">
      {mode === "edit" && shiftId && <input type="hidden" name="shiftId" value={shiftId} />}
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
      <div className="two-col">
        <label className="field">
          <span>نام الگو</span>
          <input
            className="input"
            name="name"
            defaultValue={initial.name}
            maxLength={60}
            required
            placeholder="مثلاً صبح"
          />
        </label>
        <label className="field">
          <span>ساعت شروع</span>
          <input
            className="input num-input"
            name="startTime"
            dir="ltr"
            defaultValue={initial.startTime}
            maxLength={5}
            required
            placeholder="08:00"
          />
        </label>
        <label className="field">
          <span>ساعت پایان</span>
          <input
            className="input num-input"
            name="endTime"
            dir="ltr"
            defaultValue={initial.endTime}
            maxLength={5}
            required
            placeholder="16:00"
          />
          <span className="muted small">شیفت شب: شروع ۲۴:۰۰ و پایان ۰۸:۰۰ (یا شروع بعد از پایان، مثل ۲۲:۰۰ تا ۰۶:۰۰).</span>
        </label>
        <label className="field">
          <span>استراحت (دقیقه)</span>
          <input
            className="input num-input"
            name="breakMinutes"
            inputMode="numeric"
            dir="ltr"
            defaultValue={initial.breakMinutes || "0"}
          />
        </label>
        <label className="field">
          <span>رنگ نمایش</span>
          <select
            className="input"
            name="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          >
            {SHIFT_COLORS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>پیش‌نمایش</span>
          <span className="badge" style={{ backgroundColor: color, color: "#ffffff" }}>
            {initial.name || "شیفت"}
          </span>
        </div>
      </div>
      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ذخیره…">
          {mode === "create" ? "ثبت الگوی شیفت" : "ذخیره تغییرات"}
        </SubmitButton>
        <Link className="btn btn-secondary" href="/shifts/patterns">
          انصراف
        </Link>
      </div>
    </form>
  );
}
