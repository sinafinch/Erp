"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

type SubmitButtonProps = {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  disabled?: boolean;
  title?: string;
};

/** A submit button that disables itself and shows a pending text while the form is sending. */
export function SubmitButton({
  children,
  pendingText = "لطفاً صبر کنید…",
  className = "btn btn-primary",
  disabled,
  title,
}: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} title={title}>
      {pending ? pendingText : children}
    </button>
  );
}
