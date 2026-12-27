"use client";

import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createEmployeeAction, updateEmployeeAction, type ActionState } from "../actions";
import { EMPLOYMENT_TYPES } from "../validation";
import type { StationOption, UserOption } from "../service";

export type EmployeeFormInitial = {
  firstName: string;
  lastName: string;
  nationalId: string;
  birthDate: string;
  phone: string;
  mobile: string;
  email: string;
  address: string;
  position: string;
  department: string;
  stationId: string;
  hireDate: string;
  employmentType: string;
  baseSalary: string;
  bankAccount: string;
  isActive: boolean;
  notes: string;
  userId: string;
};

type Props = {
  mode: "create" | "edit";
  employeeId?: string;
  code?: string;
  stations: StationOption[];
  users: UserOption[];
  departments: string[];
  currencyLabel: string;
  initial: EmployeeFormInitial;
};

export function EmployeeForm({
  mode,
  employeeId,
  code,
  stations,
  users,
  departments,
  currencyLabel,
  initial,
}: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createEmployeeAction : updateEmployeeAction,
    {} as ActionState,
  );

  return (
    <form action={formAction} className="form">
      {mode === "edit" && employeeId && <input type="hidden" name="employeeId" value={employeeId} />}

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <fieldset className="form-section">
        <legend>اطلاعات فردی</legend>
        <div className="two-col">
          <label className="field">
            <span>نام</span>
            <input className="input" name="firstName" defaultValue={initial.firstName} maxLength={60} required />
          </label>
          <label className="field">
            <span>نام خانوادگی</span>
            <input className="input" name="lastName" defaultValue={initial.lastName} maxLength={60} required />
          </label>
          <label className="field">
            <span>کد ملی (اختیاری)</span>
            <input
              className="input"
              name="nationalId"
              dir="ltr"
              inputMode="numeric"
              maxLength={10}
              defaultValue={initial.nationalId}
              placeholder="۱۰ رقم"
            />
          </label>
          <label className="field">
            <span>تاریخ تولد (اختیاری)</span>
            <input className="input" type="date" name="birthDate" dir="ltr" defaultValue={initial.birthDate} />
          </label>
          <label className="field">
            <span>تلفن (اختیاری)</span>
            <input className="input" name="phone" dir="ltr" defaultValue={initial.phone} maxLength={20} />
          </label>
          <label className="field">
            <span>موبایل (اختیاری)</span>
            <input
              className="input"
              name="mobile"
              dir="ltr"
              inputMode="tel"
              maxLength={15}
              defaultValue={initial.mobile}
              placeholder="۰۹۱۲…"
            />
          </label>
          <label className="field">
            <span>ایمیل (اختیاری)</span>
            <input className="input" type="email" name="email" dir="ltr" defaultValue={initial.email} maxLength={200} />
          </label>
          <label className="field field-wide">
            <span>آدرس (اختیاری)</span>
            <textarea className="input" name="address" rows={2} maxLength={500} defaultValue={initial.address} />
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>شغل و همکاری</legend>
        <div className="two-col">
          <label className="field">
            <span>سمت / عنوان شغلی</span>
            <input
              className="input"
              name="position"
              defaultValue={initial.position}
              maxLength={100}
              required
              placeholder="مثلاً اپراتور چاپ"
            />
          </label>
          <label className="field">
            <span>بخش (اختیاری)</span>
            <input
              className="input"
              name="department"
              list="employee-department-options"
              defaultValue={initial.department}
              maxLength={100}
              placeholder="مثلاً چاپ"
            />
            <datalist id="employee-department-options">
              {departments.map((department) => (
                <option key={department} value={department} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>ایستگاه کاری مرتبط (اختیاری)</span>
            <select className="input" name="stationId" defaultValue={initial.stationId}>
              <option value="">بدون ایستگاه</option>
              {stations.map((station) => (
                <option key={station.id} value={station.id}>
                  {station.name}
                  {station.isActive ? "" : " (غیرفعال)"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>تاریخ استخدام</span>
            <input
              className="input"
              type="date"
              name="hireDate"
              dir="ltr"
              defaultValue={initial.hireDate}
              required
            />
          </label>
          <label className="field">
            <span>نوع همکاری</span>
            <select className="input" name="employmentType" defaultValue={initial.employmentType || "full_time"}>
              {EMPLOYMENT_TYPES.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>مبلغ پایه ماهانه ({currencyLabel}، اختیاری)</span>
            <input
              className="input num-input"
              name="baseSalary"
              inputMode="numeric"
              dir="ltr"
              defaultValue={initial.baseSalary}
              placeholder="مثلاً 15000000"
            />
            <span className="muted small">فقط برای نگهداری؛ محاسبه حقوق در این بخش انجام نمی‌شود.</span>
          </label>
          <label className="field">
            <span>شماره حساب / شبا (اختیاری)</span>
            <input
              className="input"
              name="bankAccount"
              dir="ltr"
              defaultValue={initial.bankAccount}
              maxLength={40}
              placeholder="IR… یا شماره حساب"
            />
          </label>
          <label className="field">
            <span>کاربر سامانه مرتبط (اختیاری)</span>
            <select className="input" name="userId" defaultValue={initial.userId}>
              <option value="">بدون اتصال به کاربر</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName} ({user.email}){user.isActive ? "" : " — غیرفعال"}
                </option>
              ))}
            </select>
            <span className="muted small">ساختن کاربر با نقش همچنان از بخش «کاربران» انجام می‌شود.</span>
          </label>
          <label className="field field-wide">
            <span>توضیحات (اختیاری)</span>
            <textarea className="input" name="notes" rows={2} maxLength={1000} defaultValue={initial.notes} />
          </label>
          <label className="field field-wide checkbox-field">
            <input type="checkbox" name="isActive" value="1" defaultChecked={initial.isActive} />
            <span>کارمند فعال است</span>
          </label>
        </div>
      </fieldset>

      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ذخیره…">
          {mode === "create" ? "ثبت کارمند" : "ذخیره تغییرات"}
        </SubmitButton>
        <Link
          className="btn btn-secondary"
          href={mode === "edit" && employeeId ? `/employees/${employeeId}` : "/employees"}
        >
          انصراف
        </Link>
        {mode === "edit" && code && (
          <span className="muted small">
            کد کارمند: <b dir="ltr">{code}</b>
          </span>
        )}
      </div>
    </form>
  );
}
