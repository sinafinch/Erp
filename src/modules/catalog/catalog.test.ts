import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { AppError } from "@/modules/auth/errors";
import { hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { getRoleByKey, listUsers } from "@/modules/auth/service";
import * as importSvc from "@/modules/catalog/import";
import * as svc from "@/modules/catalog/service";
import type { Actor } from "@/modules/catalog/service";
import {
  CATALOG_UNITS,
  parsePriceInput,
  validateCategoryInput,
  validateItemInput,
  validatePrice,
  validatePriceListInput,
  unitLabel,
} from "@/modules/catalog/validation";
import { getCurrency } from "@/modules/settings/service";
import { parseCsv, toCsv } from "@/lib/csv";

let handle: DbHandle;
let db: Db;
let admin: Actor;

const ADMIN_EMAIL = "admin@test.local";

async function expectAppError(promise: Promise<unknown>, messagePart?: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    if (messagePart) expect((error as Error).message).toContain(messagePart);
    return;
  }
  throw new Error("Expected an AppError, but the call succeeded.");
}

async function categoryIdByName(name: string): Promise<string> {
  const category = (await svc.listCategories(db)).find((item) => item.name === name);
  if (!category) throw new Error(`Category ${name} not found`);
  return category.id;
}

async function priceListIdByName(name: string): Promise<string> {
  const list = (await svc.listPriceLists(db)).find((item) => item.name === name);
  if (!list) throw new Error(`Price list ${name} not found`);
  return list.id;
}

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, {
    adminName: "مدیر آزمایشی",
    adminEmail: ADMIN_EMAIL,
    adminPassword: "Admin@12345",
  });
  const users = await listUsers(db);
  const adminUser = users.find((user) => user.email === ADMIN_EMAIL)!;
  admin = { id: adminUser.id, fullName: adminUser.fullName };
});

afterAll(async () => {
  await handle.close();
});

describe("validation", () => {
  it("parses prices with Persian digits and separators", () => {
    expect(parsePriceInput("۱۲٬۵۰۰")).toBe(12500);
    expect(parsePriceInput("12,500")).toBe(12500);
    expect(parsePriceInput(" 90000 ")).toBe(90000);
    expect(parsePriceInput("0")).toBe(0);
    expect(parsePriceInput("")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
    expect(parsePriceInput("-5")).toBeNull();
    expect(parsePriceInput("12.5")).toBeNull();
  });

  it("validates a price with Persian error messages", () => {
    expect(validatePrice("۲۵۰۰۰", "قیمت پایه")).toBe(25000);
    expect(() => validatePrice("", "قیمت پایه")).toThrow("قیمت پایه را وارد کنید");
    expect(() => validatePrice("منفی", "قیمت")).toThrow("عدد صحیح");
  });

  it("lists the units and their labels", () => {
    expect(CATALOG_UNITS.map((unit) => unit.key)).toEqual([
      "sheet",
      "piece",
      "sqm",
      "kg",
      "roll",
    ]);
    expect(unitLabel("sheet")).toBe("برگ");
    expect(unitLabel("sqm")).toBe("متر مربع");
    expect(unitLabel("roll")).toBe("رول");
  });

  it("validates a general item and normalizes the code", () => {
    const data = validateItemInput(
      {
        name: "  کارت ویزیت  لمینت ",
        categoryId: " cat-1 ",
        unit: "piece",
        basePrice: "۵۰,۰۰۰",
        code: " bc-001 ",
        paperType: "تحریر",
        workType: "سلفون",
        isActive: true,
      },
      "general",
    );
    expect(data.name).toBe("کارت ویزیت لمینت");
    expect(data.basePrice).toBe(50000);
    expect(data.code).toBe("BC-001");
    expect(data.description).toBeNull();
    // General categories keep no paper or post-press fields.
    expect(data.paperType).toBeNull();
    expect(data.grammage).toBeNull();
    expect(data.workType).toBeNull();
  });

  it("keeps paper fields only for paper categories", () => {
    const data = validateItemInput(
      {
        name: "کاغذ تحریر ۸۰ گرم",
        categoryId: "cat-paper",
        unit: "sheet",
        basePrice: "1200",
        paperType: " تحریر ",
        grammage: "۸۰",
        paperSize: "۷۰×۱۰۰",
        workType: "سلفون",
        isActive: true,
      },
      "paper",
    );
    expect(data.paperType).toBe("تحریر");
    expect(data.grammage).toBe(80);
    expect(data.paperSize).toBe("70×100");
    expect(data.workType).toBeNull();

    expect(() =>
      validateItemInput(
        { name: "کاغذ", categoryId: "c", unit: "sheet", basePrice: "1000", grammage: "5" },
        "paper",
      ),
    ).toThrow("گراماژ");
    expect(() =>
      validateItemInput(
        { name: "کاغذ", categoryId: "c", unit: "sheet", basePrice: "1000", grammage: "زیاد" },
        "paper",
      ),
    ).toThrow("گراماژ");
  });

  it("keeps the work type only for post-press categories", () => {
    const data = validateItemInput(
      {
        name: "سلفون مات",
        categoryId: "cat-post",
        unit: "sqm",
        basePrice: "35000",
        workType: " سلفون ",
        paperType: "گلاسه",
        grammage: "100",
        isActive: false,
      },
      "postpress",
    );
    expect(data.workType).toBe("سلفون");
    expect(data.paperType).toBeNull();
    expect(data.grammage).toBeNull();
    expect(data.isActive).toBe(false);
  });

  it("rejects bad items with Persian messages", () => {
    const base = { name: "کالای نمونه", categoryId: "c", unit: "piece", basePrice: "1000" };
    expect(() => validateItemInput({ ...base, name: "" }, "general")).toThrow("نام کالا");
    expect(() => validateItemInput({ ...base, categoryId: "" }, "general")).toThrow("دسته‌بندی");
    expect(() => validateItemInput({ ...base, unit: "box" }, "general")).toThrow("واحد");
    expect(() => validateItemInput({ ...base, basePrice: "" }, "general")).toThrow("قیمت پایه");
    expect(() => validateItemInput({ ...base, code: "یک" }, "general")).toThrow("کد باید");
    expect(() => validateItemInput({ ...base, code: "a" }, "general")).toThrow("کد باید");
  });

  it("validates categories and price lists", () => {
    expect(validateCategoryInput({ name: " کاغذ ", kind: "paper", description: " " })).toEqual({
      name: "کاغذ",
      kind: "paper",
      description: null,
    });
    expect(() => validateCategoryInput({ name: "", kind: "paper" })).toThrow("نام دسته‌بندی");
    expect(() => validateCategoryInput({ name: "کاغذ", kind: "other" })).toThrow("نوع دسته‌بندی");

    expect(validatePriceListInput({ name: " قیمت عمده " })).toEqual({
      name: "قیمت عمده",
      description: null,
    });
    expect(() => validatePriceListInput({ name: "x" })).toThrow("نام لیست قیمت");
  });
});

describe("permissions", () => {
  it("gives each default role the right catalog permissions", async () => {
    const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
    const managerRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager);
    const operatorRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator);

    expect(hasPermission(adminRole!.permissions, "catalog.view")).toBe(true);
    expect(hasPermission(adminRole!.permissions, "catalog.manage")).toBe(true);

    expect(hasPermission(managerRole!.permissions, "catalog.view")).toBe(true);
    expect(hasPermission(managerRole!.permissions, "catalog.manage")).toBe(true);

    expect(hasPermission(operatorRole!.permissions, "catalog.view")).toBe(true);
    expect(hasPermission(operatorRole!.permissions, "catalog.manage")).toBe(false);
  });
});

describe("seed and currency", () => {
  it("creates default categories, the default price list and the currency", async () => {
    const categories = await svc.listCategories(db);
    const byName = new Map(categories.map((category) => [category.name, category]));
    expect(byName.get("کاغذ")?.kind).toBe("paper");
    expect(byName.get("خدمات چاپ")?.kind).toBe("general");
    expect(byName.get("خدمات پس از چاپ")?.kind).toBe("postpress");
    expect(byName.get("مواد مصرفی")?.kind).toBe("general");

    const lists = await svc.listPriceLists(db);
    expect(lists).toHaveLength(1);
    expect(lists[0].name).toBe("لیست قیمت اصلی");
    expect(lists[0].isDefault).toBe(true);

    expect(await getCurrency(db)).toBe("toman");

    // Running the catalog seed again does nothing.
    expect(await svc.ensureDefaultCatalog(db)).toEqual([]);
  });

  it("can change the currency only before the first item", async () => {
    await svc.setCurrency(db, admin, "rial");
    expect(await getCurrency(db)).toBe("rial");
    await svc.setCurrency(db, admin, "toman");
    expect(await getCurrency(db)).toBe("toman");
    await expectAppError(svc.setCurrency(db, admin, "dollar"), "واحد پول معتبر نیست");
  });
});

describe("categories", () => {
  it("creates, updates and deletes a custom category", async () => {
    const created = await svc.createCategory(db, {
      name: "خدمات ویژه",
      kind: "general",
      description: "کارهای خاص",
    });
    expect(created.itemCount).toBe(0);
    expect(created.itemCount).toBe(0);

    await expectAppError(
      svc.createCategory(db, { name: "خدمات ویژه", kind: "general" }),
      "از قبل وجود دارد",
    );

    const updated = await svc.updateCategory(db, created.id, {
      name: "خدمات ویژه ۲",
      kind: "postpress",
      description: "توضیح تازه",
    });
    expect(updated.name).toBe("خدمات ویژه ۲");
    expect(updated.kind).toBe("postpress");
    expect(updated.description).toBe("توضیح تازه");

    const second = await svc.createCategory(db, { name: "دسته موقت", kind: "general" });
    await expectAppError(
      svc.updateCategory(db, second.id, { name: "خدمات ویژه ۲", kind: "general" }),
      "از قبل وجود دارد",
    );

    await svc.deleteCategory(db, second.id);
    expect(await svc.getCategory(db, second.id)).toBeNull();
    await expectAppError(svc.deleteCategory(db, second.id), "پیدا نشد");
  });
});

describe("items and base price history", () => {
  let paperItemId = "";
  let paperItemCode = "";
  let wholesaleId = "";
  const paperSvc = () => svc;

  it("creates a paper item with automatic code and records its first price", async () => {
    const paperCategory = await categoryIdByName("کاغذ");
    const created = await svc.createItem(db, admin, {
      name: "کاغذ تحریر ۸۰ گرم ۷۰×۱۰۰",
      categoryId: paperCategory,
      unit: "sheet",
      basePrice: "۱٬۲۰۰",
      paperType: "تحریر",
      grammage: "۸۰",
      paperSize: "۷۰×۱۰۰",
      description: "بسته ۵۰۰ برگی",
      isActive: true,
    });
    paperItemId = created.id;
    paperItemCode = created.code;
    expect(created.code).toBe("ITM-0001");

    const item = (await svc.getItem(db, created.id))!;
    expect(item.code).toBe("ITM-0001");
    expect(item.categoryKind).toBe("paper");
    expect(item.basePrice).toBe(1200);
    expect(item.paperType).toBe("تحریر");
    expect(item.grammage).toBe(80);
    expect(item.paperSize).toBe("70×100");
    expect(item.createdByName).toBe("مدیر آزمایشی");
    expect(item.history).toHaveLength(1);
    expect(item.history[0].oldPrice).toBeNull();
    expect(item.history[0].newPrice).toBe(1200);
    expect(item.history[0].priceListName).toBeNull();
    expect(item.history[0].changedByName).toBe("مدیر آزمایشی");
    expect(item.listPrices).toHaveLength(1);
    expect(item.listPrices[0]).toMatchObject({
      priceListName: "لیست قیمت اصلی",
      isDefault: true,
      overridePrice: null,
      effectivePrice: 1200,
    });
  });

  it("locks the currency after the first item", async () => {
    await expectAppError(svc.setCurrency(db, admin, "rial"), "قابل تغییر نیست");
    expect(await getCurrency(db)).toBe("toman");
  });

  it("accepts a manual code and rejects duplicates and bad codes", async () => {
    const postCategory = await categoryIdByName("خدمات پس از چاپ");
    const created = await svc.createItem(db, admin, {
      name: "سلفون مات",
      categoryId: postCategory,
      unit: "sqm",
      basePrice: "35000",
      workType: "سلفون",
      code: "svc-slf-01",
      isActive: true,
    });
    expect(created.code).toBe("SVC-SLF-01");
    const item = (await svc.getItem(db, created.id))!;
    expect(item.workType).toBe("سلفون");
    expect(item.unit).toBe("sqm");

    await expectAppError(
      svc.createItem(db, admin, {
        name: "سلفون براق",
        categoryId: postCategory,
        unit: "sqm",
        basePrice: "40000",
        code: "SVC-SLF-01",
        isActive: true,
      }),
      "قبلاً برای کالای دیگری ثبت شده",
    );
    await expectAppError(
      svc.createItem(db, admin, {
        name: "کالای بی‌نام",
        categoryId: postCategory,
        unit: "sqm",
        basePrice: "1000",
        code: "کد فارسی",
        isActive: true,
      }),
      "کد باید",
    );
    await expectAppError(
      svc.createItem(db, admin, {
        name: "کالای بدون دسته",
        categoryId: "00000000-0000-0000-0000-000000000000",
        unit: "piece",
        basePrice: "1000",
        isActive: true,
      }),
      "دسته‌بندی",
    );

    // The next automatic code skips nothing and continues from ITM-0001.
    const printCategory = await categoryIdByName("خدمات چاپ");
    const second = await svc.createItem(db, admin, {
      name: "چاپ تک‌رنگ A4",
      categoryId: printCategory,
      unit: "sheet",
      basePrice: "500",
      isActive: true,
    });
    expect(second.code).toBe("ITM-0002");
  });

  it("records base price changes and keeps other edits out of the price history", async () => {
    const item = (await svc.getItem(db, paperItemId))!;
    const input = {
      code: item.code,
      name: item.name,
      categoryId: item.categoryId,
      unit: item.unit,
      basePrice: item.basePrice,
      description: item.description ?? "",
      paperType: item.paperType ?? "",
      grammage: item.grammage ?? "",
      paperSize: item.paperSize ?? "",
      workType: "",
      isActive: item.isActive,
    };

    // No change: nothing is written.
    const same = await svc.updateItem(db, admin, paperItemId, input);
    expect(same.changes).toEqual([]);
    expect(same.priceChanged).toBe(false);
    expect((await svc.getItem(db, paperItemId))!.history).toHaveLength(1);

    // Price change: one history entry with old and new price.
    const raised = await svc.updateItem(db, admin, paperItemId, {
      ...input,
      basePrice: "۱۵۰۰",
    });
    expect(raised.priceChanged).toBe(true);
    expect(raised.changes).toContain("قیمت پایه: از «1200» به «1500»");

    let history = (await svc.getItem(db, paperItemId))!.history;
    expect(history).toHaveLength(2);
    expect(history[0].oldPrice).toBe(1200);
    expect(history[0].newPrice).toBe(1500);
    expect(history[0].priceListName).toBeNull();
    expect(history[0].changedByName).toBe("مدیر آزمایشی");

    // Other edits alone do not add price history.
    const renamed = await svc.updateItem(db, admin, paperItemId, {
      ...input,
      basePrice: "1500",
      name: "کاغذ تحریر ۸۰ گرم (بسته ۵۰۰ برگی)",
      isActive: false,
    });
    expect(renamed.priceChanged).toBe(false);
    expect(renamed.changes.join(" ")).toContain("نام:");
    expect(renamed.changes.join(" ")).toContain("وضعیت:");
    history = (await svc.getItem(db, paperItemId))!.history;
    expect(history).toHaveLength(2);

    // Turn it back on for the next tests.
    await svc.updateItem(db, admin, paperItemId, {
      ...input,
      basePrice: "1500",
      name: "کاغذ تحریر ۸۰ گرم (بسته ۵۰۰ برگی)",
      isActive: true,
    });

    // Another item cannot take the same code.
    await expectAppError(
      svc.updateItem(db, admin, paperItemId, { ...input, code: "SVC-SLF-01", basePrice: "1500" }),
      "قبلاً برای کالای دیگری ثبت شده",
    );

    // An empty code on edit keeps the current code.
    const kept = await svc.updateItem(db, admin, paperItemId, {
      ...input,
      basePrice: "1500",
      code: "",
      description: "توضیح تازه",
    });
    expect(kept.code).toBe(paperItemCode);
  });

  it("blocks deleting a category that still has items", async () => {
    const paperCategory = await categoryIdByName("کاغذ");
    await expectAppError(svc.deleteCategory(db, paperCategory), "کالا دارد");
    const category = (await svc.listCategories(db)).find((c) => c.id === paperCategory)!;
    expect(category.itemCount).toBeGreaterThan(0);
    expect(category.activeItemCount).toBeGreaterThan(0);
  });

  it("reports a missing item", async () => {
    expect(await svc.getItem(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
    await expectAppError(
      svc.updateItem(db, admin, "00000000-0000-0000-0000-000000000000", {
        name: "کسی",
        categoryId: await categoryIdByName("کاغذ"),
        unit: "piece",
        basePrice: "1",
        isActive: true,
      }),
      "کالا پیدا نشد",
    );
    void paperSvc;
    void wholesaleId;
  });
});

describe("price lists and effective price", () => {
  let paperItemId = "";
  let postItemId = "";
  let wholesaleId = "";

  beforeAll(async () => {
    const items = (await svc.listItems(db, { pageSize: 100 })).items;
    paperItemId = items.find((item) => item.code === "ITM-0001")!.id;
    postItemId = items.find((item) => item.code === "SVC-SLF-01")!.id;
    wholesaleId = (await svc.createPriceList(db, {
      name: "قیمت عمده",
      description: "برای مشتریان عمده",
    })).id;
  });

  it("creates, renames and protects price lists", async () => {
    const lists = await svc.listPriceLists(db);
    const wholesale = lists.find((list) => list.id === wholesaleId)!;
    expect(wholesale.isDefault).toBe(false);
    expect(wholesale.overrideCount).toBe(0);

    await expectAppError(svc.createPriceList(db, { name: "قیمت عمده" }), "از قبل وجود دارد");
    await expectAppError(svc.createPriceList(db, { name: "لیست قیمت اصلی" }), "از قبل وجود دارد");
    await expectAppError(svc.createPriceList(db, { name: "" }), "نام لیست قیمت");

    const defaultListId = await priceListIdByName("لیست قیمت اصلی");
    await expectAppError(
      svc.updatePriceList(db, defaultListId, { name: "چیز دیگر" }),
      "لیست قیمت اصلی قابل تغییر نیست",
    );
    await expectAppError(svc.deletePriceList(db, defaultListId), "قابل حذف نیست");

    const newList = await svc.createPriceList(db, { name: "قیمت دولتی" });
    const renamed = await svc.updatePriceList(db, newList.id, {
      name: "قیمت سازمانی",
      description: "برای دستگاه‌های دولتی",
    });
    expect(renamed.name).toBe("قیمت سازمانی");
    expect(renamed.description).toBe("برای دستگاه‌های دولتی");
    await svc.deletePriceList(db, newList.id);
    expect(await svc.getPriceList(db, newList.id)).toBeNull();
  });

  it("uses the base price when an item has no price in a list", async () => {
    const base = await svc.getEffectivePrice(db, paperItemId);
    expect(base).toEqual({
      basePrice: 1500,
      overridePrice: null,
      effectivePrice: 1500,
      source: "base",
    });

    const inWholesale = await svc.getEffectivePrice(db, paperItemId, wholesaleId);
    expect(inWholesale).toEqual({
      basePrice: 1500,
      overridePrice: null,
      effectivePrice: 1500,
      source: "base",
    });

    const defaultListId = await priceListIdByName("لیست قیمت اصلی");
    const inDefault = await svc.getEffectivePrice(db, paperItemId, defaultListId);
    expect(inDefault.effectivePrice).toBe(1500);
    expect(inDefault.source).toBe("base");
  });

  it("sets a list price, uses it as the effective price and records the history", async () => {
    const set = await svc.setPriceListItem(db, admin, wholesaleId, paperItemId, "۱٬۳۰۰");
    expect(set).toEqual({ changed: true, oldPrice: null, newPrice: 1300 });

    const effective = await svc.getEffectivePrice(db, paperItemId, wholesaleId);
    expect(effective).toEqual({
      basePrice: 1500,
      overridePrice: 1300,
      effectivePrice: 1300,
      source: "list",
    });

    // Saving the same price again writes nothing.
    const same = await svc.setPriceListItem(db, admin, wholesaleId, paperItemId, 1300);
    expect(same.changed).toBe(false);
    expect(
      await svc.listPriceHistory(db, { priceListId: wholesaleId }),
    ).toHaveLength(1);

    // Lower it: history keeps the old price.
    const lowered = await svc.setPriceListItem(db, admin, wholesaleId, paperItemId, 1100);
    expect(lowered).toEqual({ changed: true, oldPrice: 1300, newPrice: 1100 });

    const history = await svc.listPriceHistory(db, { priceListId: wholesaleId });
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      itemId: paperItemId,
      priceListName: "قیمت عمده",
      oldPrice: 1300,
      newPrice: 1100,
      changedByName: "مدیر آزمایشی",
    });
    expect(history[0].itemCode).toBe("ITM-0001");

    const item = (await svc.getItem(db, paperItemId))!;
    const wholesale = item.listPrices.find((list) => list.priceListId === wholesaleId)!;
    expect(wholesale.overridePrice).toBe(1100);
    expect(wholesale.effectivePrice).toBe(1100);
    const defaultList = item.listPrices.find((list) => list.isDefault)!;
    expect(defaultList.effectivePrice).toBe(1500);

    // Base price history is separate from list price history.
    const baseHistory = await svc.listPriceHistory(db, { itemId: paperItemId, baseOnly: true });
    expect(baseHistory.every((entry) => entry.priceListName === null)).toBe(true);
    expect(baseHistory.some((entry) => entry.newPrice === 1100)).toBe(false);
  });

  it("falls back to the base price for items without a list price", async () => {
    const effective = await svc.getEffectivePrice(db, postItemId, wholesaleId);
    expect(effective).toEqual({
      basePrice: 35000,
      overridePrice: null,
      effectivePrice: 35000,
      source: "base",
    });
  });

  it("does not accept list prices on the default list", async () => {
    const defaultListId = await priceListIdByName("لیست قیمت اصلی");
    await expectAppError(
      svc.setPriceListItem(db, admin, defaultListId, paperItemId, 900),
      "لیست قیمت اصلی همان قیمت پایه",
    );
    await expectAppError(
      svc.removePriceListItem(db, admin, defaultListId, paperItemId),
      "قابل تغییر نیست",
    );
    await expectAppError(
      svc.setPriceListItem(db, admin, wholesaleId, paperItemId, ""),
      "قیمت را وارد کنید",
    );
    await expectAppError(
      svc.setPriceListItem(db, admin, wholesaleId, paperItemId, "رایگان"),
      "عدد صحیح",
    );
  });

  it("removes a list price and falls back to the base price", async () => {
    await svc.removePriceListItem(db, admin, wholesaleId, paperItemId);
    await expectAppError(
      svc.removePriceListItem(db, admin, wholesaleId, paperItemId),
      "ثبت نشده است",
    );

    const effective = await svc.getEffectivePrice(db, paperItemId, wholesaleId);
    expect(effective.effectivePrice).toBe(1500);
    expect(effective.source).toBe("base");

    const history = await svc.listPriceHistory(db, { priceListId: wholesaleId });
    expect(history[0]).toMatchObject({ oldPrice: 1100, newPrice: null });
  });

  it("lists active items with base, list and effective prices", async () => {
    await svc.setPriceListItem(db, admin, wholesaleId, paperItemId, 1200);

    const page = (await svc.listPriceListEntries(db, wholesaleId))!;
    expect(page.total).toBeGreaterThanOrEqual(3);
    const paperRow = page.items.find((row) => row.itemId === paperItemId)!;
    expect(paperRow).toMatchObject({
      basePrice: 1500,
      overridePrice: 1200,
      effectivePrice: 1200,
      unit: "sheet",
    });
    const postRow = page.items.find((row) => row.itemId === postItemId)!;
    expect(postRow).toMatchObject({
      basePrice: 35000,
      overridePrice: null,
      effectivePrice: 35000,
    });

    const searched = (await svc.listPriceListEntries(db, wholesaleId, { q: "سلفون" }))!;
    expect(searched.total).toBe(1);
    expect(searched.items[0].itemId).toBe(postItemId);

    const searchedByCode = (await svc.listPriceListEntries(db, wholesaleId, { q: "itm-0001" }))!;
    expect(searchedByCode.total).toBe(1);

    // The default list never shows list prices.
    const defaultListId = await priceListIdByName("لیست قیمت اصلی");
    const defaultPage = (await svc.listPriceListEntries(db, defaultListId))!;
    const paperDefault = defaultPage.items.find((row) => row.itemId === paperItemId)!;
    expect(paperDefault.overridePrice).toBeNull();
    expect(paperDefault.effectivePrice).toBe(1500);
  });

  it("keeps history readable after a price list is renamed or deleted", async () => {
    const list = await svc.createPriceList(db, { name: "قیمت نمایشگاه" });
    await svc.setPriceListItem(db, admin, list.id, postItemId, "30000");
    await svc.updatePriceList(db, list.id, { name: "قیمت نمایشگاه ۲" });
    await svc.setPriceListItem(db, admin, list.id, postItemId, "28000");

    const history = await svc.listPriceHistory(db, { priceListId: list.id });
    expect(history.map((entry) => entry.priceListName)).toEqual([
      "قیمت نمایشگاه ۲",
      "قیمت نمایشگاه",
    ]);

    await svc.deletePriceList(db, list.id);

    // The item price in that list is gone; the base price applies again.
    expect((await svc.getEffectivePrice(db, postItemId)).effectivePrice).toBe(35000);
    const item = (await svc.getItem(db, postItemId))!;
    expect(item.listPrices.some((entry) => entry.priceListId === list.id)).toBe(false);

    // History rows stay, with the old list name, and are not mistaken for base price history.
    const all = await svc.listPriceHistory(db, { itemId: postItemId, limit: 100 });
    expect(all.some((entry) => entry.priceListName === "قیمت نمایشگاه")).toBe(true);
    const baseOnly = await svc.listPriceHistory(db, { itemId: postItemId, baseOnly: true });
    expect(baseOnly.every((entry) => entry.priceListName === null)).toBe(true);

    // A second list with the same name can be created again after deleting the old one.
    await svc.createPriceList(db, { name: "قیمت نمایشگاه ۲" });
  });
});

describe("search, filters and pagination", () => {
  const MARKER = "تست‌کالا";
  let bulkCategoryId = "";

  beforeAll(async () => {
    bulkCategoryId = (await svc.createCategory(db, { name: "دسته آزمایشی", kind: "general" })).id;
    for (let i = 1; i <= 12; i += 1) {
      const number = String(i).padStart(2, "0");
      await svc.createItem(db, admin, {
        name: `${MARKER} ${number}`,
        categoryId: bulkCategoryId,
        unit: "piece",
        basePrice: String(10000 + i * 100),
        isActive: i <= 10,
      });
    }
  });

  it("paginates the item list with 10 items per page", async () => {
    const page1 = await svc.listItems(db, { q: MARKER, page: 1 });
    expect(page1.total).toBe(12);
    expect(page1.totalPages).toBe(2);
    expect(page1.page).toBe(1);
    expect(page1.items).toHaveLength(10);
    expect(page1.items.every((item) => item.categoryName === "دسته آزمایشی")).toBe(true);

    const page2 = await svc.listItems(db, { q: MARKER, page: 2 });
    expect(page2.page).toBe(2);
    expect(page2.items).toHaveLength(2);

    const ids = new Set([...page1.items, ...page2.items].map((item) => item.id));
    expect(ids.size).toBe(12);

    const tooFar = await svc.listItems(db, { q: MARKER, page: 99 });
    expect(tooFar.page).toBe(2);
  });

  it("searches by name and code", async () => {
    const byName = await svc.listItems(db, { q: "تست‌کالا ۰۷" });
    expect(byName.total).toBe(1);
    expect(byName.items[0].name).toBe("تست‌کالا 07");

    const one = (await svc.listItems(db, { q: "تست‌کالا ۰۷" })).items[0];
    const byCode = await svc.listItems(db, { q: one.code.toLowerCase() });
    expect(byCode.total).toBe(1);
    expect(byCode.items[0].id).toBe(one.id);

    const paper = await svc.listItems(db, { q: "تحریر" });
    expect(paper.items.some((item) => item.code === "ITM-0001")).toBe(true);

    const workTypeSearch = await svc.listItems(db, { q: "سلفون" });
    expect(workTypeSearch.items.some((item) => item.code === "SVC-SLF-01")).toBe(true);
  });

  it("filters by category, status and both together", async () => {
    const byCategory = await svc.listItems(db, { q: MARKER, categoryId: bulkCategoryId });
    expect(byCategory.total).toBe(12);

    const active = await svc.listItems(db, { q: MARKER, status: "active" });
    expect(active.total).toBe(10);
    expect(active.items.every((item) => item.isActive)).toBe(true);

    const inactive = await svc.listItems(db, { q: MARKER, status: "inactive" });
    expect(inactive.total).toBe(2);
    expect(inactive.items.every((item) => !item.isActive)).toBe(true);

    const paperCategory = await categoryIdByName("کاغذ");
    const combined = await svc.listItems(db, {
      q: MARKER,
      categoryId: paperCategory,
      status: "active",
    });
    expect(combined.total).toBe(0);
    expect(combined.items).toEqual([]);
  });

  it("treats LIKE wildcards in the search text as normal characters", async () => {
    expect((await svc.listItems(db, { q: "%" })).total).toBe(0);
    expect((await svc.listItems(db, { q: "_" })).total).toBe(0);
  });
});

describe("CSV export and stats", () => {
  it("escapes CSV cells correctly", () => {
    const csv = toCsv([
      ["نام", "توضیح"],
      ['کاغذ "گلاسه", ۱۰۰ گرم', "خط اول\nخط دوم"],
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"کاغذ ""گلاسه"", ۱۰۰ گرم"');
    expect(csv).toContain('"خط اول\nخط دوم"');
  });

  it("exports items and prices as CSV in Persian", async () => {
    const itemsCsv = await svc.exportItemsCsv(db);
    expect(itemsCsv).toContain("کد,نام,دسته‌بندی");
    expect(itemsCsv).toContain("ITM-0001,");
    expect(itemsCsv).toContain("SVC-SLF-01,");
    expect(itemsCsv).toContain("کاغذ");

    const defaultCsv = await svc.exportPricesCsv(db);
    expect(defaultCsv).toContain("لیست قیمت اصلی");
    expect(defaultCsv).toContain("تومان");
    expect(defaultCsv).toContain("ITM-0001");

    const wholesaleId = await priceListIdByName("قیمت عمده");
    const wholesaleCsv = await svc.exportPricesCsv(db, wholesaleId);
    const paperLine = wholesaleCsv
      .split("\r\n")
      .find((line) => line.startsWith("ITM-0001,"))!;
    // code, name, category, unit, list name, base 1500, list price 1200, effective 1200
    expect(paperLine).toContain("قیمت عمده");
    expect(paperLine).toContain(",1500,1200,1200,");

    const postLine = wholesaleCsv
      .split("\r\n")
      .find((line) => line.startsWith("SVC-SLF-01,"))!;
    // No list price for this item: base 35000 applies.
    expect(postLine).toContain(",35000,,35000,");

    await expectAppError(
      svc.exportPricesCsv(db, "00000000-0000-0000-0000-000000000000"),
      "لیست قیمت پیدا نشد",
    );
  });

  it("counts categories, price lists and active items", async () => {
    const stats = await svc.getCatalogStats(db);
    const all = await svc.listItems(db, { pageSize: 100 });
    expect(stats.totalItems).toBe(all.total);
    expect(stats.activeItems).toBe(all.items.filter((item) => item.isActive).length);
    expect(stats.categories).toBe((await svc.listCategories(db)).length);
    expect(stats.priceLists).toBe((await svc.listPriceLists(db)).length);
  });
});


// ---------- CSV import ----------

describe("CSV import", () => {
  it("parses quotes, newlines, CRLF and BOM with parseCsv", () => {
    const rows = parseCsv('\uFEFFنام,قیمت\r\n"کاغذ ""گلاسه"", A4","1,200"\r\n"دو\r\nخط",300\r\n');
    expect(rows).toEqual([
      ["نام", "قیمت"],
      ['کاغذ "گلاسه", A4', "1,200"],
      ["دو\r\nخط", "300"],
    ]);
  });

  it("previews items without saving, then commits valid rows and updates by code", async () => {
    const header = "کد,نام,دسته‌بندی,نوع دسته,واحد,قیمت پایه,نوع کاغذ,گراماژ,ابعاد,نوع کار,انبارداری,حداقل موجودی,وضعیت,توضیحات";
    const rows = [
      'IMP-001,کاغذ ایمپورت تست,کاغذ,کاغذ,برگ,"12,000",گلاسه,300,70x100,,دارد,50,فعال,یادداشت',
      "IMP-002,خدمت ایمپورت تست,خدمات چاپ,عمومی,عدد,50000,,,,,ندارد,,فعال,",
      "IMP-003,دسته ناموجود,دسته‌بندی ساختگی,عمومی,عدد,1000,,,,,ندارد,,فعال,",
      "IMP-001,کد تکراری در فایل,کاغذ,کاغذ,برگ,1000,,,,,ندارد,,فعال,",
    ];
    const csv = [header, ...rows].join("\r\n");

    const preview = await importSvc.previewItemsImport(db, csv);
    expect(preview).toMatchObject({ totalRows: 4, createCount: 2, updateCount: 0, errorCount: 2 });
    expect(preview.rows.map((row) => row.action)).toEqual(["create", "create", "error", "error"]);
    expect(preview.rows[2].messages[0]).toContain("پیدا نشد");
    expect(preview.rows[3].messages[0]).toContain("دوباره");
    expect((await svc.listItems(db, { q: "ایمپورت تست" })).items).toHaveLength(0);

    const summary = await importSvc.commitItemsImport(db, admin, csv);
    expect(summary).toMatchObject({ created: 2, updated: 0, failed: 2 });
    expect(summary.errors.map((error) => error.line)).toEqual([4, 5]);

    const saved = await svc.listItems(db, { q: "کاغذ ایمپورت تست" });
    expect(saved.items).toHaveLength(1);
    const paper = await svc.getItem(db, saved.items[0].id);
    expect(paper).toMatchObject({
      code: "IMP-001",
      basePrice: 12000,
      trackInventory: true,
      minStock: 50,
      paperType: "گلاسه",
      grammage: 300,
      paperSize: "70x100",
    });
    expect((await svc.listItems(db, { q: "خدمت ایمپورت تست" })).items).toHaveLength(1);

    // Second file: change the price → update; same file again → unchanged.
    const updateCsv = [
      "کد,نام,دسته‌بندی,واحد,قیمت پایه,انبارداری,حداقل موجودی,وضعیت",
      "IMP-001,کاغذ ایمپورت تست,کاغذ,برگ,13000,دارد,50,فعال",
    ].join("\n");
    const updatePreview = await importSvc.previewItemsImport(db, updateCsv);
    expect(updatePreview).toMatchObject({ totalRows: 1, createCount: 0, updateCount: 1, errorCount: 0 });
    const updated = await importSvc.commitItemsImport(db, admin, updateCsv);
    expect(updated).toMatchObject({ created: 0, updated: 1, failed: 0 });
    expect((await svc.getItem(db, saved.items[0].id))!.basePrice).toBe(13000);

    const again = await importSvc.commitItemsImport(db, admin, updateCsv);
    expect(again).toMatchObject({ created: 0, updated: 0, failed: 0, unchanged: 1 });

    await expectAppError(importSvc.previewItemsImport(db, ""), "خالی");
    await expectAppError(importSvc.previewItemsImport(db, "کد,نام\nA1,بدون ستون"), "ستون");
  });

  it("imports prices into a non-default price list only for known item codes", async () => {
    const list = await svc.createPriceList(db, { name: "عمده ایمپورت تست", description: "" });
    const csv = [
      "کد,نام,قیمت این لیست",
      "IMP-001,کاغذ ایمپورت تست,15000",
      "IMP-999,کد ناموجود,9000",
      "IMP-002,خدمت ایمپورت تست,ابc",
    ].join("\n");
    const preview = await importSvc.previewPricesImport(db, list.id, csv);
    expect(preview).toMatchObject({ listName: "عمده ایمپورت تست", totalRows: 3, validCount: 1, errorCount: 2 });
    expect(preview.rows[1].messages[0]).toContain("پیدا نشد");

    const summary = await importSvc.commitPricesImport(db, admin, list.id, csv);
    expect(summary).toMatchObject({ updated: 1, failed: 2, unchanged: 0 });

    const detail = await svc.listPriceListEntries(db, list.id, { pageSize: 100 });
    const item = await svc.listItems(db, { q: "کاغذ ایمپورت تست" });
    const price = detail!.items.find((row) => row.itemId === item.items[0].id);
    expect(price!.overridePrice).toBe(15000);
    expect(price!.effectivePrice).toBe(15000);

    const again = await importSvc.commitPricesImport(db, admin, list.id, "کد,قیمت\nIMP-001,15000");
    expect(again).toMatchObject({ updated: 0, failed: 0, unchanged: 1 });

    // Default list prices come from the items import, not this page.
    const defaultList = (await svc.listPriceLists(db)).find((item) => item.isDefault)!;
    await expectAppError(importSvc.previewPricesImport(db, defaultList.id, "کد,قیمت\nIMP-001,1"), "اصلی");
  });
});
