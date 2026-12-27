"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createLeaveAction, type ActionState } from "../actions";
import type { EmployeeOption } from "../service";
import { LEAVE_TYPES } from "../validation";

type Props = {
  employees: EmployeeOption[];
  today: string;
};

/** Leave request form (pending until a manager approves or rejects it). */
export function LeaveForm({ employees, today }: Props) {
  const [state, formAction] = useActionState(createLeaveAction, {} as ActionState);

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
        <label className="field">
          <span>کارمند</span>
          <select className="input" name="employeeId" required defaultValue="">
            <option value="">انتخاب کنید…</option>
            {employees
              .filter((employee) => employee.isActive)
              .map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.fullName} ({employee.code})
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span>نوع مرخصی</span>
          <select className="input" name="type" defaultValue="entitlement">
            {LEAVE_TYPES.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>از تاریخ</span>
          <input className="input" type="date" name="fromDate" dir="ltr" defaultValue={today} required />
        </label>
        <label className="field">
          <span>تا تاریخ</span>
          <input className="input" type="date" name="toDate" dir="ltr" defaultValue={today} required />
        </label>
        <label className="field field-wide">
          <span>توضیح (اختیاری)</span>
          <input className="input" name="reason" maxLength={300} placeholder="مثلاً سفر خانوادگی" />
        </label>
      </div>
      <p className="muted small">
        روزهای مرخصی تأییدشده در نمای حضور با رنگ «مرخصی» می‌آیند و در محاسبه تأخیر و اضافه‌کاری حساب
        نمی‌شوند.
      </p>
      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          ثبت درخواست مرخصی
        </SubmitButton>
      </div>
    </form>
  );
}
