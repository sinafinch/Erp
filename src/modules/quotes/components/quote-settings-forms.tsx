"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  removeLogoAction,
  updateShopAction,
  updateVatAction,
  uploadLogoAction,
  type ActionState,
} from "../actions";
import type { VatConfig } from "../pricing";

function Alerts({ state }: { state: ActionState }) {
  return (
    <>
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
    </>
  );
}

export function VatForm({ vat }: { vat: VatConfig }) {
  const [state, formAction] = useActionState(updateVatAction, {} as ActionState);

  return (
    <form action={formAction} className="form">
      <h2 className="card-title">مالیات بر ارزش افزوده</h2>
      <Alerts state={state} />
      <label className="check">
        <input type="checkbox" name="enabled" defaultChecked={vat.enabled} />
        <span>مالیات بر ارزش افزوده روی پیش‌فاکتورها حساب شود</span>
      </label>
      <label className="field" style={{ maxWidth: 220 }}>
        <span>درصد مالیات</span>
        <input
          className="input"
          name="rate"
          dir="ltr"
          inputMode="numeric"
          defaultValue={String(vat.rate)}
          maxLength={3}
        />
      </label>
      <p className="muted small">
        درصد پیش‌فرض ۱۰ است. اگر مالیات خاموش باشد، مبلغ مالیات صفر می‌شود. این تنظیم روی
        پیش‌فاکتورهای قبلی اثری ندارد.
      </p>
      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…">ذخیره تنظیمات مالیات</SubmitButton>
      </div>
    </form>
  );
}

export function ShopForm({
  shop,
}: {
  shop: { name: string; address: string; phone: string };
}) {
  const [state, formAction] = useActionState(updateShopAction, {} as ActionState);

  return (
    <form action={formAction} className="form">
      <h2 className="card-title">سربرگ چاپخانه</h2>
      <Alerts state={state} />
      <div className="two-col">
        <label className="field">
          <span>نام چاپخانه</span>
          <input
            className="input"
            name="name"
            defaultValue={shop.name}
            required
            maxLength={100}
          />
        </label>
        <label className="field">
          <span>تلفن</span>
          <input
            className="input"
            name="phone"
            dir="ltr"
            defaultValue={shop.phone}
            maxLength={30}
            placeholder="مثلاً 026-12345678"
          />
        </label>
        <label className="field field-wide">
          <span>آدرس</span>
          <input
            className="input"
            name="address"
            defaultValue={shop.address}
            maxLength={400}
            placeholder="آدرس چاپخانه که بالای پیش‌فاکتور چاپ می‌شود"
          />
        </label>
      </div>
      <p className="muted small">این اطلاعات بالای پیش‌فاکتور چاپی نمایش داده می‌شود.</p>
      <div className="form-actions">
        <SubmitButton pendingText="در حال ذخیره…">ذخیره سربرگ</SubmitButton>
      </div>
    </form>
  );
}

export function LogoForm({ logo, shopName }: { logo: string | null; shopName: string }) {
  const [uploadState, uploadAction] = useActionState(uploadLogoAction, {} as ActionState);
  const [removeState, removeAction] = useActionState(removeLogoAction, {} as ActionState);

  return (
    <div className="stack-lg">
      <form action={uploadAction} className="form">
        <h2 className="card-title">لوگوی چاپخانه (اختیاری)</h2>
        <Alerts state={uploadState} />
        {logo ? (
          <div className="logo-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logo} alt={`لوگوی ${shopName}`} />
          </div>
        ) : (
          <p className="muted">هنوز لوگویی بارگذاری نشده است.</p>
        )}
        <div className="logo-upload-row">
          <input
            className="input"
            type="file"
            name="logo"
            accept="image/png,image/jpeg,image/webp"
          />
          <SubmitButton pendingText="در حال بارگذاری…">بارگذاری لوگو</SubmitButton>
        </div>
        <p className="muted small">تصویر PNG، JPEG یا WebP، حداکثر ۳۰۰ کیلوبایت.</p>
      </form>

      {logo && (
        <form action={removeAction}>
          {removeState.error && (
            <p className="alert alert-error" role="alert">
              {removeState.error}
            </p>
          )}
          <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
            حذف لوگو
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
