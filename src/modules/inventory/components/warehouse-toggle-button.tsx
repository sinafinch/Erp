"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { SubmitButton } from "@/components/submit-button";
import { toggleWarehouseAction, type ActionState } from "../actions";

type Props = { warehouseId: string; isActive: boolean };

/** Activates or deactivates a warehouse. Warehouses with stock are never deleted. */
export function WarehouseToggleButton({ warehouseId, isActive }: Props) {
  const router = useRouter();
  const [state, formAction] = useActionState(toggleWarehouseAction, {} as ActionState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="row-action-form">
      <input type="hidden" name="warehouseId" value={warehouseId} />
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
