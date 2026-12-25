"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { applyTemplateAction, type ActionState } from "../actions";

type Props = {
  jobId: string;
  templates: Array<{ id: string; name: string }>;
  hasExistingStages: boolean;
};

/** Builds the production route of a job from a template. */
export function ApplyTemplateForm({ jobId, templates, hasExistingStages }: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(applyTemplateAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  if (templates.length === 0) {
    return (
      <p className="muted">
        هنوز الگوی مسیری ساخته نشده است.{" "}
        <Link className="link" href="/production/templates/new">
          ساختن الگوی مسیر
        </Link>
      </p>
    );
  }

  return (
    <form action={formAction} className="form apply-template-form">
      <input type="hidden" name="jobId" value={jobId} />
      <div className="form-row">
        <label className="field">
          <span>الگوی مسیر تولید</span>
          <select className="input" name="templateId" defaultValue={templates[0].id} required>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
        <div className="filter-actions">
          <SubmitButton pendingText="در حال ساخت…">ساختن مسیر از الگو</SubmitButton>
        </div>
      </div>
      {hasExistingStages && (
        <label className="checkbox-field">
          <input type="checkbox" name="replace" value="1" />
          <span>جایگزینی مراحل فعلی (فقط وقتی هیچ مرحله‌ای شروع نشده باشد)</span>
        </label>
      )}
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
    </form>
  );
}
