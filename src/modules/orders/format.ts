import { formatNumber } from "../catalog/format";
import { printSpecSummary, type PrintSpecLine } from "../quotes/format";

/** Badge classes for a job status. */
export function jobStatusBadgeClass(status: string): string {
  switch (status) {
    case "ready_print":
      return "badge badge-blue";
    case "printing":
      return "badge badge-warning";
    case "postpress":
      return "badge badge-purple";
    case "ready_delivery":
      return "badge badge-blue";
    case "delivered":
      return "badge badge-green";
    case "cancelled":
      return "badge badge-red";
    default:
      return "badge badge-gray";
  }
}

/** Badge classes for an order status. */
export function orderStatusBadgeClass(status: string): string {
  switch (status) {
    case "ready_print":
      return "badge badge-blue";
    case "in_production":
      return "badge badge-warning";
    case "ready_delivery":
      return "badge badge-blue";
    case "delivered":
      return "badge badge-green";
    case "cancelled":
      return "badge badge-red";
    default:
      return "badge badge-gray";
  }
}

/** Sheets or run size with Persian digits, or a dash when it is not set. */
export function formatRunSize(runSize: number | null): string {
  return runSize === null ? "—" : formatNumber(runSize);
}

/** One-line summary of the print specifications of a job. */
export function jobSpecSummary(job: PrintSpecLine): string {
  return printSpecSummary(job);
}
