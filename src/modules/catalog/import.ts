import { eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { parseCsv } from "../../lib/csv";
import { AppError } from "../auth/errors";
import { catalogCategories, catalogItems, priceLists } from "./schema";
import * as service from "./service";
import {
  CATALOG_UNITS,
  validateItemInput,
  validatePrice,
  type CategoryKind,
  type ItemInputRaw,
  type UnitKey,
} from "./validation";

export type Actor = { id: string; fullName: string };

export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export type ImportAction = "create" | "update" | "error";

export type ItemImportRow = {
  line: number;
  code: string;
  name: string;
  category: string;
  unit: string;
  basePrice: string;
  action: ImportAction;
  messages: string[];
};

export type ItemImportPreview = {
  rows: ItemImportRow[];
  totalRows: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
};

export type ImportSummary = {
  created: number;
  updated: number;
  failed: number;
  errors: Array<{ line: number; message: string }>;
  /** Number of rows whose price/fields did not change (updates only). */
  unchanged: number;
};

function normHeader(value: string): string {
  return value.replace(/\uFEFF/g, "").replace(/\s+/g, " ").trim();
}

type CsvTable = { headers: Map<string, number>; rows: Array<{ line: number; cells: string[] }> };

function readTable(csvText: string): CsvTable {
  if (typeof csvText !== "string" || csvText.trim() === "") {
    throw new AppError("فایل CSV خالی است.");
  }
  if (Buffer.byteLength(csvText, "utf8") > MAX_IMPORT_BYTES) {
    throw new AppError("حجم فایل حداکثر ۲ مگابایت است.");
  }
  const raw = parseCsv(csvText);
  if (raw.length === 0) throw new AppError("فایل CSV خالی است.");
  const headers = new Map<string, number>();
  raw[0].forEach((cell, index) => headers.set(normHeader(cell), index));
  const rows: Array<{ line: number; cells: string[] }> = [];
  for (let index = 1; index < raw.length; index += 1) {
    const cells = raw[index];
    if (cells.every((cell) => cell.trim() === "")) continue;
    rows.push({ line: index + 1, cells });
  }
  if (rows.length === 0) throw new AppError("فایل CSV سطر داده ندارد.");
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new AppError(`در هر ایمپورت حداکثر ${MAX_IMPORT_ROWS} سطر می‌شود آورد.`);
  }
  return { headers, rows };
}

function cellValue(table: CsvTable, cells: string[], header: string): string {
  const index = table.headers.get(header);
  if (index === undefined) return "";
  return (cells[index] ?? "").trim();
}

function requireHeaders(table: CsvTable, headers: string[]): void {
  const missing = headers.filter((header) => !table.headers.has(header));
  if (missing.length > 0) {
    throw new AppError(`ستون «${missing[0]}» در فایل نیست. فایل را با همان قالب خروجی CSV بسازید.`);
  }
}

const UNIT_BY_TEXT = new Map<string, UnitKey>();
for (const unit of CATALOG_UNITS) {
  UNIT_BY_TEXT.set(unit.label, unit.key);
  UNIT_BY_TEXT.set(unit.key, unit.key);
}

function parseActiveFlag(raw: string, whenEmpty: boolean): boolean {
  const value = raw.trim().toLowerCase();
  if (value === "") return whenEmpty;
  if (["فعال", "بله", "true", "1", "yes"].includes(value)) return true;
  if (["غیرفعال", "غیر فعال", "خیر", "false", "0", "no"].includes(value)) return false;
  throw new AppError("مقدار «وضعیت» باید «فعال» یا «غیرفعال» باشد.");
}

function parseBooleanFlag(raw: string, label: string, whenEmpty: boolean): boolean {
  const value = raw.trim().toLowerCase();
  if (value === "") return whenEmpty;
  if (["دارد", "بله", "آره", "اره", "true", "1", "yes"].includes(value)) return true;
  if (["ندارد", "خیر", "نه", "false", "0", "no"].includes(value)) return false;
  throw new AppError(`مقدار «${label}» باید «دارد» یا «ندارد» باشد.`);
}

type PlannedItemRow = {
  line: number;
  preview: ItemImportRow;
  raw?: ItemInputRaw;
  itemId?: string;
};

async function planItemsImport(db: Db, csvText: string): Promise<PlannedItemRow[]> {
  const table = readTable(csvText);
  requireHeaders(table, ["کد", "نام", "دسته‌بندی", "واحد", "قیمت پایه"]);

  const categories = await db
    .select({ id: catalogCategories.id, name: catalogCategories.name, kind: catalogCategories.kind })
    .from(catalogCategories);
  const categoryByName = new Map(categories.map((category) => [category.name.trim(), category]));
  const existingItems = await db
    .select({ id: catalogItems.id, code: catalogItems.code })
    .from(catalogItems);
  const itemByCode = new Map(existingItems.map((item) => [item.code.toUpperCase(), item.id]));

  const seenCodes = new Set<string>();
  const planned: PlannedItemRow[] = [];

  for (const row of table.rows) {
    const code = cellValue(table, row.cells, "کد").toUpperCase();
    const name = cellValue(table, row.cells, "نام");
    const categoryName = cellValue(table, row.cells, "دسته‌بندی");
    const unitText = cellValue(table, row.cells, "واحد");
    const basePrice = cellValue(table, row.cells, "قیمت پایه");
    const preview: ItemImportRow = {
      line: row.line,
      code,
      name,
      category: categoryName,
      unit: unitText,
      basePrice,
      action: "create",
      messages: [],
    };

    try {
      if (code !== "") {
        if (seenCodes.has(code)) throw new AppError("این کد در همین فایل دوباره آمده است.");
        seenCodes.add(code);
      }
      const category = categoryByName.get(categoryName);
      if (!category) throw new AppError(`دسته‌بندی «${categoryName}» پیدا نشد. اول آن را در کالاها بسازید.`);
      const unit = UNIT_BY_TEXT.get(unitText);
      if (!unit) throw new AppError(`واحد «${unitText}» شناخته نشد. واحدها: ${CATALOG_UNITS.map((u) => u.label).join("، ")}`);

      const trackInventory = parseBooleanFlag(
        cellValue(table, row.cells, "انبارداری"),
        "انبارداری",
        false,
      );
      const isActive = parseActiveFlag(cellValue(table, row.cells, "وضعیت"), true);
      const raw: ItemInputRaw = {
        code,
        name,
        categoryId: category.id,
        unit,
        basePrice,
        description: cellValue(table, row.cells, "توضیحات"),
        paperType: cellValue(table, row.cells, "نوع کاغذ"),
        grammage: cellValue(table, row.cells, "گراماژ"),
        paperSize: cellValue(table, row.cells, "ابعاد"),
        workType: cellValue(table, row.cells, "نوع کار"),
        trackInventory,
        minStock: trackInventory ? cellValue(table, row.cells, "حداقل موجودی") : "",
        isActive,
      };
      validateItemInput(raw, category.kind as CategoryKind);

      const existingId = code !== "" ? itemByCode.get(code) : undefined;
      preview.action = existingId ? "update" : "create";
      if (existingId) {
        preview.messages.push("کد تکراری است؛ کالای موجود به‌روز می‌شود.");
      }
      planned.push({ line: row.line, preview, raw, itemId: existingId });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      preview.action = "error";
      preview.messages = [error.message];
      planned.push({ line: row.line, preview });
    }
  }

  return planned;
}

/** Preview of an items CSV import; nothing is saved. */
export async function previewItemsImport(db: Db, csvText: string): Promise<ItemImportPreview> {
  const planned = await planItemsImport(db, csvText);
  const rows = planned.map((row) => row.preview);
  return {
    rows,
    totalRows: rows.length,
    createCount: rows.filter((row) => row.action === "create").length,
    updateCount: rows.filter((row) => row.action === "update").length,
    errorCount: rows.filter((row) => row.action === "error").length,
  };
}

/** Applies an items CSV import row by row. Invalid rows are skipped and reported. */
export async function commitItemsImport(
  db: Db,
  actor: Actor,
  csvText: string,
): Promise<ImportSummary> {
  const planned = await planItemsImport(db, csvText);
  const summary: ImportSummary = { created: 0, updated: 0, failed: 0, errors: [], unchanged: 0 };

  for (const row of planned) {
    if (row.preview.action === "error" || !row.raw) {
      summary.failed += 1;
      summary.errors.push({ line: row.line, message: row.preview.messages[0] ?? "سطر معتبر نیست." });
      continue;
    }
    try {
      if (row.itemId) {
        const result = await service.updateItem(db, actor, row.itemId, row.raw);
        if (result.changes.length === 0) summary.unchanged += 1;
        else summary.updated += 1;
      } else {
        await service.createItem(db, actor, row.raw);
        summary.created += 1;
      }
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      summary.failed += 1;
      summary.errors.push({ line: row.line, message: error.message });
    }
  }
  return summary;
}

// ---------- price list import ----------

export type PriceImportRow = {
  line: number;
  code: string;
  name: string;
  price: string;
  action: ImportAction;
  messages: string[];
};

export type PriceImportPreview = {
  listName: string;
  rows: PriceImportRow[];
  totalRows: number;
  validCount: number;
  errorCount: number;
};

type PlannedPriceRow = {
  line: number;
  preview: PriceImportRow;
  itemId?: string;
  price?: number;
};

async function planPricesImport(
  db: Db,
  priceListId: string,
  csvText: string,
): Promise<{ listName: string; rows: PlannedPriceRow[] }> {
  const [list] = await db
    .select({ id: priceLists.id, name: priceLists.name, isDefault: priceLists.isDefault })
    .from(priceLists)
    .where(eq(priceLists.id, priceListId))
    .limit(1);
  if (!list) throw new AppError("لیست قیمت پیدا نشد.");
  if (list.isDefault) {
    throw new AppError(
      "قیمت پایه کالاها همان لیست اصلی است. برای تغییر قیمت پایه از «ایمپورت کالاها» استفاده کنید؛ این بخش برای لیست‌های قیمت دیگر است.",
    );
  }

  const table = readTable(csvText);
  const priceHeader = table.headers.has("قیمت این لیست") ? "قیمت این لیست" : "قیمت";
  requireHeaders(table, ["کد", priceHeader]);

  const items = await db
    .select({ id: catalogItems.id, code: catalogItems.code, name: catalogItems.name })
    .from(catalogItems);
  const itemByCode = new Map(items.map((item) => [item.code.toUpperCase(), item]));
  const seenCodes = new Set<string>();
  const rows: PlannedPriceRow[] = [];

  for (const row of table.rows) {
    const code = cellValue(table, row.cells, "کد").toUpperCase();
    const item = itemByCode.get(code);
    const priceText = cellValue(table, row.cells, priceHeader);
    const preview: PriceImportRow = {
      line: row.line,
      code,
      name: item?.name ?? "",
      price: priceText,
      action: "update",
      messages: [],
    };
    try {
      if (code === "") throw new AppError("کد کالا خالی است.");
      if (seenCodes.has(code)) throw new AppError("این کد در همین فایل دوباره آمده است.");
      seenCodes.add(code);
      if (!item) throw new AppError(`کالایی با کد «${code}» پیدا نشد.`);
      const price = validatePrice(priceText, "قیمت");
      rows.push({ line: row.line, preview, itemId: item.id, price });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      preview.action = "error";
      preview.messages = [error.message];
      rows.push({ line: row.line, preview });
    }
  }
  return { listName: list.name, rows };
}

/** Preview of a price list CSV import; nothing is saved. */
export async function previewPricesImport(
  db: Db,
  priceListId: string,
  csvText: string,
): Promise<PriceImportPreview> {
  const { listName, rows } = await planPricesImport(db, priceListId, csvText);
  const previewRows = rows.map((row) => row.preview);
  return {
    listName,
    rows: previewRows,
    totalRows: previewRows.length,
    validCount: previewRows.filter((row) => row.action !== "error").length,
    errorCount: previewRows.filter((row) => row.action === "error").length,
  };
}

/** Applies a price list CSV import. Invalid rows are skipped and reported. */
export async function commitPricesImport(
  db: Db,
  actor: Actor,
  priceListId: string,
  csvText: string,
): Promise<ImportSummary> {
  const { rows } = await planPricesImport(db, priceListId, csvText);
  const summary: ImportSummary = { created: 0, updated: 0, failed: 0, errors: [], unchanged: 0 };
  for (const row of rows) {
    if (row.preview.action === "error" || !row.itemId || row.price === undefined) {
      summary.failed += 1;
      summary.errors.push({ line: row.line, message: row.preview.messages[0] ?? "سطر معتبر نیست." });
      continue;
    }
    try {
      const result = await service.setPriceListItem(db, actor, priceListId, row.itemId, row.price);
      if (result.changed) summary.updated += 1;
      else summary.unchanged += 1;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      summary.failed += 1;
      summary.errors.push({ line: row.line, message: error.message });
    }
  }
  return summary;
}

/** Text of the item export header, for hints on the import page. */
export const ITEMS_IMPORT_HEADERS = [
  "کد",
  "نام",
  "دسته‌بندی",
  "نوع دسته",
  "واحد",
  "قیمت پایه",
  "نوع کاغذ",
  "گراماژ",
  "ابعاد",
  "نوع کار",
  "انبارداری",
  "حداقل موجودی",
  "وضعیت",
  "توضیحات",
].join(", ");

/** Text of the price list export header, for hints on the import page. */
export const PRICES_IMPORT_HEADERS = [
  "کد",
  "نام",
  "دسته‌بندی",
  "واحد",
  "لیست قیمت",
  "قیمت پایه",
  "قیمت این لیست",
  "قیمت نهایی",
  "واحد پول",
  "وضعیت",
].join(", ");
