/**
 * Sales invoice pricing. Pure (no server imports) so the invoice form shows live
 * amounts with the same formula that the server uses when it saves.
 *
 * Line amount = quantity × unit price × (1 − line discount%)
 * Rounded half-up to a whole currency unit.
 * Totals: subtotal → invoice discount (amount) → tax → final total.
 */

export type InvoiceLineInput = {
  quantity: number;
  unitPrice: number;
  discountPercent: number;
};

export type InvoiceTotalsInput = {
  lines: InvoiceLineInput[];
  discountAmount: number;
  /** Tax percent, for example 10 or 9.5. */
  taxRate: number;
};

export type InvoiceTotals = {
  lineAmounts: number[];
  subtotal: number;
  discountAmount: number;
  taxable: number;
  taxRate: number;
  taxAmount: number;
  total: number;
};

const FULL_BP = 10_000n; // 100 percent in basis points
const QUANTITY_SCALE = 1_000n;

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function cleanNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function percentToBp(percent: number): bigint {
  return BigInt(Math.round(clampPercent(percent) * 100));
}

function roundHalfUpDiv(numerator: bigint, denominator: bigint): number {
  if (numerator < 0n || denominator <= 0n) {
    throw new Error("roundHalfUpDiv needs non-negative values.");
  }
  return Number((numerator + denominator / 2n) / denominator);
}

/** Amount of one invoice line, rounded half-up to a whole currency unit. */
export function computeInvoiceLineAmount(line: InvoiceLineInput): number {
  const quantityMilli = BigInt(Math.round(cleanNonNegative(line.quantity) * 1000));
  const unitPrice = BigInt(Math.round(cleanNonNegative(line.unitPrice)));
  const discountBp = percentToBp(line.discountPercent);
  const numerator = quantityMilli * unitPrice * (FULL_BP - discountBp);
  const denominator = QUANTITY_SCALE * FULL_BP;
  return roundHalfUpDiv(numerator, denominator);
}

/** Computes line amounts and invoice totals. */
export function computeInvoiceTotals(input: InvoiceTotalsInput): InvoiceTotals {
  const lineAmounts = input.lines.map(computeInvoiceLineAmount);
  const subtotal = lineAmounts.reduce((sum, amount) => sum + amount, 0);
  // Never discount more than the subtotal; the service rejects it before saving.
  const discountAmount = Math.min(Math.round(cleanNonNegative(input.discountAmount)), subtotal);
  const taxable = subtotal - discountAmount;
  const taxRate = clampPercent(input.taxRate);
  const taxAmount = roundHalfUpDiv(BigInt(taxable) * percentToBp(taxRate), FULL_BP);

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
