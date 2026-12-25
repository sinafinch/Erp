import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import {
  addDaysIso,
  formatJalaliDate,
  jalaliMonthStart,
  jalaliYear,
  jalaliYearMonthKey,
  toPersianDigits,
  todayIsoDate,
} from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { getRoleByKey, listUsers } from "@/modules/auth/service";
import * as catalog from "@/modules/catalog/service";
import { customers } from "@/modules/customers/schema";
import {
  getShopInfo,
  getVatConfig,
  setShopInfo,
  setShopLogo,
  setVatConfig,
  MAX_LOGO_LENGTH,
} from "@/modules/settings/service";
import { computeLineAmount, computeTotals } from "./pricing";
import * as svc from "./service";
import type { Actor } from "./service";
import {
  allowedTransitions,
  canTransition,
  parseDecimal,
  parseMoneyInput,
  parsePercentInput,
  parseQuoteLinesJson,
  quoteStatusLabel,
  validateQuoteInput,
  type QuoteFormRaw,
  type QuoteLineFormRaw,
} from "./validation";

let handle: DbHandle;
let db: Db;
let admin: Actor;

let mainListId = "";
let wholesaleListId = "";
let paperItemId = "";
let printItemId = "";
let glossItemId = "";
let inactiveItemId = "";
let customerAId = "";
let customerBId = "";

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

function line(overrides: Partial<QuoteLineFormRaw> = {}): QuoteLineFormRaw {
  return {
    itemId: paperItemId,
    description: "",
    quantity: "10",
    unitPrice: "1200",
    discountPercent: "0",
    wastePercent: "0",
    priceReason: "",
    printSize: "",
    paperType: "",
    grammage: "",
    colorMode: "",
    colorCount: "",
    postPress: "",
    ...overrides,
  };
}

function quoteInput(overrides: Partial<QuoteFormRaw> = {}): QuoteFormRaw {
  return {
    customerId: customerAId,
    priceListId: mainListId,
    issueDate: todayIsoDate(),
    validUntil: "",
    notes: "",
    discountType: "amount",
    discountValue: "0",
    lines: [line()],
    ...overrides,
  };
}

async function insertCustomer(name: string, extra: Partial<typeof customers.$inferInsert> = {}) {
  const [row] = await db
    .insert(customers)
    .values({ name, type: "individual", city: "کرج", mobile: "09120000000", ...extra })
    .returning();
  return row.id;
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
  const adminUser = (await listUsers(db)).find((user) => user.email === ADMIN_EMAIL)!;
  admin = { id: adminUser.id, fullName: adminUser.fullName };

  const categories = await catalog.listCategories(db);
  const paperCategory = categories.find((c) => c.kind === "paper")!.id;
  const printCategory = categories.find((c) => c.name === "خدمات چاپ")!.id;
  const postCategory = categories.find((c) => c.kind === "postpress")!.id;
  const consumableCategory = categories.find((c) => c.name === "مواد مصرفی")!.id;

  paperItemId = (
    await catalog.createItem(db, admin, {
      name: "کاغذ تحریر ۸۰ گرم",
      categoryId: paperCategory,
      unit: "sheet",
      basePrice: "1200",
      paperType: "تحریر",
      grammage: "80",
      paperSize: "70×100",
      isActive: true,
    })
  ).id;
  printItemId = (
    await catalog.createItem(db, admin, {
      name: "چاپ چهاررنگ A3",
      categoryId: printCategory,
      unit: "sheet",
      basePrice: "1800",
      isActive: true,
    })
  ).id;
  glossItemId = (
    await catalog.createItem(db, admin, {
      name: "سلفون مات",
      categoryId: postCategory,
      unit: "sqm",
      basePrice: "35000",
      workType: "سلفون",
      isActive: true,
    })
  ).id;
  inactiveItemId = (
    await catalog.createItem(db, admin, {
      name: "کالای غیرفعال",
      categoryId: consumableCategory,
      unit: "piece",
      basePrice: "500",
      isActive: false,
    })
  ).id;

  mainListId = (await catalog.listPriceLists(db)).find((list) => list.isDefault)!.id;
  wholesaleListId = (
    await catalog.createPriceList(db, { name: "قیمت عمده", description: "برای مشتریان عمده" })
  ).id;
  await catalog.setPriceListItem(db, admin, wholesaleListId, paperItemId, "1000");

  customerAId = await insertCustomer("مشتری الف", { mobile: "09121111111" });
  customerBId = await insertCustomer("مشتری ب", { mobile: "09122222222" });
});

afterAll(async () => {
  await handle.close();
});

// ---------- pricing ----------

describe("pricing", () => {
  it("computes a line amount from quantity, waste and line discount", () => {
    expect(
      computeLineAmount({ quantity: 10, unitPrice: 1200, wastePercent: 0, discountPercent: 0 }),
    ).toBe(12000);
    expect(
      computeLineAmount({ quantity: 10, unitPrice: 1200, wastePercent: 10, discountPercent: 0 }),
    ).toBe(13200);
    expect(
      computeLineAmount({ quantity: 10, unitPrice: 1200, wastePercent: 10, discountPercent: 5 }),
    ).toBe(12540);
    expect(
      computeLineAmount({ quantity: 1.5, unitPrice: 1000, wastePercent: 0, discountPercent: 0 }),
    ).toBe(1500);
    expect(
      computeLineAmount({ quantity: 2, unitPrice: 100, wastePercent: 2.5, discountPercent: 0 }),
    ).toBe(205);
    expect(
      computeLineAmount({ quantity: 1, unitPrice: 1000, wastePercent: 0, discountPercent: 12.5 }),
    ).toBe(875);
  });

  it("rounds half up to a whole currency unit", () => {
    // 1 × 1.1 × 333 × 0.95 = 347.985 → 348
    expect(
      computeLineAmount({ quantity: 1, unitPrice: 333, wastePercent: 10, discountPercent: 5 }),
    ).toBe(348);
    // 0.333 × 100 = 33.3 → 33
    expect(
      computeLineAmount({ quantity: 0.333, unitPrice: 100, wastePercent: 0, discountPercent: 0 }),
    ).toBe(33);
    // 5 × 0.5 = 2.5 → 3
    expect(
      computeLineAmount({ quantity: 1, unitPrice: 5, wastePercent: 0, discountPercent: 50 }),
    ).toBe(3);
  });

  it("computes totals with an amount discount and VAT", () => {
    const totals = computeTotals({
      lines: [
        { quantity: 10, unitPrice: 1200, wastePercent: 0, discountPercent: 0 },
        { quantity: 1, unitPrice: 5000, wastePercent: 0, discountPercent: 0 },
      ],
      discountType: "amount",
      discountValue: 2000,
      vat: { enabled: true, rate: 10 },
    });
    expect(totals.lineAmounts).toEqual([12000, 5000]);
    expect(totals.subtotal).toBe(17000);
    expect(totals.discountAmount).toBe(2000);
    expect(totals.taxable).toBe(15000);
    expect(totals.taxRate).toBe(10);
    expect(totals.taxAmount).toBe(1500);
    expect(totals.total).toBe(16500);
  });

  it("computes totals with a percent discount and rounds VAT half up", () => {
    const totals = computeTotals({
      lines: [{ quantity: 1, unitPrice: 1000, wastePercent: 0, discountPercent: 0 }],
      discountType: "percent",
      discountValue: 12.5,
      vat: { enabled: true, rate: 10 },
    });
    expect(totals.subtotal).toBe(1000);
    expect(totals.discountAmount).toBe(125);
    expect(totals.taxable).toBe(875);
    expect(totals.taxAmount).toBe(88); // 87.5 → 88
    expect(totals.total).toBe(963);
  });

  it("applies a custom VAT rate and supports turning VAT off", () => {
    const withRate = computeTotals({
      lines: [{ quantity: 1, unitPrice: 1000, wastePercent: 0, discountPercent: 0 }],
      discountType: "amount",
      discountValue: 0,
      vat: { enabled: true, rate: 9 },
    });
    expect(withRate.taxAmount).toBe(90);
    expect(withRate.total).toBe(1090);

    const withoutVat = computeTotals({
      lines: [{ quantity: 1, unitPrice: 1000, wastePercent: 0, discountPercent: 0 }],
      discountType: "amount",
      discountValue: 0,
      vat: { enabled: false, rate: 10 },
    });
    expect(withoutVat.taxRate).toBe(0);
    expect(withoutVat.taxAmount).toBe(0);
    expect(withoutVat.total).toBe(1000);
  });

  it("never discounts more than the subtotal", () => {
    const totals = computeTotals({
      lines: [{ quantity: 1, unitPrice: 1000, wastePercent: 0, discountPercent: 0 }],
      discountType: "amount",
      discountValue: 5000,
      vat: { enabled: true, rate: 10 },
    });
    expect(totals.discountAmount).toBe(1000);
    expect(totals.taxable).toBe(0);
    expect(totals.total).toBe(0);
  });
});

// ---------- validation ----------

describe("validation", () => {
  it("parses Persian numbers, separators and decimals", () => {
    expect(parseDecimal("۱۲.۵")).toBe(12.5);
    expect(parseDecimal("1٫5")).toBe(1.5);
    expect(parseDecimal("1,000")).toBe(1000);
    expect(parseDecimal(" ۲۵۰ ")).toBe(250);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal("-5")).toBeNull();
  });

  it("validates percents and money with Persian messages", () => {
    expect(parsePercentInput("", "درصد")).toBe(0);
    expect(parsePercentInput("۵", "درصد")).toBe(5);
    expect(parsePercentInput("100", "درصد")).toBe(100);
    expect(parsePercentInput("12.25", "درصد")).toBe(12.25);
    expect(() => parsePercentInput("100.5", "درصد")).toThrow("بیشتر از ۱۰۰");
    expect(() => parsePercentInput("12.345", "درصد")).toThrow("دو رقم اعشار");
    expect(() => parsePercentInput("x", "درصد")).toThrow("عدد بین ۰ تا ۱۰۰");

    expect(parseMoneyInput("۱۵۰۰", "قیمت")).toBe(1500);
    expect(parseMoneyInput("0", "قیمت")).toBe(0);
    expect(() => parseMoneyInput("", "قیمت واحد")).toThrow("قیمت واحد را وارد کنید");
    expect(() => parseMoneyInput("12.5", "قیمت")).toThrow("عدد صحیح");
  });

  it("validates a quote and its discount", () => {
    const data = validateQuoteInput(
      quoteInput({
        issueDate: "2026-12-25",
        validUntil: "2027-01-05",
        discountType: "percent",
        discountValue: "۱۲.۵",
        lines: [
          line({ quantity: "۱۰", unitPrice: "۱٬۲۰۰", wastePercent: "۵", discountPercent: "۲" }),
        ],
      }),
    );
    expect(data.issueDate).toBe("2026-12-25");
    expect(data.validUntil).toBe("2027-01-05");
    expect(data.discountType).toBe("percent");
    expect(data.discountValue).toBe(1250); // 12.5% stored as percent * 100
    expect(data.lines[0].quantity).toBe(10);
    expect(data.lines[0].unitPrice).toBe(1200);
    expect(data.lines[0].wastePercent).toBe(5);
    expect(data.lines[0].discountPercent).toBe(2);
    expect(data.notes).toBeNull();

    const amountDiscount = validateQuoteInput(
      quoteInput({ discountType: "amount", discountValue: "۵۰۰۰" }),
    );
    expect(amountDiscount.discountValue).toBe(5000);
    const emptyDiscount = validateQuoteInput(quoteInput({ discountValue: "" }));
    expect(emptyDiscount.discountValue).toBe(0);
  });

  it("rejects bad quote input", () => {
    expect(() => validateQuoteInput(quoteInput({ customerId: "" }))).toThrow("مشتری را انتخاب کنید");
    expect(() => validateQuoteInput(quoteInput({ priceListId: "" }))).toThrow("لیست قیمت");
    expect(() => validateQuoteInput(quoteInput({ issueDate: "2026-13-40" }))).toThrow(
      "تاریخ صدور معتبر نیست",
    );
    expect(() =>
      validateQuoteInput(quoteInput({ issueDate: "2026-12-25", validUntil: "2026-12-20" })),
    ).toThrow("نباید قبل از تاریخ صدور");
    expect(() => validateQuoteInput(quoteInput({ lines: [] }))).toThrow(
      "حداقل یک سطر به پیش‌فاکتور اضافه کنید",
    );
    expect(() => validateQuoteInput(quoteInput({ discountType: "gift" }))).toThrow("نوع تخفیف");
    expect(() => validateQuoteInput(quoteInput({ discountType: "percent", discountValue: "150" }))).toThrow(
      "بیشتر از ۱۰۰",
    );
  });

  it("rejects bad lines with the line number in the message", () => {
    expect(() =>
      validateQuoteInput(quoteInput({ lines: [line(), line({ itemId: "" })] })),
    ).toThrow("سطر ۲: کالا یا خدمت را انتخاب کنید");
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ quantity: "0" })] }))).toThrow(
      "سطر ۱: تعداد باید بیشتر از صفر باشد",
    );
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ quantity: "1.2345" })] }))).toThrow(
      "سه رقم اعشار",
    );
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ quantity: "abc" })] }))).toThrow(
      "تعداد باید عدد مثبت باشد",
    );
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ wastePercent: "-5" })] }))).toThrow(
      "سطر ۱: درصد ضایعات",
    );
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ grammage: "20" })] }))).toThrow(
      "گراماژ باید عدد صحیح بین ۳۰ تا ۱۰۰۰",
    );
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ colorMode: "three" })] }))).toThrow(
      "یک‌رو یا دورو",
    );
    expect(() => validateQuoteInput(quoteInput({ lines: [line({ colorCount: "13" })] }))).toThrow(
      "تعداد رنگ",
    );
  });

  it("keeps print specification fields and drops empty ones", () => {
    const data = validateQuoteInput(
      quoteInput({
        lines: [
          line({
            description: "  کارت ویزیت  لمینت ",
            printSize: " 8.5×5 ",
            paperType: "گلاسه",
            grammage: "300",
            colorMode: "two",
            colorCount: "4",
            postPress: "سلفون مات، برش",
          }),
        ],
      }),
    );
    const first = data.lines[0];
    expect(first.description).toBe("کارت ویزیت لمینت");
    expect(first.printSize).toBe("8.5×5");
    expect(first.paperType).toBe("گلاسه");
    expect(first.grammage).toBe(300);
    expect(first.colorMode).toBe("two");
    expect(first.colorCount).toBe(4);
    expect(first.postPress).toBe("سلفون مات، برش");

    const plain = validateQuoteInput(quoteInput()).lines[0];
    expect(plain.printSize).toBeNull();
    expect(plain.paperType).toBeNull();
    expect(plain.grammage).toBeNull();
    expect(plain.colorMode).toBeNull();
    expect(plain.colorCount).toBeNull();
    expect(plain.postPress).toBeNull();
  });

  it("reads the lines JSON safely", () => {
    expect(parseQuoteLinesJson("")).toEqual([]);
    expect(() => parseQuoteLinesJson("{bad")).toThrow("خوانده نشد");
    expect(() => parseQuoteLinesJson('{"a":1}')).toThrow("خوانده نشد");
    const parsed = parseQuoteLinesJson(
      JSON.stringify([{ itemId: "x", quantity: 2, unitPrice: 1500, description: null }]),
    );
    expect(parsed[0]).toMatchObject({
      itemId: "x",
      quantity: "2",
      unitPrice: "1500",
      description: "",
      wastePercent: "",
    });
  });

  it("allows only the defined status changes", () => {
    expect(canTransition("draft", "sent")).toBe(true);
    expect(canTransition("sent", "approved")).toBe(true);
    // «converted» is no longer a manual change: it only comes from converting the quote to an order.
    expect(canTransition("approved", "converted")).toBe(false);
    expect(canTransition("approved", "expired")).toBe(true);
    expect(canTransition("rejected", "draft")).toBe(true);
    expect(canTransition("expired", "draft")).toBe(true);
    expect(canTransition("draft", "expired")).toBe(false);
    expect(canTransition("draft", "converted")).toBe(false);
    expect(canTransition("converted", "draft")).toBe(false);
    expect(canTransition("draft", "unknown")).toBe(false);
    expect(allowedTransitions("approved")).toEqual(["expired"]);
    expect(allowedTransitions("converted")).toEqual([]);
    expect(quoteStatusLabel("converted")).toBe("تبدیل‌شده به سفارش");
  });
});

// ---------- permissions ----------

describe("permissions", () => {
  it("gives each default role the right quote permissions", async () => {
    const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
    const managerRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager);
    const operatorRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator);

    expect(hasPermission(adminRole!.permissions, "quotes.manage")).toBe(true);
    expect(hasPermission(managerRole!.permissions, "quotes.view")).toBe(true);
    expect(hasPermission(managerRole!.permissions, "quotes.manage")).toBe(true);
    expect(hasPermission(operatorRole!.permissions, "quotes.view")).toBe(true);
    expect(hasPermission(operatorRole!.permissions, "quotes.manage")).toBe(false);
  });
});

// ---------- settings ----------

describe("settings: VAT and letterhead", () => {
  it("has VAT on at 10 percent by default", async () => {
    expect(await getVatConfig(db)).toEqual({ enabled: true, rate: 10 });
  });

  it("saves VAT settings and rejects bad rates", async () => {
    expect(await setVatConfig(db, admin.id, { enabled: false, rate: "۱۲" })).toEqual({
      enabled: false,
      rate: 12,
    });
    expect(await getVatConfig(db)).toEqual({ enabled: false, rate: 12 });

    await expectAppError(setVatConfig(db, admin.id, { enabled: true, rate: "101" }), "بین ۰ تا ۱۰۰");
    await expectAppError(setVatConfig(db, admin.id, { enabled: true, rate: "abc" }), "عدد صحیح");
    await expectAppError(setVatConfig(db, admin.id, { enabled: true, rate: "-1" }), "عدد صحیح");

    expect(await setVatConfig(db, admin.id, { enabled: true, rate: "10" })).toEqual({
      enabled: true,
      rate: 10,
    });
  });

  it("saves the shop letterhead", async () => {
    expect(await getShopInfo(db)).toEqual({
      name: "چاپخانه",
      address: "",
      phone: "",
      logo: null,
    });

    await setShopInfo(db, admin.id, {
      name: " چاپ و نشر  نمونه ",
      address: "کرج، خیابان  اصلی، پلاک ۱۲",
      phone: "+98 26 1234",
    });
    const info = await getShopInfo(db);
    expect(info.name).toBe("چاپ و نشر نمونه");
    expect(info.address).toBe("کرج، خیابان اصلی، پلاک ۱۲");
    expect(info.phone).toBe("+98 26 1234");

    await expectAppError(setShopInfo(db, admin.id, { name: "  ", address: "", phone: "" }), "نام چاپخانه");
    await expectAppError(
      setShopInfo(db, admin.id, { name: "چاپخانه", address: "", phone: "تلفن" }),
      "تلفن",
    );
  });

  it("stores a small logo and validates its type and size", async () => {
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    await setShopLogo(db, admin.id, png);
    expect((await getShopInfo(db)).logo).toBe(png);

    await expectAppError(setShopLogo(db, admin.id, "data:text/html;base64,AAAA"), "PNG، JPEG یا WebP");
    const huge = `data:image/png;base64,${"A".repeat(MAX_LOGO_LENGTH)}`;
    await expectAppError(setShopLogo(db, admin.id, huge), "کمتر از ۳۰۰ کیلوبایت");

    await setShopLogo(db, admin.id, null);
    expect((await getShopInfo(db)).logo).toBeNull();
  });
});

// ---------- creating quotes ----------

describe("quote creation and pricing on the server", () => {
  let firstQuoteId = "";
  let firstNumber = "";

  it("creates a draft quote with a year-based number and server totals", async () => {
    const issueDate = "2026-12-25";
    const created = await svc.createQuote(
      db,
      admin,
      quoteInput({
        issueDate,
        validUntil: "2027-01-05",
        notes: "  تحویل  فوری ",
        discountType: "amount",
        discountValue: "۱۰۰۰",
        lines: [
          line({
            quantity: "10",
            unitPrice: "1200",
            wastePercent: "10",
            discountPercent: "5",
            description: "",
            printSize: "70×100",
            paperType: "تحریر",
            grammage: "80",
            colorMode: "one",
            colorCount: "1",
            postPress: "برش",
          }),
        ],
      }),
    );
    firstQuoteId = created.id;
    firstNumber = created.number;
    const year = jalaliYear(issueDate);
    expect(created.number).toBe(`QT-${year}-0001`);
    expect(firstNumber).toMatch(/^QT-\d{4}-0001$/);

    const quote = (await svc.getQuote(db, created.id))!;
    expect(quote.status).toBe("draft");
    expect(quote.currency).toBe("toman");
    expect(quote.issueDate).toBe("2026-12-25");
    expect(quote.validUntil).toBe("2027-01-05");
    expect(quote.notes).toBe("تحویل فوری");
    expect(quote.customerName).toBe("مشتری الف");
    expect(quote.priceListName).toBe("لیست قیمت اصلی");
    expect(quote.createdByName).toBe("مدیر آزمایشی");

    // Line: 10 × 1.1 × 1200 × 0.95 = 12540
    expect(quote.lines).toHaveLength(1);
    const first = quote.lines[0];
    expect(first.itemCode).toMatch(/^ITM-/);
    expect(first.description).toBe("کاغذ تحریر ۸۰ گرم"); // empty description falls back to the item name
    expect(first.unit).toBe("sheet");
    expect(first.quantity).toBe(10);
    expect(first.listUnitPrice).toBe(1200);
    expect(first.unitPrice).toBe(1200);
    expect(first.priceReason).toBeNull();
    expect(first.wastePercent).toBe(10);
    expect(first.discountPercent).toBe(5);
    expect(first.amount).toBe(12540);
    expect(first.printSize).toBe("70×100");
    expect(first.paperType).toBe("تحریر");
    expect(first.grammage).toBe(80);
    expect(first.colorMode).toBe("one");
    expect(first.colorCount).toBe(1);
    expect(first.postPress).toBe("برش");

    // Totals: 12540 − 1000 = 11540; VAT 10% = 1154; total = 12694
    expect(quote.subtotal).toBe(12540);
    expect(quote.discountAmount).toBe(1000);
    expect(quote.taxRate).toBe(10);
    expect(quote.taxAmount).toBe(1154);
    expect(quote.total).toBe(12694);

    expect(quote.history).toHaveLength(1);
    expect(quote.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: "draft",
      changedByName: "مدیر آزمایشی",
    });
  });

  it("continues the sequence in the same year and starts again in a new year", async () => {
    const next = await svc.createQuote(db, admin, quoteInput({ issueDate: "2026-12-26" }));
    expect(next.number).toBe(`QT-${jalaliYear("2026-12-26")}-0002`);

    const nextYear = await svc.createQuote(db, admin, quoteInput({ issueDate: "2027-04-01" }));
    expect(nextYear.number).toBe(`QT-${jalaliYear("2027-04-01")}-0001`);
    expect(jalaliYear("2027-04-01")).not.toBe(jalaliYear("2026-12-26"));
  });

  it("uses the price of the selected price list and falls back to the base price", async () => {
    const wholesale = await svc.createQuote(
      db,
      admin,
      quoteInput({
        priceListId: wholesaleListId,
        lines: [
          line({ itemId: paperItemId, quantity: "20", unitPrice: "1000" }), // wholesale price
          line({ itemId: printItemId, quantity: "2", unitPrice: "1800" }), // no override → base price
        ],
      }),
    );
    const quote = (await svc.getQuote(db, wholesale.id))!;
    expect(quote.priceListName).toBe("قیمت عمده");
    expect(quote.lines[0].listUnitPrice).toBe(1000);
    expect(quote.lines[0].unitPrice).toBe(1000);
    expect(quote.lines[0].amount).toBe(20000);
    expect(quote.lines[1].listUnitPrice).toBe(1800);
    expect(quote.lines[1].amount).toBe(3600);
    expect(quote.subtotal).toBe(23600);
    expect(quote.taxAmount).toBe(2360);
    expect(quote.total).toBe(25960);

    // The default list ignores the wholesale override.
    const main = await svc.createQuote(db, admin, quoteInput());
    expect((await svc.getQuote(db, main.id))!.lines[0].listUnitPrice).toBe(1200);
  });

  it("needs a reason when the unit price is changed by hand", async () => {
    await expectAppError(
      svc.createQuote(
        db,
        admin,
        quoteInput({ lines: [line({ unitPrice: "1100", priceReason: "  " })] }),
      ),
      "دلیل تغییر قیمت را بنویسید",
    );

    const manual = await svc.createQuote(
      db,
      admin,
      quoteInput({ lines: [line({ unitPrice: "1100", priceReason: "توافق با مشتری" })] }),
    );
    const quote = (await svc.getQuote(db, manual.id))!;
    expect(quote.lines[0].listUnitPrice).toBe(1200);
    expect(quote.lines[0].unitPrice).toBe(1100);
    expect(quote.lines[0].priceReason).toBe("توافق با مشتری");
    expect(quote.lines[0].amount).toBe(11000);
    expect(quote.total).toBe(12100);
  });

  it("ignores an extra reason when the price equals the list price", async () => {
    const quote = await svc.createQuote(
      db,
      admin,
      quoteInput({ lines: [line({ priceReason: "چیزی" })] }),
    );
    expect((await svc.getQuote(db, quote.id))!.lines[0].priceReason).toBeNull();
  });

  it("rejects bad references and inactive items on new quotes", async () => {
    await expectAppError(
      svc.createQuote(db, admin, quoteInput({ customerId: "00000000-0000-0000-0000-000000000000" })),
      "مشتری انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createQuote(db, admin, quoteInput({ priceListId: "00000000-0000-0000-0000-000000000000" })),
      "لیست قیمت انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createQuote(
        db,
        admin,
        quoteInput({
          lines: [line(), line({ itemId: "00000000-0000-0000-0000-000000000000" })],
        }),
      ),
      "سطر 2: کالای انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createQuote(db, admin, quoteInput({ lines: [line({ itemId: inactiveItemId, unitPrice: "500" })] })),
      "غیرفعال",
    );
  });

  it("rejects a total discount larger than the subtotal and uses current VAT settings", async () => {
    await expectAppError(
      svc.createQuote(db, admin, quoteInput({ discountValue: "999999" })),
      "تخفیف کل بیشتر از جمع سطرهاست",
    );

    await setVatConfig(db, admin.id, { enabled: false, rate: 10 });
    const noVat = await svc.createQuote(
      db,
      admin,
      quoteInput({
        discountType: "percent",
        discountValue: "10",
        lines: [line({ quantity: "1", unitPrice: "1200" })],
      }),
    );
    let quote = (await svc.getQuote(db, noVat.id))!;
    expect(quote.discountValue).toBe(1000); // 10% stored as percent * 100
    expect(quote.discountAmount).toBe(120);
    expect(quote.taxRate).toBe(0);
    expect(quote.taxAmount).toBe(0);
    expect(quote.total).toBe(1080);

    await setVatConfig(db, admin.id, { enabled: true, rate: 10 });
    quote = (await svc.getQuote(db, noVat.id))!;
    expect(quote.taxRate).toBe(0); // the saved snapshot does not change

    // A new quote picks up the enabled VAT again.
    const withVat = await svc.createQuote(db, admin, quoteInput());
    expect((await svc.getQuote(db, withVat.id))!.taxRate).toBe(10);

    // Custom rate is used too.
    await setVatConfig(db, admin.id, { enabled: true, rate: 5 });
    const custom = await svc.createQuote(db, admin, quoteInput());
    expect((await svc.getQuote(db, custom.id))!.taxAmount).toBe(600);
    await setVatConfig(db, admin.id, { enabled: true, rate: 10 });
  });

  it("uses the quote's own currency and stores a copy of the totals", async () => {
    const quote = (await svc.getQuote(db, firstQuoteId))!;
    expect(quote.currency).toBe("toman");
    expect(quote.subtotal - quote.discountAmount + quote.taxAmount).toBe(quote.total);
  });
});

// ---------- editing ----------

describe("editing quotes", () => {
  let draftId = "";

  it("updates a draft, replaces its lines and keeps its number", async () => {
    const created = await svc.createQuote(
      db,
      admin,
      quoteInput({
        lines: [line({ quantity: "10", unitPrice: "1200" }), line({ itemId: printItemId, unitPrice: "1800", quantity: "1" })],
      }),
    );
    draftId = created.id;
    expect((await svc.getQuote(db, draftId))!.subtotal).toBe(12000 + 1800);

    const updated = await svc.updateQuote(
      db,
      admin,
      draftId,
      quoteInput({
        customerId: customerBId,
        lines: [line({ quantity: "5", unitPrice: "1200", wastePercent: "10" })],
      }),
    );
    expect(updated.number).toBe(created.number);

    const quote = (await svc.getQuote(db, draftId))!;
    expect(quote.customerId).toBe(customerBId);
    expect(quote.customerName).toBe("مشتری ب");
    expect(quote.lines).toHaveLength(1);
    expect(quote.lines[0].amount).toBe(6600); // 5 × 1.1 × 1200
    expect(quote.subtotal).toBe(6600);
    expect(quote.taxAmount).toBe(660);
    expect(quote.total).toBe(7260);
    expect(quote.updatedByName).toBe("مدیر آزمایشی");
    // Editing does not add a status history entry.
    expect(quote.history).toHaveLength(1);
  });

  it("blocks editing after the quote left the draft status", async () => {
    await setStatusAsAdmin(draftId, "sent");
    await expectAppError(
      svc.updateQuote(db, admin, draftId, quoteInput()),
      "فقط پیش‌فاکتور پیش‌نویس قابل ویرایش است",
    );

    // Returning to draft opens editing again.
    await svc.changeQuoteStatus(db, admin, draftId, "draft");
    const reopened = await svc.updateQuote(
      db,
      admin,
      draftId,
      quoteInput({ lines: [line({ quantity: "2", unitPrice: "1200" })] }),
    );
    expect(reopened.id).toBe(draftId);
    expect((await svc.getQuote(db, draftId))!.subtotal).toBe(2400);
  });

  it("rejects an unknown quote and a bad customer on update", async () => {
    await expectAppError(
      svc.updateQuote(db, admin, "00000000-0000-0000-0000-000000000000", quoteInput()),
      "پیش‌فاکتور پیدا نشد",
    );
    await expectAppError(
      svc.updateQuote(db, admin, draftId, quoteInput({ customerId: "00000000-0000-0000-0000-000000000000" })),
      "مشتری انتخاب‌شده پیدا نشد",
    );
  });

  it("still allows a draft line on an item that became inactive", async () => {
    const created = await svc.createQuote(
      db,
      admin,
      quoteInput({ lines: [line({ itemId: glossItemId, unitPrice: "35000", quantity: "1" })] }),
    );
    await catalog.updateItem(db, admin, glossItemId, {
      name: "سلفون مات",
      categoryId: (await catalog.listCategories(db)).find((c) => c.kind === "postpress")!.id,
      unit: "sqm",
      basePrice: "35000",
      workType: "سلفون",
      isActive: false,
    });
    await svc.updateQuote(
      db,
      admin,
      created.id,
      quoteInput({
        lines: [
          line({
            itemId: glossItemId,
            unitPrice: "35000",
            quantity: "2",
            postPress: "سلفون مات",
          }),
        ],
      }),
    );
    expect((await svc.getQuote(db, created.id))!.lines[0].amount).toBe(70000);

    // New quotes cannot use the inactive item anymore.
    await expectAppError(
      svc.createQuote(db, admin, quoteInput({ lines: [line({ itemId: glossItemId, unitPrice: "35000" })] })),
      "غیرفعال",
    );

    // Make it active again for the other tests.
    await catalog.updateItem(db, admin, glossItemId, {
      name: "سلفون مات",
      categoryId: (await catalog.listCategories(db)).find((c) => c.kind === "postpress")!.id,
      unit: "sqm",
      basePrice: "35000",
      workType: "سلفون",
      isActive: true,
    });
  });
});

/** Small helper: changes status as the admin, expects success. */
async function setStatusAsAdmin(quoteId: string, status: string) {
  return svc.changeQuoteStatus(db, admin, quoteId, status);
}

// ---------- status changes ----------

describe("status changes and history", () => {
  it("follows the allowed path and records each change with user and date", async () => {
    const created = await svc.createQuote(db, admin, quoteInput());
    const id = created.id;

    await expectAppError(svc.changeQuoteStatus(db, admin, id, "xxx"), "معتبر نیست");
    await expectAppError(svc.changeQuoteStatus(db, admin, id, "draft"), "عوض نشده است");
    await expectAppError(svc.changeQuoteStatus(db, admin, id, "expired"), "مجاز نیست");
    await expectAppError(
      svc.changeQuoteStatus(db, admin, "00000000-0000-0000-0000-000000000000", "sent"),
      "پیش‌فاکتور پیدا نشد",
    );

    expect(await svc.changeQuoteStatus(db, admin, id, "sent")).toBe("sent");
    expect(await svc.changeQuoteStatus(db, admin, id, "approved")).toBe("approved");
    // «converted» can only be set by converting the quote to an order.
    await expectAppError(svc.changeQuoteStatus(db, admin, id, "converted"), "فقط با تبدیل");
    expect((await svc.getQuote(db, id))!.status).toBe("approved");
    await expectAppError(svc.changeQuoteStatus(db, admin, id, "draft"), "مجاز نیست");

    const history = (await svc.getQuote(db, id))!.history;
    expect(history).toHaveLength(3);
    expect(history.map((h) => [h.fromStatus, h.toStatus])).toEqual([
      ["sent", "approved"],
      ["draft", "sent"],
      [null, "draft"],
    ]);
    expect(history.every((h) => h.changedByName === "مدیر آزمایشی")).toBe(true);
    expect(history.every((h) => h.changedAt instanceof Date)).toBe(true);
  });

  it("supports rejecting, expiring and reopening", async () => {
    const created = await svc.createQuote(db, admin, quoteInput());
    await svc.changeQuoteStatus(db, admin, created.id, "rejected");
    await svc.changeQuoteStatus(db, admin, created.id, "draft");
    await svc.changeQuoteStatus(db, admin, created.id, "sent");
    await svc.changeQuoteStatus(db, admin, created.id, "expired");
    expect(await svc.changeQuoteStatus(db, admin, created.id, "sent")).toBe("sent");
    expect(await svc.changeQuoteStatus(db, admin, created.id, "approved")).toBe("approved");
    expect(await svc.changeQuoteStatus(db, admin, created.id, "expired")).toBe("expired");
    expect((await svc.getQuote(db, created.id))!.history).toHaveLength(8);
  });
});

// ---------- duplicate ----------

describe("duplicate", () => {
  it("copies a quote into a new draft with a new number and today's date", async () => {
    await setVatConfig(db, admin.id, { enabled: true, rate: 10 });
    const source = await svc.createQuote(
      db,
      admin,
      quoteInput({
        issueDate: "2026-12-20",
        validUntil: "2026-12-30",
        notes: "شرایط تحویل",
        discountType: "percent",
        discountValue: "5",
        lines: [
          line({
            quantity: "10",
            unitPrice: "1200",
            wastePercent: "10",
            discountPercent: "5",
            printSize: "A4",
            colorMode: "two",
            colorCount: "4",
            postPress: "سلفون",
          }),
          line({ itemId: printItemId, quantity: "2", unitPrice: "1700", priceReason: "توافق" }),
        ],
      }),
    );
    await svc.changeQuoteStatus(db, admin, source.id, "sent");
    await svc.changeQuoteStatus(db, admin, source.id, "approved");

    await setVatConfig(db, admin.id, { enabled: true, rate: 5 });
    const copy = await svc.duplicateQuote(db, admin, source.id);
    await setVatConfig(db, admin.id, { enabled: true, rate: 10 });

    expect(copy.id).not.toBe(source.id);
    expect(copy.number).not.toBe(source.number);
    expect(copy.number).toBe(`QT-${jalaliYear(todayIsoDate())}-${copy.number.split("-")[2]}`);

    const original = (await svc.getQuote(db, source.id))!;
    const duplicated = (await svc.getQuote(db, copy.id))!;

    expect(duplicated.status).toBe("draft");
    expect(duplicated.issueDate).toBe(todayIsoDate());
    expect(duplicated.validUntil).toBeNull();
    expect(duplicated.customerId).toBe(original.customerId);
    expect(duplicated.priceListId).toBe(original.priceListId);
    expect(duplicated.notes).toBe("شرایط تحویل");
    expect(duplicated.discountType).toBe("percent");
    expect(duplicated.discountValue).toBe(original.discountValue);
    expect(duplicated.createdByName).toBe("مدیر آزمایشی");
    expect(duplicated.history).toHaveLength(1);
    expect(duplicated.history[0].toStatus).toBe("draft");

    expect(duplicated.lines).toHaveLength(2);
    const [first, second] = duplicated.lines;
    expect(first).toMatchObject({
      itemId: paperItemId,
      description: "کاغذ تحریر ۸۰ گرم",
      quantity: 10,
      listUnitPrice: 1200,
      unitPrice: 1200,
      priceReason: null,
      wastePercent: 10,
      discountPercent: 5,
      printSize: "A4",
      colorMode: "two",
      colorCount: 4,
      postPress: "سلفون",
    });
    expect(second).toMatchObject({
      itemId: printItemId,
      unitPrice: 1700,
      listUnitPrice: 1800,
      priceReason: "توافق",
    });

    // The copy is calculated again with the current 5% VAT.
    expect(duplicated.subtotal).toBe(first.amount + second.amount);
    expect(duplicated.taxRate).toBe(5);
    expect(duplicated.taxAmount).toBe(Math.round(((duplicated.subtotal - duplicated.discountAmount) * 5) / 100));
    expect(duplicated.total).toBe(duplicated.subtotal - duplicated.discountAmount + duplicated.taxAmount);

    // The source keeps its own 10% VAT snapshot and its approved status.
    expect(original.status).toBe("approved");
    expect(original.taxRate).toBe(10);

    // The copy is independent.
    await svc.updateQuote(db, admin, copy.id, quoteInput({ lines: [line()] }));
    expect((await svc.getQuote(db, source.id))!.lines).toHaveLength(2);
  });

  it("reports a missing quote", async () => {
    await expectAppError(
      svc.duplicateQuote(db, admin, "00000000-0000-0000-0000-000000000000"),
      "پیش‌فاکتور پیدا نشد",
    );
  });
});

// ---------- search, filters, pagination ----------

describe("search, filters and pagination", () => {
  let markerCustomerId = "";
  let markerNumbers: string[] = [];
  let markerIds: string[] = [];

  beforeAll(async () => {
    markerCustomerId = await insertCustomer("مشتری جستجو تست", { mobile: "09129999999" });
    markerNumbers = [];
    markerIds = [];
    for (let i = 1; i <= 12; i += 1) {
      const day = String(i).padStart(2, "0");
      const created = await svc.createQuote(
        db,
        admin,
        quoteInput({
          customerId: markerCustomerId,
          issueDate: `2026-11-${day}`,
          lines: [line({ quantity: "1", unitPrice: "1200" })],
        }),
      );
      markerNumbers.push(created.number);
      markerIds.push(created.id);
      if (i % 3 === 0) await svc.changeQuoteStatus(db, admin, created.id, "sent");
    }
  });

  it("paginates by 10 and sorts newest first", async () => {
    const page1 = await svc.listQuotes(db, { q: "مشتری جستجو تست", page: 1 });
    expect(page1.total).toBe(12);
    expect(page1.totalPages).toBe(2);
    expect(page1.items).toHaveLength(10);
    expect(page1.items[0].issueDate).toBe("2026-11-12");
    expect(page1.items[9].issueDate).toBe("2026-11-03");
    expect(page1.items.every((item) => item.customerName === "مشتری جستجو تست")).toBe(true);

    const page2 = await svc.listQuotes(db, { q: "مشتری جستجو تست", page: 2 });
    expect(page2.page).toBe(2);
    expect(page2.items.map((item) => item.issueDate)).toEqual(["2026-11-02", "2026-11-01"]);

    const tooFar = await svc.listQuotes(db, { q: "مشتری جستجو تست", page: 99 });
    expect(tooFar.page).toBe(2);

    const ids = new Set([...page1.items, ...page2.items].map((item) => item.id));
    expect(ids.size).toBe(12);
  });

  it("searches by quote number and customer name with Persian digits", async () => {
    const target = markerNumbers[4]; // 5th quote
    const byNumber = await svc.listQuotes(db, { q: target });
    expect(byNumber.total).toBe(1);
    expect(byNumber.items[0].id).toBe(markerIds[4]);

    const byPersianNumber = await svc.listQuotes(db, { q: toPersianDigits(target) });
    expect(byPersianNumber.total).toBe(1);
    expect(byPersianNumber.items[0].id).toBe(markerIds[4]);

    const byName = await svc.listQuotes(db, { q: "جستجو تست" });
    expect(byName.total).toBe(12);

    const byMobile = await svc.listQuotes(db, { q: "09129999999" });
    expect(byMobile.total).toBe(12);
  });

  it("filters by status and by an issue date range", async () => {
    const sent = await svc.listQuotes(db, { q: "مشتری جستجو تست", status: "sent", pageSize: 50 });
    expect(sent.total).toBe(4);
    expect(sent.items.every((item) => item.status === "sent")).toBe(true);

    const drafts = await svc.listQuotes(db, { q: "مشتری جستجو تست", status: "draft", pageSize: 50 });
    expect(drafts.total).toBe(8);

    const range = await svc.listQuotes(db, {
      q: "مشتری جستجو تست",
      from: "2026-11-05",
      to: "2026-11-08",
      pageSize: 50,
    });
    expect(range.total).toBe(4);
    expect(range.items.map((item) => item.issueDate)).toEqual([
      "2026-11-08",
      "2026-11-07",
      "2026-11-06",
      "2026-11-05",
    ]);

    const combined = await svc.listQuotes(db, {
      q: "مشتری جستجو تست",
      status: "sent",
      from: "2026-11-01",
      to: "2026-11-06",
    });
    expect(combined.total).toBe(2); // days 3 and 6
    expect(combined.items.map((item) => item.issueDate)).toEqual(["2026-11-06", "2026-11-03"]);

    // Unrelated dates exclude the bulk quotes.
    const outside = await svc.listQuotes(db, { from: "2026-11-01", to: "2026-11-30" });
    expect(outside.items.every((item) => item.issueDate.startsWith("2026-11-"))).toBe(true);

    // Bad dates are ignored.
    const badDates = await svc.listQuotes(db, { q: "مشتری جستجو تست", from: "bad", to: "2026-99-99" });
    expect(badDates.total).toBe(12);
  });

  it("treats LIKE wildcards in the search text as normal characters", async () => {
    expect((await svc.listQuotes(db, { q: "%" })).total).toBe(0);
    expect((await svc.listQuotes(db, { q: "_" })).total).toBe(0);
  });
});

// ---------- stats and form options ----------

describe("stats and form options", () => {
  it("counts open quotes and the totals of the current month", async () => {
    const stats = await svc.getQuoteStats(db);
    const all = (await svc.listQuotes(db, { pageSize: 100 })).items;
    const open = all.filter((item) => ["draft", "sent", "approved"].includes(item.status));
    expect(stats.openCount).toBe(open.length);

    const today = todayIsoDate();
    const monthStart = jalaliMonthStart(today);
    const thisMonth = all.filter(
      (item) =>
        item.issueDate >= monthStart &&
        item.issueDate <= today &&
        jalaliYearMonthKey(item.issueDate) === jalaliYearMonthKey(today),
    );
    expect(stats.monthCount).toBe(thisMonth.length);
    expect(stats.monthTotal).toBe(thisMonth.reduce((sum, item) => sum + item.total, 0));
    expect(stats.monthTotal).toBeGreaterThan(0);
    expect(stats.currency).toBe("toman");
  });

  it("provides customer and item options with every price list price", async () => {
    const customersList = await svc.listCustomerOptions(db);
    expect(customersList.some((c) => c.id === customerAId && c.name === "مشتری الف")).toBe(true);

    const items = await svc.listQuoteItemOptions(db);
    expect(items.some((item) => item.id === inactiveItemId)).toBe(false);
    const paper = items.find((item) => item.id === paperItemId)!;
    expect(paper.prices[mainListId]).toBe(1200);
    expect(paper.prices[wholesaleListId]).toBe(1000);
    const print = items.find((item) => item.id === printItemId)!;
    expect(print.prices[wholesaleListId]).toBe(1800); // falls back to the base price
    expect(paper.paperType).toBe("تحریر");
    expect(paper.workType).toBeNull();
  });

  it("formats Persian dates for display", () => {
    expect(formatJalaliDate("2025-12-25")).toBe("۴ دی ۱۴۰۴");
    expect(formatJalaliDate(null)).toBe("—");
    expect(formatJalaliDate("bad")).toBe("—");
    expect(addDaysIso("2026-12-25", 7)).toBe("2027-01-01");
    expect(jalaliMonthStart("2026-12-25")).toBe("2026-12-22");
  });
});
