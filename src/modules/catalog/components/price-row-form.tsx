"use client";

import { useActionState, useRef } from "react";
import { SubmitButton } from "@/components/submit-button";
import { removePriceItemAction, setPriceItemAction, type ActionState } from "../actions";
import { formatPrice } from "../format";

type Props = {
  priceListId: string;
  itemId: string;
  itemName: string;
  basePrice: number;
  overridePrice: number | null;
  currencyLabel: string;
};

export function PriceRowForm({
  priceListId,
  itemId,
  itemName,
  basePrice,
  overridePrice,
  currencyLabel,
}: Props) {
  const [setState, setAction] = useActionState(setPriceItemAction, {} as ActionState);
  const [removeState, removeAction] = useActionState(removePriceItemAction, {} as ActionState);
  // Shows the feedback of the button that was pressed last.
  const lastAction = useRef<"set" | "remove" | null>(null);

  const state = lastAction.current === "remove" ? removeState : setState;
  const error = state.error;
  const success = state.success;

  return (
    <div className="price-cell-wrap">
      <form
        action={setAction}
        className="price-cell"
        onSubmit={() => {
          lastAction.current = "set";
        }}
      >
        <input type="hidden" name="priceListId" value={priceListId} />
        <input type="hidden" name="itemId" value={itemId} />
        <input
          className="input"
          name="price"
          dir="ltr"
          inputMode="numeric"
          defaultValue={overridePrice !== null ? String(overridePrice) : ""}
          placeholder={formatPrice(basePrice, currencyLabel)}
          aria-label={`قیمت ${itemName} در این لیست`}
        />
        <SubmitButton className="btn btn-primary btn-small" pendingText="…">
          ذخیره
        </SubmitButton>
      </form>

      {overridePrice !== null && (
        <form
          action={removeAction}
          onSubmit={(event) => {
            if (!window.confirm("قیمت این کالا از این لیست حذف شود؟ قیمت پایه اعمال می‌شود.")) {
              event.preventDefault();
              return;
            }
            lastAction.current = "remove";
          }}
        >
          <input type="hidden" name="priceListId" value={priceListId} />
          <input type="hidden" name="itemId" value={itemId} />
          <button type="submit" className="link-button">
            حذف قیمت این لیست
          </button>
        </form>
      )}

      {error && (
        <span className="price-feedback err" role="alert">
          {error}
        </span>
      )}
      {success && (
        <span className="price-feedback ok" role="status">
          {success}
        </span>
      )}
    </div>
  );
}
