/** Badge classes for an attendance status. */
export function attendanceBadgeClass(status: string): string {
  switch (status) {
    case "present":
      return "badge badge-green";
    case "leave":
      return "badge badge-blue";
    case "absent":
      return "badge badge-red";
    case "off":
      return "badge badge-gray";
    case "mission":
      return "badge badge-orange";
    default:
      return "badge badge-gray";
  }
}

/** Badge classes for a leave status. */
export function leaveStatusBadgeClass(status: string): string {
  switch (status) {
    case "approved":
      return "badge badge-green";
    case "rejected":
      return "badge badge-red";
    default:
      return "badge badge-orange";
  }
}

/** Persian digits for a plain number or clock string. */
export function toFa(value: string | number): string {
  return String(value).replace(/[0-9]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

/** Inline style of a shift cell: light background from the shift color. */
export function shiftCellStyle(color: string | null): { backgroundColor: string; borderColor: string } | undefined {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return undefined;
  return { backgroundColor: `${color}22`, borderColor: color };
}
