const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days between two ISO dates (to − from). Both are calendar dates, so UTC midnight is used. */
export function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / DAY_MS);
}

/** Badge classes for a sales invoice status. */
export function invoiceStatusBadgeClass(status: string): string {
  switch (status) {
    case "issued":
      return "badge badge-blue";
    case "partially_paid":
      return "badge badge-orange";
    case "paid":
      return "badge badge-green";
    case "cancelled":
      return "badge badge-red";
    default:
      return "badge badge-gray";
  }
}

/** Badge classes for a payment status. */
export function paymentStatusBadgeClass(status: string): string {
  return status === "returned" ? "badge badge-red" : "badge badge-green";
}

const percentFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });

/** Percent with Persian digits, for example «۱۰٪» or «۹٫۵٪». */
export function formatInvoicePercent(percent: number): string {
  return `${percentFormatter.format(percent)}٪`;
}
