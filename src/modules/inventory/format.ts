import { unitLabel } from "../catalog/validation";

const quantityFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });

/** Formats a stock quantity with Persian digits and up to three decimals, for example «۱٬۲۰۰». */
export function formatQuantity(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  if (Object.is(rounded, -0)) return quantityFormatter.format(0);
  return quantityFormatter.format(rounded);
}

/** Quantity with its unit, for example «۸۰ برگ». */
export function formatQuantityWithUnit(value: number, unit: string): string {
  return `${formatQuantity(value)} ${unitLabel(unit)}`;
}

/** Signed quantity of a transaction, for example «+۱۰۰» or «−۳۰». */
export function formatSignedQuantity(value: number): string {
  const text = formatQuantity(Math.abs(value));
  if (value > 0) return `+${text}`;
  if (value < 0) return `−${text}`;
  return text;
}

/** Rounds a quantity to the three decimals kept in the database. */
export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}
