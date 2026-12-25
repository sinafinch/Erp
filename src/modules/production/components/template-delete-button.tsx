"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { deleteTemplateAction, type ActionState } from "../actions";

type Props = { templateId: string; templateName: string };

/** Deletes a route template. Job routes already built from it are not touched. */
export function TemplateDeleteButton({ templateId, templateName }: Props) {
  const [state, formAction] = useActionState(deleteTemplateAction, {} as ActionState);

  return (
    <form
      action={formAction}
      className="row-action-form"
      onSubmit={(event) => {
        if (!window.confirm(`الگوی «${templateName}» حذف شود؟ مسیر کارهایی که از آن ساخته شده دست نمی‌خورد.`)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="templateId" value={templateId} />
      <SubmitButton className="btn btn-danger btn-small" pendingText="در حال حذف…">
        حذف الگو
      </SubmitButton>
      {state.error && (
        <span className="alert alert-error" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
