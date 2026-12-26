/** Badge classes for a purchase invoice status. */
export function purchaseStatusBadgeClass(status: string): string {
  switch (status) {
    case "ordered":
      return "badge badge-orange";
    case "received":
      return "badge badge-green";
    case "cancelled":
      return "badge badge-red";
    default:
      return "badge badge-gray";
  }
}

const percentFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });

/** Percent with Persian digits, for example «۱۰٪» or «۹٫۵٪». */
export function formatPurchasePercent(percent: number): string {
  return `${percentFormatter.format(percent)}٪`;
}
