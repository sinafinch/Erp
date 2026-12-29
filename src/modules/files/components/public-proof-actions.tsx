"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  publicApproveProofAction,
  publicRejectProofAction,
  type PublicActionState,
} from "../public-actions";

type Props = { token: string };

/** Approve / reject forms on the public customer page. */
export function PublicProofActions({ token }: Props) {
  const router = useRouter();
  const [approveState, approveAction] = useActionState(
    publicApproveProofAction,
    {} as PublicActionState,
  );
  const [rejectState, rejectAction] = useActionState(
    publicRejectProofAction,
    {} as PublicActionState,
  );

  useEffect(() => {
    if (approveState.success || rejectState.success) router.refresh();
  }, [approveState.success, rejectState.success, router]);

  return (
    <div className="stack">
      <form action={approveAction} className="form proof-form">
        <input type="hidden" name="token" value={token} />
        {approveState.error && (
          <p className="alert alert-error" role="alert">
            {approveState.error}
          </p>
        )}
        {approveState.success && (
          <p className="alert alert-success" role="status">
            {approveState.success}
          </p>
        )}
        <label className="field">
          <span>توضیح تأیید (اختیاری)</span>
          <input className="input" type="text" name="note" maxLength={500} placeholder="مثلاً رنگ و طرح تأیید است" />
        </label>
        <SubmitButton className="btn btn-primary" pendingText="در حال ثبت…">
          تأیید نمونه
        </SubmitButton>
      </form>

      <form action={rejectAction} className="form proof-form proof-reject">
        <input type="hidden" name="token" value={token} />
        {rejectState.error && (
          <p className="alert alert-error" role="alert">
            {rejectState.error}
          </p>
        )}
        {rejectState.success && (
          <p className="alert alert-success" role="status">
            {rejectState.success}
          </p>
        )}
        <label className="field">
          <span>دلیل رد نمونه (الزامی)</span>
          <textarea
            className="input"
            name="note"
            rows={2}
            maxLength={500}
            required
            placeholder="مثلاً رنگ زمینه با طرح فرق دارد"
          />
        </label>
        <SubmitButton className="btn btn-danger" pendingText="در حال ثبت…">
          رد نمونه
        </SubmitButton>
      </form>
    </div>
  );
}
