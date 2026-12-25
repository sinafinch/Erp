/** Badge classes for a sample (proof) status. */
export function proofStatusBadgeClass(status: string): string {
  switch (status) {
    case "sent":
      return "badge badge-blue";
    case "approved":
      return "badge badge-green";
    case "rejected":
      return "badge badge-red";
    default:
      return "badge badge-gray";
  }
}
