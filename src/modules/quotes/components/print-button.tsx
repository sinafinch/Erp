"use client";

/** Opens the browser print dialog (print or save as PDF). */
export function PrintButton() {
  return (
    <button type="button" className="btn btn-primary no-print" onClick={() => window.print()}>
      چاپ / ذخیره PDF
    </button>
  );
}
