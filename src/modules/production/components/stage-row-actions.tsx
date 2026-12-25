"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { moveStageAction, removeStageAction, type ActionState } from "../actions";

type Props = {
  stageId: string;
  jobId: string;
  stageName: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canRemove: boolean;
};

/** Move a stage up/down the route or remove it. */
export function StageRowActions({ stageId, jobId, stageName, canMoveUp, canMoveDown, canRemove }: Props) {
  const router = useRouter();
  const [moveState, moveFormAction] = useActionState(moveStageAction, {} as ActionState);
  const [removeState, removeFormAction] = useActionState(removeStageAction, {} as ActionState);

  useEffect(() => {
    if (moveState.success || removeState.success) router.refresh();
  }, [moveState.success, removeState.success, router]);

  const moveForm = (direction: "up" | "down", label: string, disabled: boolean) => (
    <form action={moveFormAction} className="row-buttons">
      <input type="hidden" name="stageId" value={stageId} />
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="direction" value={direction} />
      <SubmitButton
        className="btn btn-secondary btn-small"
        pendingText="…"
        disabled={disabled}
        title={direction === "up" ? "یک پله بالا" : "یک پله پایین"}
      >
        {label}
      </SubmitButton>
    </form>
  );

  return (
    <div className="stage-row-actions">
      <div className="row-buttons">
        {moveForm("up", "بالا", !canMoveUp)}
        {moveForm("down", "پایین", !canMoveDown)}
      </div>
      {canRemove && (
        <form
          action={removeFormAction}
          className="row-buttons"
          onSubmit={(event) => {
            if (!window.confirm(`مرحله «${stageName}» از مسیر تولید حذف شود؟`)) event.preventDefault();
          }}
        >
          <input type="hidden" name="stageId" value={stageId} />
          <input type="hidden" name="jobId" value={jobId} />
          <SubmitButton className="btn btn-ghost btn-small" pendingText="…">
            حذف
          </SubmitButton>
        </form>
      )}
      {moveState.error && (
        <p className="alert alert-error" role="alert">
          {moveState.error}
        </p>
      )}
      {removeState.error && (
        <p className="alert alert-error" role="alert">
          {removeState.error}
        </p>
      )}
    </div>
  );
}
