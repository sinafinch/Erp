"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createTransactionAction, type ActionState } from "../actions";
import { transactionTypeLabel } from "../status";

type ItemOption = { id: string; code: string; name: string; unit: string };
type WarehouseOption = { id: string; name: string; isActive: boolean };

type Props = {
  /** Types the current user may record (all manual types for inventory.manage, only «out» for inventory.issue). */
  allowedTypes: string[];
  items: ItemOption[];
  warehouses: WarehouseOption[];
  orders: Array<{ id: string; label: string }>;
  jobs: Array<{ id: string; orderId: string; label: string }>;
  fixedItemId?: string;
  defaultWarehouseId?: string;
  defaultOrderId?: string;
  defaultJobId?: string;
  today: string;
};

/**
 * One-screen form for a single inventory transaction (ورود، خروج، برگشت، اصلاح موجودی).
 * The server checks the stock and saves the row; there is no stock field anywhere.
 */
export function TransactionForm({
  allowedTypes,
  items,
  warehouses,
  orders,
  jobs,
  fixedItemId = "",
  defaultWarehouseId = "",
  defaultOrderId = "",
  defaultJobId = "",
  today,
}: Props) {
  const [state, formAction] = useActionState(createTransactionAction, {} as ActionState);
  const [type, setType] = useState(allowedTypes[0] ?? "out");
  const [orderId, setOrderId] = useState(defaultOrderId);
  const [jobId, setJobId] = useState(defaultJobId);

  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const visibleJobs = orderId ? jobs.filter((job) => job.orderId === orderId) : jobs;
  const quantityLabel =
    type === "in" ? "تعداد ورود" : type === "return" ? "تعداد برگشتی" : "تعداد خروج";

  const fixedItem = items.find((item) => item.id === fixedItemId) ?? null;

  return (
    <form action={formAction} className="form transaction-form">
      {fixedItemId && <input type="hidden" name="itemId" value={fixedItemId} />}

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <div className="form-row">
        <label className="field">
          <span>نوع گردش</span>
          <select
            className="input"
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            {allowedTypes.map((key) => (
              <option key={key} value={key}>
                {transactionTypeLabel(key)}
              </option>
            ))}
          </select>
        </label>

        {!fixedItemId && (
          <label className="field">
            <span>کالا</span>
            <select className="input" name="itemId" required defaultValue="">
              <option value="" disabled>
                انتخاب کالا
              </option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.code})
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="field">
          <span>انبار</span>
          <select className="input" name="warehouseId" required defaultValue={defaultWarehouseId}>
            {activeWarehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {warehouse.name}
              </option>
            ))}
          </select>
        </label>

        {type === "adjust" ? (
          <label className="field">
            <span>موجودی شمارش‌شده</span>
            <input
              className="input"
              name="countedQuantity"
              dir="ltr"
              inputMode="decimal"
              required
              placeholder="مثلاً 480"
              maxLength={20}
            />
            <span className="muted small">
              تعدادی که پس از شمارش روی انبار است. تفاوت با موجودی فعلی حساب و ثبت می‌شود.
            </span>
          </label>
        ) : (
          <label className="field">
            <span>{quantityLabel}</span>
            <input
              className="input"
              name="quantity"
              dir="ltr"
              inputMode="decimal"
              required
              placeholder="مثلاً 100"
              maxLength={20}
            />
            {type === "out" && (
              <span className="muted small">خروج بیشتر از موجودی همان انبار ممکن نیست.</span>
            )}
          </label>
        )}

        <label className="field">
          <span>تاریخ گردش</span>
          <input className="input" type="date" name="occurredOn" defaultValue={today} dir="ltr" />
        </label>

        <label className="field">
          <span>سفارش (اختیاری)</span>
          <select
            className="input"
            name="orderId"
            value={orderId}
            onChange={(event) => {
              setOrderId(event.target.value);
              setJobId("");
            }}
          >
            <option value="">بدون سفارش</option>
            {orders.map((order) => (
              <option key={order.id} value={order.id}>
                {order.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>کار (اختیاری)</span>
          <select
            className="input"
            name="jobId"
            value={jobId}
            onChange={(event) => setJobId(event.target.value)}
          >
            <option value="">بدون کار</option>
            {visibleJobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>توضیح (اختیاری)</span>
          <input
            className="input"
            type="text"
            name="note"
            maxLength={500}
            placeholder="مثلاً خرید از تأمین‌کننده یا مصرف برای سفارش"
          />
        </label>
      </div>

      {fixedItem && (
        <p className="muted small">
          گردش برای کالای «{fixedItem.name}» ({fixedItem.code}) ثبت می‌شود.
        </p>
      )}

      <SubmitButton pendingText="در حال ثبت…">ثبت گردش</SubmitButton>
    </form>
  );
}
