/**
 * Order and job status rules. Pure functions only: the server, the tests and the
 * browser components all use this file.
 *
 * The order status is derived from the job statuses, not set by hand.
 * The only manual order status is «cancelled».
 */

export const JOB_STATUSES = [
  { key: "pending", label: "در انتظار" },
  { key: "ready_print", label: "آماده‌ی چاپ" },
  { key: "printing", label: "در حال چاپ" },
  { key: "postpress", label: "خدمات پس از چاپ" },
  { key: "ready_delivery", label: "آماده‌ی تحویل" },
  { key: "delivered", label: "تحویل‌شده" },
  { key: "cancelled", label: "لغو‌شده" },
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number]["key"];

export function isJobStatus(value: string): value is JobStatus {
  return JOB_STATUSES.some((item) => item.key === value);
}

export function jobStatusLabel(status: string): string {
  return JOB_STATUSES.find((item) => item.key === status)?.label ?? status;
}

/** Which job status changes are allowed from each status. */
export const JOB_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  pending: ["ready_print", "cancelled"],
  ready_print: ["printing", "pending", "cancelled"],
  printing: ["postpress", "ready_delivery", "ready_print", "cancelled"],
  postpress: ["ready_delivery", "printing", "cancelled"],
  ready_delivery: ["delivered", "postpress", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function allowedJobTransitions(from: string): JobStatus[] {
  if (!isJobStatus(from)) return [];
  return JOB_TRANSITIONS[from];
}

export function canChangeJobStatus(from: string, to: string): boolean {
  if (!isJobStatus(from) || !isJobStatus(to)) return false;
  return JOB_TRANSITIONS[from].includes(to);
}

export const ORDER_STATUSES = [
  { key: "pending", label: "در انتظار" },
  { key: "ready_print", label: "آماده‌ی چاپ" },
  { key: "in_production", label: "در حال تولید" },
  { key: "ready_delivery", label: "آماده‌ی تحویل" },
  { key: "delivered", label: "تحویل‌شده" },
  { key: "cancelled", label: "لغو‌شده" },
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number]["key"];

export function isOrderStatus(value: string): value is OrderStatus {
  return ORDER_STATUSES.some((item) => item.key === value);
}

export function orderStatusLabel(status: string): string {
  return ORDER_STATUSES.find((item) => item.key === status)?.label ?? status;
}

/** Job statuses that count as work in progress for the dashboard. */
export const IN_PROGRESS_JOB_STATUSES: JobStatus[] = [
  "ready_print",
  "printing",
  "postpress",
  "ready_delivery",
];

/**
 * Derives the order status from the statuses of its jobs:
 * - manual cancel always wins;
 * - when every active (non-cancelled) job is delivered → delivered;
 * - when every job is cancelled (or there are no jobs) → cancelled;
 * - otherwise the most advanced unfinished stage wins:
 *   printing/postpress → in production, ready_delivery → ready for delivery,
 *   ready_print → ready to print, else pending.
 * Delivered jobs do not hold the order back.
 */
export function deriveOrderStatus(
  jobStatuses: readonly string[],
  cancelledManually: boolean,
): OrderStatus {
  if (cancelledManually) return "cancelled";

  const active = jobStatuses.filter((status) => status !== "cancelled");
  if (active.length === 0) return "cancelled";

  const remaining = active.filter((status) => status !== "delivered");
  if (remaining.length === 0) return "delivered";

  if (remaining.some((status) => status === "printing" || status === "postpress")) {
    return "in_production";
  }
  if (remaining.includes("ready_delivery")) return "ready_delivery";
  if (remaining.includes("ready_print")) return "ready_print";
  return "pending";
}

/**
 * An order is overdue when its agreed delivery date has passed and it is not
 * delivered or cancelled yet. Dates are ISO strings (YYYY-MM-DD), so text
 * comparison is enough.
 */
export function isOverdue(
  order: { deliveryDate: string; status: string },
  today: string,
): boolean {
  return order.deliveryDate < today && order.status !== "delivered" && order.status !== "cancelled";
}
