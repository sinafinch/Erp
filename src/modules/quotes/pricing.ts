/**
 * Quote pricing rules. This file is pure (no server imports) so the form can show
 * live totals with the same formula that the server uses when it saves the quote.
 *
 * Line amount = quantity × (1 + waste%) × unit price × (1 − line discount%)
 * Rounded half-up to a whole currency unit.
 * Totals: subtotal → invoice discount (amount or percent) → VAT → final total.
 */

export type DiscountType = "amount" | "percent";

export type VatConfig = { enabled: boolean; rate: number };

export type LinePricingInput = {
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  wastePercent: number;
};

export type TotalsInput = {
  lines: LinePricingInput[];
  discountType: DiscountType;
  /** Currency amount when discountType is "amount"; percent (e.g. 5 or 2.5) when "percent". */
  discountValue: number;
  vat: VatConfig;
};

export type Totals = {
  lineAmounts: number[];
  subtotal: number;
  discountAmount: number;
  taxable: number;
  /** Tax percent that was applied. 0 when VAT is off. */
  taxRate: number;
  taxAmount: number;
  total: number;
};

/** 100 percent in basis points (1 percent = 100 bp, 0.01 percent = 1 bp). */
const FULL_PERCENT_BP = 10_000n;
/** Quantity has 3 decimals at most. */
const QUANTITY_SCALE = 1_000n;

/** Percent with up to 2 decimals as basis points: 12.5 → 1250. */
export function percentToBasisPoints(percent: number): bigint {
  return BigInt(Math.round(percent * 100));
}

/** Quantity with up to 3 decimals as thousandths: 1.25 → 1250. */
export function quantityToMilli(quantity: number): bigint {
  return BigInt(Math.round(quantity * 1_000));
}

/** Rounds a non-negative fraction to the nearest whole number, halves up. */
export function roundHalfUpDiv(numerator: bigint, denominator: bigint): number {
  if (numerator < 0n || denominator <= 0n) {
    throw new Error("roundHalfUpDiv needs non-negative values.");
  }
  return Number((numerator + denominator / 2n) / denominator);
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function cleanNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/** Amount of one line, rounded half-up to a whole currency unit. */
export function computeLineAmount(line: LinePricingInput): number {
  const quantityMilli = quantityToMilli(cleanNonNegative(line.quantity));
  const unitPrice = BigInt(Math.round(cleanNonNegative(line.unitPrice)));
  const wasteBp = percentToBasisPoints(clampPercent(line.wastePercent));
  const discountBp = percentToBasisPoints(clampPercent(line.discountPercent));

  const numerator =
    quantityMilli * (FULL_PERCENT_BP + wasteBp) * unitPrice * (FULL_PERCENT_BP - discountBp);
  const denominator = QUANTITY_SCALE * FULL_PERCENT_BP * FULL_PERCENT_BP;

  return roundHalfUpDiv(numerator, denominator);
}

/** Computes the line amounts and all totals of a quote. */
export function computeTotals(input: TotalsInput): Totals {
  const lineAmounts = input.lines.map(computeLineAmount);
  const subtotal = lineAmounts.reduce((sum, amount) => sum + amount, 0);

  let discountAmount: number;
  if (input.discountType === "percent") {
    const bp = percentToBasisPoints(clampPercent(input.discountValue));
    discountAmount = roundHalfUpDiv(BigInt(subtotal) * bp, FULL_PERCENT_BP);
  } else {
    // Never discount more than the subtotal; the service rejects it before saving.
    discountAmount = Math.min(Math.round(cleanNonNegative(input.discountValue)), subtotal);
  }

  const taxable = subtotal - discountAmount;
  const taxRate = input.vat.enabled ? clampPercent(input.vat.rate) : 0;
  const taxAmount = roundHalfUpDiv(BigInt(taxable) * BigInt(Math.round(taxRate)), 100n);

  return {
    lineAmounts,
    subtotal,
    discountAmount,
    taxable,
    taxRate,
    taxAmount,
    total: taxable + taxAmount,
  };
}
