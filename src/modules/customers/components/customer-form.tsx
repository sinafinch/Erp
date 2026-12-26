"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createCustomerAction, updateCustomerAction, type ActionState } from "../actions";
import type { CustomerDetail, TagSummary } from "../service";

type Props = {
  mode: "create" | "edit";
  customer?: CustomerDetail;
  allTags: TagSummary[];
};

export function CustomerForm({ mode, customer, allTags }: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createCustomerAction : updateCustomerAction,
    {} as ActionState,
  );
  const [type, setType] = useState<"individual" | "company">(customer?.type ?? "individual");
  const selectedTags = new Set(customer?.tags.map((tag) => tag.id) ?? []);

  return (
    <form action={formAction} className="form">
      {mode === "edit" && customer && <input type="hidden" name="id" value={customer.id} />}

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
      {state.warning && (
        <p className="alert alert-warning" role="status">
          {state.warning}
        </p>
      )}

      <fieldset className="form-section">
        <legend>اطلاعات اصلی</legend>
        <div className="two-col">
          <div className="field">
            <span>نوع مشتری</span>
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
              defaultValue={customer?.name ?? ""}
              required
              maxLength={200}
              placeholder={type === "company" ? "مثلاً چاپ و نشر آفتاب" : "مثلاً رضا محمدی"}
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
                defaultValue={customer?.economicCode ?? ""}
                placeholder="۱۰ تا ۱۴ رقم"
              />
            </label>
          )}

          <label className="field">
            <span>شخص رابط (اختیاری)</span>
            <input
              className="input"
              name="contactPerson"
              defaultValue={customer?.contactPerson ?? ""}
              maxLength={120}
              placeholder="نام کسی که معمولاً با او کار می‌کنید"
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
              defaultValue={customer?.phone ?? ""}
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
              defaultValue={customer?.mobile ?? ""}
              placeholder="09121234567"
            />
          </label>
          <label className="field">
            <span>ایمیل (اختیاری)</span>
            <input
              className="input"
              name="email"
              type="email"
              dir="ltr"
              defaultValue={customer?.email ?? ""}
              placeholder="name@example.com"
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>آدرس</legend>
        <div className="two-col">
          <label className="field">
            <span>شهر (اختیاری)</span>
            <input className="input" name="city" defaultValue={customer?.city ?? ""} maxLength={100} />
          </label>
          <label className="field">
            <span>کد پستی (اختیاری)</span>
            <input
              className="input"
              name="postalCode"
              dir="ltr"
              inputMode="numeric"
              defaultValue={customer?.postalCode ?? ""}
              placeholder="۱۰ رقم"
            />
          </label>
          <label className="field field-wide">
            <span>آدرس کامل (اختیاری)</span>
            <textarea
              className="input"
              name="address"
              rows={2}
              defaultValue={customer?.address ?? ""}
              placeholder="خیابان، کوچه، پلاک، واحد"
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>برچسب‌ها و وضعیت</legend>
        {allTags.length > 0 ? (
          <div className="checks checks-plain">
            {allTags.map((tag) => (
              <label key={tag.id} className="check">
                <input
                  type="checkbox"
                  name="tagIds"
                  value={tag.id}
                  defaultChecked={selectedTags.has(tag.id)}
                />
                <span>{tag.name}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="muted small">هنوز برچسبی ساخته نشده است. از بخش «برچسب‌ها» می‌توانید بسازید.</p>
        )}

        <div className="two-col">
          <label className="field">
            <span>برچسب جدید (اختیاری)</span>
            <input
              className="input"
              name="newTagName"
              maxLength={60}
              placeholder="مثلاً مشتری ویژه"
            />
          </label>
          <label className="check check-status">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={customer ? customer.isActive : true}
            />
            <span>مشتری فعال است</span>
          </label>
        </div>

        <div className="two-col">
          <label className="field">
            <span>مهلت پرداخت (روز، اختیاری)</span>
            <input
              className="input"
              name="paymentTermsDays"
              dir="ltr"
              inputMode="numeric"
              maxLength={3}
              defaultValue={customer?.paymentTermsDays != null ? String(customer.paymentTermsDays) : ""}
              placeholder="مثلاً ۳۰ — خالی یعنی نقدی"
            />
            <span className="muted small">تاریخ سرسید صورتحساب از روی همین عدد پیشنهاد می‌شود.</span>
          </label>
        </div>

        <label className="field">
          <span>توضیحات (اختیاری)</span>
          <textarea
            className="input"
            name="notes"
            rows={3}
            defaultValue={customer?.notes ?? ""}
            placeholder="هر نکته‌ای که برای کار با این مشتری لازم است"
          />
        </label>
      </fieldset>

      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…">
          {mode === "create" ? "ساختن مشتری" : "ذخیره تغییرات"}
        </SubmitButton>
      </div>
    </form>
  );
}
