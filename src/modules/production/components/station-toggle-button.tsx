"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toggleStationAction, type ActionState } from "../actions";

type Props = { stationId: string; isActive: boolean };

/** Activates or deactivates a station. Stations in use are never deleted. */
export function StationToggleButton({ stationId, isActive }: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(toggleStationAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="row-action-form">
      <input type="hidden" name="stationId" value={stationId} />
      <input type="hidden" name="active" value={isActive ? "0" : "1"} />
      <SubmitButton
        className={isActive ? "btn btn-secondary btn-small" : "btn btn-primary btn-small"}
        pendingText="در حال ثبت…"
      >
        {isActive ? "غیرفعال کردن" : "فعال کردن"}
      </SubmitButton>
      {state.error && (
        <span className="alert alert-error" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
