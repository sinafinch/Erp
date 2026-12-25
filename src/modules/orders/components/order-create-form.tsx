"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toPersianDigits } from "@/lib/format";
import { createOrderAction, type ActionState } from "../actions";

type CustomerOption = {
  id: string;
  name: string;
  city: string | null;
  mobile: string | null;
  isActive: boolean;
};

type UserOption = { id: string; fullName: string };

type JobRow = {
  key: number;
  description: string;
  quantity: string;
  runSize: string;
  assigneeId: string;
  printSize: string;
  paperType: string;
  grammage: string;
  colorMode: string;
  colorCount: string;
  postPress: string;
};

type Props = {
  customers: CustomerOption[];
  users: UserOption[];
  today: string;
  defaultDelivery: string;
  defaultAssigneeId: string;
};

function emptyJob(key: number, assigneeId: string): JobRow {
  return {
    key,
    description: "",
    quantity: "1",
    runSize: "",
    assigneeId,
    printSize: "",
    paperType: "",
    grammage: "",
    colorMode: "",
    colorCount: "",
    postPress: "",
  };
}

/** One-page manual order form: order information and its jobs. */
export function OrderCreateForm({ customers, users, today, defaultDelivery, defaultAssigneeId }: Props) {
  const [state, formAction] = useActionState(createOrderAction, {} as ActionState);
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [orderDate, setOrderDate] = useState(today);
  const [deliveryDate, setDeliveryDate] = useState(defaultDelivery);
  const [notes, setNotes] = useState("");
  const [jobs, setJobs] = useState<JobRow[]>([emptyJob(1, defaultAssigneeId)]);
  const [nextKey, setNextKey] = useState(2);

  const updateJob = (key: number, field: keyof JobRow, value: string) => {
    setJobs((rows) => rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  };

  const addJob = () => {
    setJobs((rows) => [...rows, emptyJob(nextKey, defaultAssigneeId)]);
    setNextKey((value) => value + 1);
  };

  const removeJob = (key: number) => {
    setJobs((rows) => (rows.length <= 1 ? rows : rows.filter((row) => row.key !== key)));
  };

  const jobsJson = JSON.stringify(
    jobs.map(({ key: _key, ...row }) => row),
  );

  return (
    <form action={formAction} className="form stack-lg">
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="orderDate" value={orderDate} />
      <input type="hidden" name="deliveryDate" value={deliveryDate} />
      <input type="hidden" name="notes" value={notes} />
      <input type="hidden" name="jobs" value={jobsJson} />

      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">اطلاعات سفارش</h2>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>مشتری</span>
            <select
              className="input"
              required
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
            >
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.city ? ` — ${customer.city}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>تاریخ ثبت</span>
            <input
              className="input"
              type="date"
              dir="ltr"
              required
              value={orderDate}
              onChange={(event) => setOrderDate(event.target.value)}
            />
          </label>
          <label className="field">
            <span>تاریخ تحویل توافقی</span>
            <input
              className="input"
              type="date"
              dir="ltr"
              required
              value={deliveryDate}
              min={orderDate}
              onChange={(event) => setDeliveryDate(event.target.value)}
            />
          </label>
          <label className="field field-wide">
            <span>توضیحات (اختیاری)</span>
            <textarea
              className="input"
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">
            کارها
            <span className="badge badge-gray">{toPersianDigits(jobs.length)} کار</span>
          </h2>
          <button type="button" className="btn btn-secondary btn-small" onClick={addJob}>
            افزودن کار
          </button>
        </div>

        <div className="stack">
          {jobs.map((job, index) => (
            <article className="job-card job-edit-card" key={job.key}>
              <div className="job-head">
                <h3 className="job-title">کار {toPersianDigits(index + 1)}</h3>
                {jobs.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => removeJob(job.key)}
                  >
                    حذف کار
                  </button>
                )}
              </div>
              <div className="form-grid">
                <label className="field field-wide">
                  <span>شرح کار</span>
                  <input
                    className="input"
                    type="text"
                    required
                    maxLength={300}
                    placeholder="مثلاً کارت ویزیت لمینت مات"
                    value={job.description}
                    onChange={(event) => updateJob(job.key, "description", event.target.value)}
                    aria-label={`شرح کار ${index + 1}`}
                  />
                </label>
                <label className="field">
                  <span>تعداد</span>
                  <input
                    className="input"
                    type="text"
                    dir="ltr"
                    inputMode="decimal"
                    value={job.quantity}
                    onChange={(event) => updateJob(job.key, "quantity", event.target.value)}
                    aria-label={`تعداد کار ${index + 1}`}
                  />
                </label>
                <label className="field">
                  <span>تعداد برگ یا تیراژ (اختیاری)</span>
                  <input
                    className="input"
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    placeholder="مثلاً ۲۰۰۰"
                    value={job.runSize}
                    onChange={(event) => updateJob(job.key, "runSize", event.target.value)}
                    aria-label={`تعداد برگ یا تیراژ کار ${index + 1}`}
                  />
                </label>
                <label className="field">
                  <span>مسئول کار</span>
                  <select
                    className="input"
                    required
                    value={job.assigneeId}
                    onChange={(event) => updateJob(job.key, "assigneeId", event.target.value)}
                    aria-label={`مسئول کار ${index + 1}`}
                  >
                    {users.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.fullName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <details className="job-specs-toggle">
                <summary>مشخصات چاپ (اختیاری)</summary>
                <div className="specs-grid">
                  <label className="field">
                    <span>ابعاد</span>
                    <input
                      className="input input-sm"
                      type="text"
                      maxLength={60}
                      placeholder="مثلاً A4"
                      value={job.printSize}
                      onChange={(event) => updateJob(job.key, "printSize", event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>نوع کاغذ</span>
                    <input
                      className="input input-sm"
                      type="text"
                      maxLength={80}
                      placeholder="مثلاً گلاسه"
                      value={job.paperType}
                      onChange={(event) => updateJob(job.key, "paperType", event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>گراماژ (گرم)</span>
                    <input
                      className="input input-sm"
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="مثلاً ۱۳۵"
                      value={job.grammage}
                      onChange={(event) => updateJob(job.key, "grammage", event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>رنگ</span>
                    <select
                      className="input input-sm"
                      value={job.colorMode}
                      onChange={(event) => updateJob(job.key, "colorMode", event.target.value)}
                    >
                      <option value="">—</option>
                      <option value="one">یک‌رو</option>
                      <option value="two">دورو</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>تعداد رنگ</span>
                    <input
                      className="input input-sm"
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="مثلاً ۴"
                      value={job.colorCount}
                      onChange={(event) => updateJob(job.key, "colorCount", event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>خدمات پس از چاپ</span>
                    <input
                      className="input input-sm"
                      type="text"
                      maxLength={200}
                      placeholder="مثلاً سلفون مات، برش"
                      value={job.postPress}
                      onChange={(event) => updateJob(job.key, "postPress", event.target.value)}
                    />
                  </label>
                </div>
              </details>
            </article>
          ))}
        </div>
      </section>

      <div className="quick-links">
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          ثبت سفارش
        </SubmitButton>
        <span className="muted small">همه کارها با وضعیت «در انتظار» شروع می‌شوند.</span>
      </div>
    </form>
  );
}
