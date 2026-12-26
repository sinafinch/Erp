"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createSupplierAction, updateSupplierAction, type ActionState } from "../actions";
import type { PurchaseItemOption } from "../service";

type Props = {
  mode: "create" | "edit";
  supplierId?: string;
  initial?: {
    type: "individual" | "company";
    name: string;
    economicCode: string;
    contactPerson: string;
    phone: string;
    mobile: string;
    email: string;
    city: string;
    address: string;
    paymentTerms: string;
    notes: string;
    isActive: boolean;
    itemIds: string[];
  };
  items: PurchaseItemOption[];
};

export function SupplierForm({ mode, supplierId, initial, items }: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createSupplierAction : updateSupplierAction,
    {} as ActionState,
  );
  const [type, setType] = useState<"individual" | "company">(initial?.type ?? "individual");
  const selected = new Set(initial?.itemIds ?? []);

  return (
    <form action={formAction} className="form">
      {mode === "edit" && supplierId && <input type="hidden" name="supplierId" value={supplierId} />}

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <fieldset className="form-section">
        <legend>اطلاعات اصلی</legend>
        <div className="two-col">
          <div className="field">
            <span>نوع تأمین‌کننده</span>
            <div className="radio-row">
              <label className="check">
                <input
                  type="radio"
                  name="type"
                  value="individual"
                  checked={type === "individual"}
                  onChange={() => setType("individual")}
                />
                <span>شخص حقیقی</span>
              </label>
              <label className="check">
                <input
                  type="radio"
                  name="type"
                  value="company"
                  checked={type === "company"}
                  onChange={() => setType("company")}
                />
                <span>شخص حقوقی (شرکت)</span>
              </label>
            </div>
          </div>

          <label className="field">
            <span>{type === "company" ? "نام شرکت" : "نام و نام خانوادگی"}</span>
            <input
              className="input"
              name="name"
              defaultValue={initial?.name ?? ""}
              required
              maxLength={200}
              placeholder={type === "company" ? "مثلاً بازرگانی کاغذ پارس" : "مثلاً حسن کاغذفروش"}
            />
          </label>

          {type === "company" && (
            <label className="field">
              <span>شناسه ملی / کد اقتصادی (اختیاری)</span>
              <input
                className="input"
                name="economicCode"
                dir="ltr"
                inputMode="numeric"
                defaultValue={initial?.economicCode ?? ""}
                placeholder="۱۰ تا ۱۴ رقم"
              />
            </label>
          )}

          <label className="field">
            <span>شخص رابط (اختیاری)</span>
            <input
              className="input"
              name="contactPerson"
              defaultValue={initial?.contactPerson ?? ""}
              maxLength={120}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>اطلاعات تماس</legend>
        <div className="two-col">
          <label className="field">
            <span>تلفن ثابت (اختیاری)</span>
            <input
              className="input"
              name="phone"
              dir="ltr"
              inputMode="tel"
              defaultValue={initial?.phone ?? ""}
              placeholder="02133445566"
            />
          </label>
          <label className="field">
            <span>موبایل (اختیاری)</span>
            <input
              className="input"
              name="mobile"
              dir="ltr"
              inputMode="tel"
              defaultValue={initial?.mobile ?? ""}
              placeholder="09121234567"
            />
          </label>
          <label className="field">
            <span>ایمیل (اختیاری)</span>
            <input
              className="input"
              name="email"
              dir="ltr"
              inputMode="email"
              defaultValue={initial?.email ?? ""}
            />
          </label>
          <label className="field">
            <span>شهر (اختیاری)</span>
            <input
              className="input"
              name="city"
              defaultValue={initial?.city ?? ""}
              maxLength={100}
            />
          </label>
          <label className="field field-wide">
            <span>آدرس (اختیاری)</span>
            <textarea
              className="input"
              name="address"
              rows={2}
              maxLength={1000}
              defaultValue={initial?.address ?? ""}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>خرید و پرداخت</legend>
        <div className="two-col">
          <label className="field field-wide">
            <span>شرایط پرداخت (اختیاری)</span>
            <textarea
              className="input"
              name="paymentTerms"
              rows={2}
              maxLength={500}
              placeholder="مثلاً نقدی، یا چک ۳۰ روزه"
              defaultValue={initial?.paymentTerms ?? ""}
            />
          </label>
          <label className="field field-wide">
            <span>توضیحات (اختیاری)</span>
            <textarea
              className="input"
              name="notes"
              rows={2}
              maxLength={2000}
              defaultValue={initial?.notes ?? ""}
            />
          </label>
        </div>

        <div className="field">
          <span>کالاهایی که از این تأمین‌کننده می‌خریم (اختیاری)</span>
          {items.length === 0 ? (
            <p className="muted small">هنوز کالایی در کاتالوگ نیست.</p>
          ) : (
            <div className="item-picker">
              {items.map((item) => (
                <label key={item.id} className="check">
                  <input
                    type="checkbox"
                    name="itemIds"
                    value={item.id}
                    defaultChecked={selected.has(item.id)}
                  />
                  <span>
                    {item.name}
                    <span className="muted small">
                      {" "}
                      ({item.code}
                      {item.isActive ? "" : "، غیرفعال"})
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="field">
          <input type="hidden" name="isActive" value="0" />
          <label className="check">
            <input
              type="checkbox"
              name="isActive"
              value="1"
              defaultChecked={initial?.isActive ?? true}
            />
            <span>فعال است (در فاکتور خرید جدید قابل انتخاب باشد)</span>
          </label>
        </div>
      </fieldset>

      <div className="form-actions">
        <SubmitButton className="btn btn-primary" pendingText="در حال ذخیره…">
          {mode === "create" ? "ثبت تأمین‌کننده" : "ذخیره تغییرات"}
        </SubmitButton>
        <Link
          className="btn btn-secondary"
          href={mode === "edit" && supplierId ? `/purchasing/suppliers/${supplierId}` : "/purchasing/suppliers"}
        >
          انصراف
        </Link>
      </div>
    </form>
  );
}
