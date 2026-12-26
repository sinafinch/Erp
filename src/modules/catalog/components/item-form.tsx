"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createItemAction, updateItemAction, type ActionState } from "../actions";
import type { CatalogItemDetail, CategorySummary } from "../service";
import {
  CATALOG_UNITS,
  PAPER_TYPE_SUGGESTIONS,
  WORK_TYPE_SUGGESTIONS,
  type CategoryKind,
} from "../validation";

type Props = {
  mode: "create" | "edit";
  item?: CatalogItemDetail;
  categories: CategorySummary[];
  currencyLabel: string;
};

export function ItemForm({ mode, item, categories, currencyLabel }: Props) {
  const [state, formAction] = useActionState(
    mode === "create" ? createItemAction : updateItemAction,
    {} as ActionState,
  );

  const [categoryId, setCategoryId] = useState(item?.categoryId ?? categories[0]?.id ?? "");
  const [trackInventory, setTrackInventory] = useState(item?.trackInventory ?? false);
  const kind: CategoryKind =
    categories.find((category) => category.id === categoryId)?.kind ?? "general";

  return (
    <form action={formAction} className="form">
      {mode === "edit" && item && <input type="hidden" name="id" value={item.id} />}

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

      <fieldset className="form-section">
        <legend>اطلاعات اصلی</legend>
        <div className="two-col">
          <label className="field">
            <span>نام کالا یا خدمت</span>
            <input
              className="input"
              name="name"
              defaultValue={item?.name ?? ""}
              required
              maxLength={200}
              placeholder="مثلاً کاغذ تحریر ۸۰ گرم یا سلفون مات"
            />
          </label>

          <label className="field">
            <span>دسته‌بندی</span>
            <select
              className="input"
              name="categoryId"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              required
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>کد (اختیاری)</span>
            <input
              className="input"
              name="code"
              dir="ltr"
              defaultValue={item?.code ?? ""}
              maxLength={30}
              placeholder={item ? "کد کالا" : "خالی بگذارید تا خودکار ساخته شود"}
            />
          </label>

          <label className="field">
            <span>واحد</span>
            <select className="input" name="unit" defaultValue={item?.unit ?? "sheet"} required>
              {CATALOG_UNITS.map((unit) => (
                <option key={unit.key} value={unit.key}>
                  {unit.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>قیمت پایه</span>
            <div className="price-input">
              <input
                className="input"
                name="basePrice"
                dir="ltr"
                inputMode="numeric"
                defaultValue={item ? String(item.basePrice) : ""}
                placeholder="مثلاً 1200"
                required
              />
              <span className="addon">{currencyLabel}</span>
            </div>
            <span className="muted small">
              این قیمت، قیمت «لیست قیمت اصلی» است. اگر عوض شود، قیمت قبلی در تاریخچه می‌ماند.
            </span>
          </label>

          <label className="field field-wide">
            <span>توضیحات (اختیاری)</span>
            <textarea
              className="input"
              name="description"
              rows={2}
              defaultValue={item?.description ?? ""}
              maxLength={1000}
              placeholder="هر توضیحی که برای این کالا لازم است"
            />
          </label>
        </div>
      </fieldset>

      {kind === "paper" && (
        <fieldset className="form-section">
          <legend>مشخصات کاغذ (اختیاری)</legend>
          <div className="two-col">
            <label className="field">
              <span>نوع کاغذ</span>
              <input
                className="input"
                name="paperType"
                list="paper-type-options"
                defaultValue={item?.paperType ?? ""}
                maxLength={80}
                placeholder="تحریر، گلاسه، کرافت، مقوا و ..."
              />
              <datalist id="paper-type-options">
                {PAPER_TYPE_SUGGESTIONS.map((type) => (
                  <option key={type} value={type} />
                ))}
              </datalist>
            </label>
            <label className="field">
              <span>گراماژ (گرم)</span>
              <input
                className="input"
                name="grammage"
                dir="ltr"
                inputMode="numeric"
                defaultValue={item?.grammage ? String(item.grammage) : ""}
                placeholder="مثلاً 80"
                maxLength={4}
              />
            </label>
            <label className="field">
              <span>ابعاد</span>
              <input
                className="input"
                name="paperSize"
                dir="ltr"
                defaultValue={item?.paperSize ?? ""}
                placeholder="مثلاً 70×100"
                maxLength={60}
              />
            </label>
          </div>
        </fieldset>
      )}

      {kind === "postpress" && (
        <fieldset className="form-section">
          <legend>مشخصات خدمت پس از چاپ (اختیاری)</legend>
          <div className="two-col">
            <label className="field">
              <span>نوع کار</span>
              <input
                className="input"
                name="workType"
                list="work-type-options"
                defaultValue={item?.workType ?? ""}
                maxLength={80}
                placeholder="سلفون، یووی، برش، صحافی، دایکات و ..."
              />
              <datalist id="work-type-options">
                {WORK_TYPE_SUGGESTIONS.map((type) => (
                  <option key={type} value={type} />
                ))}
              </datalist>
            </label>
          </div>
        </fieldset>
      )}

      <fieldset className="form-section">
        <legend>انبار</legend>
        <label className="check">
          <input
            type="checkbox"
            name="trackInventory"
            checked={trackInventory}
            onChange={(event) => setTrackInventory(event.target.checked)}
          />
          <span>این کالا انبارداری دارد (موجودی و گردش‌های انبار برایش ثبت می‌شود)</span>
        </label>
        {trackInventory && (
          <label className="field">
            <span>حداقل موجودی (برای هشدار کمبود)</span>
            <input
              className="input"
              name="minStock"
              dir="ltr"
              inputMode="decimal"
              defaultValue={item?.minStock !== null && item?.minStock !== undefined ? String(item.minStock) : ""}
              placeholder="مثلاً 500"
              maxLength={20}
            />
            <span className="muted small">
              وقتی موجودی کل کالا از این عدد کمتر شود، در فهرست موجودی و داشبورد با نشان «کمبود» نمایش
              داده می‌شود. خالی بگذارید تا هشدار کمبود نداشته باشد.
            </span>
          </label>
        )}
      </fieldset>

      <fieldset className="form-section">
        <legend>وضعیت</legend>
        <label className="check">
          <input
            type="checkbox"
            name="isActive"
            defaultChecked={item ? item.isActive : true}
          />
          <span>این کالا یا خدمت فعال است (در پیش‌فاکتور و سفارش نمایش داده می‌شود)</span>
        </label>
      </fieldset>

      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…">
          {mode === "create" ? "ساختن کالا" : "ذخیره تغییرات"}
        </SubmitButton>
      </div>
    </form>
  );
}
