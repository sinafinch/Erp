/** Inventory rules that need no database or server: kinds of transactions and their labels. */

export const TRANSACTION_TYPES = [
  { key: "in", label: "ورود (خرید)", sign: 1 as const },
  { key: "out", label: "خروج (مصرف)", sign: -1 as const },
  { key: "return", label: "برگشت به انبار", sign: 1 as const },
  { key: "adjust", label: "اصلاح موجودی", sign: 0 as const },
  { key: "reversal", label: "معکوس", sign: 0 as const },
] as const;

export type TransactionType = (typeof TRANSACTION_TYPES)[number]["key"];

/** Types a user can record by hand. «reversal» is only made by reversing a row. */
export const MANUAL_TRANSACTION_TYPES: ReadonlyArray<TransactionType> = ["in", "out", "return", "adjust"];

export function isTransactionType(value: string): value is TransactionType {
  return TRANSACTION_TYPES.some((type) => type.key === value);
}

export function isManualTransactionType(value: string): value is TransactionType {
  return MANUAL_TRANSACTION_TYPES.includes(value as TransactionType);
}

export function transactionTypeLabel(type: string): string {
  return TRANSACTION_TYPES.find((item) => item.key === type)?.label ?? type;
}

export function transactionTypeBadgeClass(type: string): string {
  switch (type) {
    case "in":
      return "badge badge-green";
    case "out":
      return "badge badge-red";
    case "return":
      return "badge badge-blue";
    case "adjust":
      return "badge badge-gray";
    case "reversal":
      return "badge badge-orange";
    default:
      return "badge badge-gray";
  }
}
