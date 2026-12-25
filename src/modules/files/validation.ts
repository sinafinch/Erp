import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";

/** Pre-press files: allowed kinds, extensions, real file type detection and size rules. */

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILE_DESCRIPTION = 300;
export const MAX_PROOF_NOTE = 500;

export const FILE_KINDS = [
  { key: "final", label: "طرح نهایی" },
  { key: "customer", label: "فایل مشتری" },
  { key: "sample", label: "نمونه" },
  { key: "other", label: "سایر" },
] as const;

export type FileKind = (typeof FILE_KINDS)[number]["key"];

export function fileKindLabel(kind: string): string {
  return FILE_KINDS.find((item) => item.key === kind)?.label ?? kind;
}

export function validateFileKind(raw: string): FileKind {
  const kind = (raw ?? "").trim();
  if (!FILE_KINDS.some((item) => item.key === kind)) {
    throw new AppError("نوع فایل انتخاب‌شده معتبر نیست.");
  }
  return kind as FileKind;
}

/** Optional short description of a file version. */
export function validateFileDescription(raw: string): string | null {
  const text = (raw ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (text === "") return null;
  if (text.length > MAX_FILE_DESCRIPTION) {
    throw new AppError(`توضیح فایل حداکثر ${toPersianDigits(MAX_FILE_DESCRIPTION)} حرف است.`);
  }
  return text;
}

const sizeFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });

/** File size with Persian digits, for example «۲٫۴ مگابایت» or «۵۱۲ بایت». */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${sizeFormatter.format(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${sizeFormatter.format(bytes / 1024)} کیلوبایت`;
  return `${sizeFormatter.format(bytes / (1024 * 1024))} مگابایت`;
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toPersianDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/** Allowed extensions (lower case). TIFF and JPG also accept the short and long forms. */
const EXTENSION_RULES: Record<string, { detection: DetectedFileType[]; mime: (detected: DetectedFileType) => string }> = {
  pdf: { detection: ["pdf"], mime: () => "application/pdf" },
  ai: {
    detection: ["ai", "pdf", "eps"],
    mime: (detected) => (detected === "pdf" || detected === "ai" ? "application/pdf" : "application/postscript"),
  },
  psd: { detection: ["psd"], mime: () => "image/vnd.adobe.photoshop" },
  eps: { detection: ["eps", "ai"], mime: () => "application/postscript" },
  cdr: { detection: ["cdr"], mime: () => "application/vnd.corel-draw" },
  tif: { detection: ["tiff"], mime: () => "image/tiff" },
  tiff: { detection: ["tiff"], mime: () => "image/tiff" },
  png: { detection: ["png"], mime: () => "image/png" },
  jpg: { detection: ["jpg"], mime: () => "image/jpeg" },
  jpeg: { detection: ["jpg"], mime: () => "image/jpeg" },
  zip: { detection: ["zip"], mime: () => "application/zip" },
};

export const ALLOWED_EXTENSIONS_LABEL = "PDF، AI، PSD، EPS، CDR، TIFF، PNG، JPG، ZIP";

export type DetectedFileType = "pdf" | "ai" | "eps" | "psd" | "cdr" | "tiff" | "png" | "jpg" | "zip";

function bytesEqual(data: Uint8Array, offset: number, expected: number[]): boolean {
  if (data.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (data[offset + i] !== expected[i]) return false;
  }
  return true;
}

function asciiEqual(data: Uint8Array, offset: number, text: string): boolean {
  if (data.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (data[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function asciiAtStart(data: Uint8Array, text: string): boolean {
  return asciiEqual(data, 0, text);
}

/** True when the text appears in the first bytes of the file (limited scan). */
function containsAscii(data: Uint8Array, text: string, limit = 8192): boolean {
  const end = Math.min(data.length, limit);
  const first = text.charCodeAt(0);
  for (let i = 0; i + text.length <= end; i += 1) {
    if (data[i] === first && asciiEqual(data, i, text)) return true;
  }
  return false;
}

/**
 * Finds the real type of a file from its first bytes, not from the extension.
 * Returns null when the content is not one of the allowed print formats.
 */
export function detectFileType(data: Uint8Array): DetectedFileType | null {
  // PNG
  if (bytesEqual(data, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  // JPEG
  if (bytesEqual(data, 0, [0xff, 0xd8, 0xff])) return "jpg";
  // PSD (8BPS)
  if (asciiAtStart(data, "8BPS")) return "psd";
  // TIFF: little endian (II*\0) or big endian (MM\0*)
  if (bytesEqual(data, 0, [0x49, 0x49, 0x2a, 0x00]) || bytesEqual(data, 0, [0x4d, 0x4d, 0x00, 0x2a])) {
    return "tiff";
  }
  // ZIP (normal, empty archive, spanned)
  if (
    bytesEqual(data, 0, [0x50, 0x4b, 0x03, 0x04]) ||
    bytesEqual(data, 0, [0x50, 0x4b, 0x05, 0x06]) ||
    bytesEqual(data, 0, [0x50, 0x4b, 0x07, 0x08])
  ) {
    return "zip";
  }
  // CorelDRAW: RIFF container with a CDR form type
  if (asciiAtStart(data, "RIFF") && asciiEqual(data, 8, "CDR")) return "cdr";
  // PDF family. Illustrator files saved with PDF compatibility also start with %PDF-.
  if (asciiAtStart(data, "%PDF-")) {
    if (containsAscii(data, "Illustrator") || containsAscii(data, "AIPrivateData")) return "ai";
    return "pdf";
  }
  // PostScript family (EPS / old Illustrator files)
  if (asciiAtStart(data, "%!PS")) {
    if (containsAscii(data, "Adobe Illustrator")) return "ai";
    return "eps";
  }
  // Binary EPS header (0xC5D0D3C6)
  if (bytesEqual(data, 0, [0xc5, 0xd0, 0xd3, 0xc6])) {
    if (containsAscii(data, "Illustrator")) return "ai";
    return "eps";
  }
  return null;
}

/** Keeps only the file name, removes paths and control characters. */
export function sanitizeFileName(raw: string): string {
  const base = (raw ?? "")
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (base === "" || base === "." || base === "..") {
    throw new AppError("نام فایل معتبر نیست.");
  }
  if (base.length > 255) {
    const dot = base.lastIndexOf(".");
    const ext = dot > 0 ? base.slice(dot) : "";
    const stem = dot > 0 ? base.slice(0, dot) : base;
    return `${stem.slice(0, Math.max(1, 255 - ext.length))}${ext}`;
  }
  return base;
}

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export type ValidatedFile = {
  name: string;
  extension: string;
  detectedType: DetectedFileType;
  mimeType: string;
  size: number;
};

/**
 * Validates a file by extension, declared size and real content (magic bytes).
 * Throws AppError with a Persian message when the file is not accepted.
 */
export function validateFileContent(input: {
  fileName: string;
  size: number;
  buffer: Uint8Array;
}): ValidatedFile {
  const name = sanitizeFileName(input.fileName);
  const extension = fileExtension(name);
  const rule = EXTENSION_RULES[extension];
  if (!rule) {
    throw new AppError(
      `پسوند فایل ${extension ? `«.${extension}»` : "این فایل"} مجاز نیست. فایل‌های مجاز: ${ALLOWED_EXTENSIONS_LABEL}.`,
    );
  }

  const actualSize = input.buffer.length;
  const declaredSize = Math.max(Math.trunc(input.size) || 0, actualSize);
  if (declaredSize === 0) throw new AppError("فایل خالی است.");
  if (declaredSize > MAX_FILE_BYTES) {
    throw new AppError(
      `حجم فایل (${formatFileSize(declaredSize)}) بیشتر از سقف ۵۰ مگابایت است.`,
    );
  }

  const detected = detectFileType(input.buffer);
  if (!detected || !rule.detection.includes(detected)) {
    throw new AppError(
      `محتوای فایل با پسوند «.${extension}» نمی‌خواند. فایل سالم را با پسوند درست انتخاب کنید.`,
    );
  }

  return {
    name,
    extension,
    detectedType: detected,
    mimeType: rule.mime(detected),
    size: actualSize,
  };
}

/** Validates an optional proof note or the required rejection note. */
export function validateProofNote(raw: string, options: { required?: boolean; label?: string } = {}): string | null {
  const label = options.label ?? "یادداشت";
  const text = (raw ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (text === "") {
    if (options.required) throw new AppError(`${label} را بنویسید.`);
    return null;
  }
  if (text.length > MAX_PROOF_NOTE) {
    throw new AppError(`${label} حداکثر ${toPersianDigits(MAX_PROOF_NOTE)} حرف است.`);
  }
  return text;
}

/** Size limit text with Latin digits for the UI hint: «۵۰ مگابایت». */
export function maxFileSizeLabel(): string {
  return formatFileSize(MAX_FILE_BYTES);
}
