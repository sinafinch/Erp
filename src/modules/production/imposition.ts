import { DEFAULT_PAPER_WASTE_PERCENT, parseSizeCm } from "./schedule";

/**
 * Paper imposition calculator (ماشین‌حساب چیدمان کاغذ): how many pieces fit on
 * one sheet, how many sheets are needed with waste, and which sheet sizes match.
 */

export type ImpositionInput = {
  sheetSize: string;
  pieceSize: string;
  quantity: number;
  wastePercent?: number;
};

export type ImpositionResult = {
  sheet: { w: number; h: number } | null;
  piece: { w: number; h: number } | null;
  /** Pieces of the piece size on one sheet (rotation allowed, at least 1). */
  piecesPerSheet: number;
  /** Sheets for the quantity without waste. */
  baseSheets: number;
  wasteSheets: number;
  sheetsNeeded: number;
  /** Pieces all needed sheets can hold. */
  totalCapacity: number;
  wastePercent: number;
  /** True when a size could not be read and one piece per sheet was assumed. */
  estimated: boolean;
};

/** Clamps waste percent to 0..100; empty or invalid gives the default (5%). */
export function normalizeWastePercent(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return DEFAULT_PAPER_WASTE_PERCENT;
  }
  return Math.min(100, Math.max(0, value));
}

export function calculateImposition(input: ImpositionInput): ImpositionResult {
  const sheet = parseSizeCm(input.sheetSize);
  const piece = parseSizeCm(input.pieceSize);
  const quantity =
    Number.isFinite(input.quantity) && input.quantity > 0 ? Math.ceil(input.quantity) : 0;
  const wastePercent = normalizeWastePercent(input.wastePercent);

  let piecesPerSheet = 1;
  if (sheet && piece) {
    const straight = Math.floor(sheet.w / piece.w) * Math.floor(sheet.h / piece.h);
    const rotated = Math.floor(sheet.w / piece.h) * Math.floor(sheet.h / piece.w);
    piecesPerSheet = Math.max(1, straight, rotated);
  }

  const baseSheets = quantity > 0 ? Math.ceil(quantity / piecesPerSheet) : 0;
  const sheetsNeeded = Math.ceil(baseSheets * (1 + wastePercent / 100));
  return {
    sheet,
    piece,
    piecesPerSheet,
    baseSheets,
    wasteSheets: Math.max(0, sheetsNeeded - baseSheets),
    sheetsNeeded,
    totalCapacity: sheetsNeeded * piecesPerSheet,
    wastePercent,
    estimated: !sheet || !piece,
  };
}

/** True when two size texts describe the same sheet (regardless of order and separator). */
export function sameSheetSize(a: string | null | undefined, b: string | null | undefined): boolean {
  const first = parseSizeCm(a);
  const second = parseSizeCm(b);
  if (!first || !second) return false;
  const near = (x: number, y: number) => Math.abs(x - y) <= 0.01;
  return (
    (near(first.w, second.w) && near(first.h, second.h)) ||
    (near(first.w, second.h) && near(first.h, second.w))
  );
}
