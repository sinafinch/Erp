"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  approveProofAction,
  rejectProofAction,
  sendProofAction,
  type ActionState,
} from "../actions";
import { canApproveProof, canRejectProof, canSendProof } from "../status";

type Props = { jobId: string; status: string };

/**
 * Actions of the sample (proof) approval cycle:
 * send to the customer, approve, or reject with a required note.
 */
export function ProofActions({ jobId, status }: Props) {
  const router = useRouter();
  const [sendState, sendFormAction] = useActionState(sendProofAction, {} as ActionState);
  const [approveState, approveFormAction] = useActionState(approveProofAction, {} as ActionState);
  const [rejectState, rejectFormAction] = useActionState(rejectProofAction, {} as ActionState);
  const [lastAction, setLastAction] = useState<"send" | "approve" | "reject" | null>(null);

  useEffect(() => {
    if (sendState.success || approveState.success || rejectState.success) {
      router.refresh();
    }
  }, [sendState.success, approveState.success, rejectState.success, router]);

  const block = (state: ActionState, children: ReactNode) => (
    <>
      {children}
      {state.error && (
        <p className="alert alert-error" role="alert">
          {state.error}
        </p>
      )}
    </>
  );

  // Shown above all forms, because the form that was submitted may disappear after the status changes.
  // Only the result of the action that was submitted last is shown.
  const success =
    lastAction === "approve"
      ? approveState.success
      : lastAction === "reject"
        ? rejectState.success
        : lastAction === "send"
          ? sendState.success
          : (sendState.success ?? approveState.success ?? rejectState.success);

  return (
    <div className="stack">
      {success && (
        <p className="alert alert-success" role="status">
          {success}
        </p>
      )}
      {canSendProof(status) && (
        <form
          action={sendFormAction}
          className="form proof-form"
          onSubmit={() => setLastAction("send")}
        >
          <input type="hidden" name="jobId" value={jobId} />
          {block(
            sendState,
            <>
              <label className="field">
                <span>یادداشت ارسال (اختیاری)</span>
                <input
                  className="input"
                  type="text"
                  name="note"
                  maxLength={500}
                  placeholder="مثلاً برای تأیید رنگ با مشتری تماس گرفته شد"
                />
              </label>
              <SubmitButton className="btn btn-primary btn-small" pendingText="در حال ثبت…">
                {status === "approved" ? "ارسال دوباره برای مشتری" : "فرستادن برای مشتری"}
              </SubmitButton>
            </>,
          )}
        </form>
      )}

      {canApproveProof(status) && (
        <>
          <form
            action={approveFormAction}
            className="form proof-form"
            onSubmit={() => setLastAction("approve")}
          >
            <input type="hidden" name="jobId" value={jobId} />
            {block(
              approveState,
              <>
                <label className="field">
                  <span>یادداشت تأیید (اختیاری)</span>
                  <input
                    className="input"
                    type="text"
                    name="note"
                    maxLength={500}
                    placeholder="مثلاً مشتری تلفنی تأیید کرد"
                  />
                </label>
                <SubmitButton className="btn btn-primary btn-small" pendingText="در حال ثبت…">
                  تأیید نمونه
                </SubmitButton>
              </>,
            )}
          </form>

          {canRejectProof(status) && (
            <form
              action={rejectFormAction}
              className="form proof-form proof-reject"
              onSubmit={() => setLastAction("reject")}
            >
              <input type="hidden" name="jobId" value={jobId} />
              {block(
                rejectState,
                <>
                  <label className="field">
                    <span>یادداشت رد نمونه (الزامی)</span>
                    <textarea
                      className="input"
                      name="note"
                      rows={2}
                      maxLength={500}
                      required
                      placeholder="دلیل رد نمونه را بنویسید"
                    />
                  </label>
                  <SubmitButton className="btn btn-danger btn-small" pendingText="در حال ثبت…">
                    رد نمونه
                  </SubmitButton>
                </>,
              )}
            </form>
          )}
        </>
      )}
    </div>
  );
}
