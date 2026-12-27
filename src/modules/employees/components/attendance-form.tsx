"use client";

import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { saveAttendanceAction, type ActionState } from "../actions";
import type { EmployeeOption } from "../service";
import { ATTENDANCE_STATUSES } from "../validation";

type Props = {
  employees: EmployeeOption[];
  /** When both are set, the form corrects that employee and day and hides the selects. */
  locked?: { employeeId: string; fullName: string; workDate: string };
  initial: {
    employeeId: string;
    workDate: string;
    status: string;
    checkIn: string;
    checkOut: string;
    note: string;
  };
};

/** Manual attendance form (past days and corrections). Late and overtime are computed on the server. */
export function AttendanceForm({ employees, locked, initial }: Props) {
  const [state, formAction] = useActionState(saveAttendanceAction, {} as ActionState);

  return (
    <form action={formAction} className="form">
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

      <div className="two-col">
        {locked ? (
          <>
            <input type="hidden" name="employeeId" value={locked.employeeId} />
            <input type="hidden" name="workDate" value={locked.workDate} />
            <label className="field">
              <span>کارمند</span>
              <input className="input" value={locked.fullName} readOnly />
            </label>
            <label className="field">
              <span>تاریخ</span>
              <input className="input" value={locked.workDate} readOnly dir="ltr" />
            </label>
          </>
        ) : (
          <>
            <label className="field">
              <span>کارمند</span>
              <select
                className="input"
                name="employeeId"
                defaultValue={initial.employeeId}
                key={`emp-${initial.employeeId}`}
                required
              >
                <option value="">انتخاب کنید…</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.fullName} ({employee.code}){employee.isActive ? "" : " — غیرفعال"}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>تاریخ</span>
              <input
                className="input"
                type="date"
                name="workDate"
                dir="ltr"
                defaultValue={initial.workDate}
                key={`date-${initial.workDate}`}
                required
              />
            </label>
          </>
        )}

        <label className="field">
          <span>وضعیت</span>
          <select className="input" name="status" defaultValue={initial.status} key={`status-${initial.status}`}>
            {ATTENDANCE_STATUSES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="field" />

        <label className="field">
          <span>ساعت ورود (فقط برای وضعیت «حاضر»)</span>
          <input
            className="input num-input"
            name="checkIn"
            dir="ltr"
            maxLength={5}
            placeholder="08:05"
            defaultValue={initial.checkIn}
            key={`in-${initial.checkIn}`}
          />
        </label>
        <label className="field">
          <span>ساعت خروج (فقط برای وضعیت «حاضر»)</span>
          <input
            className="input num-input"
            name="checkOut"
            dir="ltr"
            maxLength={5}
            placeholder="16:10"
            defaultValue={initial.checkOut}
            key={`out-${initial.checkOut}`}
          />
        </label>
        <label className="field field-wide">
          <span>یادداشت (اختیاری)</span>
          <input
            className="input"
            name="note"
            maxLength={300}
            defaultValue={initial.note}
            key={`note-${initial.note}`}
          />
        </label>
      </div>

      <p className="muted small">
        دقیقه تأخیر و اضافه‌کاری در سرور از شیفت همان روز حساب می‌شود (برای شیفت شب، خروج بعد از نیمه‌شب
        حساب می‌شود). اگر شیفتی برای آن روز نباشد، هر دو صفر می‌شوند.
      </p>

      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          ثبت / اصلاح حضور
        </SubmitButton>
        <Link className="btn btn-secondary" href="/attendance">
          بازگشت به حضور امروز
        </Link>
      </div>
    </form>
  );
}
