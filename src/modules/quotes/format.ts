import { toPersianDigits } from "@/lib/format";
import { formatNumber } from "../catalog/format";
import { colorModeLabel } from "./validation";

/** Badge classes for a quote status. */
export function quoteStatusBadgeClass(status: string): string {
  switch (status) {
    case "sent":
      return "badge badge-blue";
    case "approved":
      return "badge badge-green";
    case "rejected":
      return "badge badge-red";
    case "expired":
      return "badge badge-warning";
    case "converted":
      return "badge badge-blue";
    default:
      return "badge badge-gray";
  }
}

const quantityFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });

/** Quantity with Persian digits and up to three decimals, for example «۲٫۵». */
export function formatQuantity(quantity: number): string {
  return quantityFormatter.format(quantity);
}

/** Percent with Persian digits, for example «۵٪». */
export function formatPercent(percent: number): string {
  return `${formatNumber(percent)}٪`;
}

export type PrintSpecLine = {
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: string | null;
  colorCount: number | null;
  postPress: string | null;
};

/**
 * One-line summary of the print specifications of a line, used on the quote
 * detail page and on the printed quote. Returns "" when no field is set.
 */
export function printSpecSummary(line: PrintSpecLine): string {
  const parts: string[] = [];

  if (line.printSize) parts.push(`ابعاد: ${line.printSize}`);

  if (line.paperType || line.grammage) {
    const paper = [line.paperType, line.grammage ? `${toPersianDigits(line.grammage)} گرم` : null]
      .filter(Boolean)
      .join(" ");
    parts.push(`کاغذ: ${paper}`);
  }

  const colorMode = colorModeLabel(line.colorMode);
  if (colorMode || line.colorCount) {
    const color = [colorMode, line.colorCount ? `${toPersianDigits(line.colorCount)} رنگ` : null]
      .filter(Boolean)
      .join(" ");
    parts.push(`رنگ: ${color}`);
  }

  if (line.postPress) parts.push(`پس از چاپ: ${line.postPress}`);

  return parts.join(" · ");
}
