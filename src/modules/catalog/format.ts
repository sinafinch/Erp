const numberFormatter = new Intl.NumberFormat("fa-IR");

/** Formats a number with Persian digits and thousands separators. */
export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

/** Formats a price with the currency label, for example «۱٬۵۰۰ تومان». */
export function formatPrice(amount: number, currencyLabel: string): string {
  return `${formatNumber(amount)} ${currencyLabel}`;
}

/**
 * One-line description of a price history entry: first price, change, or removal.
 * A missing new price means the list price was removed and the base price applies again.
 */
export function describePriceChange(
  entry: { oldPrice: number | null; newPrice: number | null },
  currencyLabel: string,
): string {
  const { oldPrice, newPrice } = entry;
  if (newPrice === null && oldPrice !== null) {
    return `قیمت لیستی حذف شد (قیمت قبلی: ${formatPrice(oldPrice, currencyLabel)}). قیمت پایه اعمال می‌شود.`;
  }
  if (oldPrice === null && newPrice !== null) {
    return `قیمت اولیه ثبت شد: ${formatPrice(newPrice, currencyLabel)}`;
  }
  if (oldPrice !== null && newPrice !== null) {
    return `از ${formatPrice(oldPrice, currencyLabel)} به ${formatPrice(newPrice, currencyLabel)}`;
  }
  return "—";
}

/** Short summary of the extra fields of an item, for tables and headers. */
export function itemAttributeSummary(item: {
  paperType: string | null;
  grammage: number | null;
  paperSize: string | null;
  workType: string | null;
}): string {
  const parts: string[] = [];
  if (item.paperType) parts.push(item.paperType);
  if (item.grammage) parts.push(`${formatNumber(item.grammage)} گرم`);
  if (item.paperSize) parts.push(item.paperSize);
  if (item.workType) parts.push(item.workType);
  return parts.join(" · ");
}
