"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { createProofLinkAction, type ActionState } from "../actions";

type Props = {
  jobId: string;
  /** Current usable link of the job, when one already exists. */
  existingLink?: string;
};

/** Shows the public customer link and lets the staff copy it or make a new one. */
export function ProofLinkBox({ jobId, existingLink = "" }: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(createProofLinkAction, {} as ActionState);
  const [copied, setCopied] = useState(false);
  const link = state.proofLink ?? existingLink;

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="stack">
      {link && (
        <label className="field">
          <span>لینک تأیید برای مشتری</span>
          <div className="quick-links">
            <input className="input" dir="ltr" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-secondary btn-small" onClick={copy}>
              {copied ? "کپی شد" : "کپی لینک"}
            </button>
          </div>
          <span className="muted small">
            مشتری بدون ورود به سامانه، نمونه‌ها را می‌بیند و تأیید یا رد می‌کند. لینک ۱۴ روز معتبر است.
          </span>
        </label>
      )}
      <form action={formAction} className="form proof-form">
        <input type="hidden" name="jobId" value={jobId} />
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
        <SubmitButton className="btn btn-secondary btn-small" pendingText="در حال ساختن…">
          {link ? "ساختن لینک جدید" : "ساختن لینک تأیید برای مشتری"}
        </SubmitButton>
      </form>
    </div>
  );
}
