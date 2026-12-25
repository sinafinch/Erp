/** Sample (proof) approval cycle of a job. Pure rules shared by server, tests and browser. */

export const PROOF_STATUSES = [
  { key: "pending", label: "در انتظار" },
  { key: "sent", label: "فرستاده برای مشتری" },
  { key: "approved", label: "تأییدشده" },
  { key: "rejected", label: "رد‌شده" },
] as const;

export type ProofStatus = (typeof PROOF_STATUSES)[number]["key"];

export function isProofStatus(value: string): value is ProofStatus {
  return PROOF_STATUSES.some((item) => item.key === value);
}

export function proofStatusLabel(status: string): string {
  return PROOF_STATUSES.find((item) => item.key === status)?.label ?? status;
}

/** A sample can be sent from «در انتظار» or sent again after approval. */
export function canSendProof(status: string): boolean {
  return status === "pending" || status === "approved";
}

/** Only a sample that was sent to the customer can be approved or rejected. */
export function canApproveProof(status: string): boolean {
  return status === "sent";
}

export function canRejectProof(status: string): boolean {
  return status === "sent";
}
