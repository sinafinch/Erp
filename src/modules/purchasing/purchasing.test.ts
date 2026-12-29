import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import * as catalogSvc from "@/modules/catalog/service";
import * as inventorySvc from "@/modules/inventory/service";
import { roundQuantity } from "@/modules/inventory/format";
import { computePurchaseLineAmount, computePurchaseTotals } from "./pricing";
import * as svc from "./service";
import type { PurchasingActor } from "./service";
import {
  allowedPurchaseTransitions,
  canPurchaseTransition,
  isPurchaseStatus,
  parseInvoiceLinesJson,
  parsePurchaseMoney,
  parsePurchasePercent,
  purchaseStatusLabel,
  validateInvoiceInput,
  validateSupplierInput,
  type InvoiceFormRaw,
  type InvoiceLineFormRaw,
} from "./validation";

let handle: DbHandle;
let db: Db;

let admin: PurchasingActor;
let manager: PurchasingActor;
let operator: PurchasingActor;
let viewer: PurchasingActor;
let receiver: PurchasingActor;
let managerOnly: PurchasingActor;

const ADMIN_EMAIL = "admin@test.local";
const MANAGER_EMAIL = "manager@buy.test";
const OPERATOR_EMAIL = "operator@buy.test";

let mainWarehouse = "";
let hallWarehouse = "";
let oldWarehouse = "";

let paperId = "";
let inkId = "";
let serviceId = "";
let inactiveItemId = "";
let buyAId = "";
let buyBId = "";

let supA = "";
let supB = "";
let supRep = "";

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

function line(overrides: Partial<InvoiceLineFormRaw> = {}): InvoiceLineFormRaw {
  return {
    id: "",
    itemId: paperId,
    description: "",
    quantity: "100",
    unitPrice: "1200",
    discountPercent: "0",
    warehouseId: "",
    ...overrides,
  };
}

function invRaw(overrides: Partial<InvoiceFormRaw> = {}): InvoiceFormRaw {
  return {
    supplierId: supA,
    supplierInvoiceNumber: "",
    invoiceDate: "2026-12-26",
    warehouseId: mainWarehouse,
    notes: "",
    discountAmount: "",
    taxRate: "",
    lines: [line()],
    ...overrides,
  };
}

async function stock(itemId: string, warehouseId: string): Promise<number> {
  return roundQuantity(await inventorySvc.getStock(db, itemId, warehouseId));
}

async function invoiceTxs(invoiceId: string) {
  return (await inventorySvc.listTransactions(db, { purchaseInvoiceId: invoiceId, pageSize: 100 })).rows;
}

async function createInvoice(overrides: Partial<InvoiceFormRaw> = {}, actor: PurchasingActor = manager) {
  return svc.createPurchaseInvoice(db, actor, invRaw(overrides));
}

async function receive(invoiceId: string, actor: PurchasingActor = manager, receivedDate = "") {
  return svc.changePurchaseStatus(db, actor, invoiceId, "received", { receivedDate });
}

async function stockIn(itemId: string, warehouseId: string, quantity: string, type = "in") {
  await inventorySvc.createTransaction(db, admin, {
    itemId,
    warehouseId,
    type,
    quantity,
    countedQuantity: "",
    occurredOn: todayIsoDate(),
    note: "گردش آزمایشی خرید",
    orderId: "",
    jobId: "",
  });
}

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, { adminName: "مدیر آزمایشی", adminEmail: ADMIN_EMAIL, adminPassword: "Admin@12345" });

  const adminUser = (await listUsers(db)).find((user) => user.email === ADMIN_EMAIL)!;
  admin = { id: adminUser.id, fullName: adminUser.fullName, permissions: ALL_PERMISSIONS };

  const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
  const managerUser = await createUser(db, {
    fullName: "مدیر خرید تست",
    email: MANAGER_EMAIL,
    password: "User@12345",
    roleId: managerRole.id,
  });
  manager = { id: managerUser.id, fullName: managerUser.fullName, permissions: managerRole.permissions };

  const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
  const operatorUser = await createUser(db, {
    fullName: "اپراتور تست",
    email: OPERATOR_EMAIL,
    password: "User@12345",
    roleId: operatorRole.id,
  });
  operator = { id: operatorUser.id, fullName: operatorUser.fullName, permissions: operatorRole.permissions };

  viewer = { id: operator.id, fullName: operator.fullName, permissions: ["purchasing.view"] };
  receiver = {
    id: operator.id,
    fullName: "گیرنده کالا",
    permissions: ["purchasing.view", "purchasing.receive"],
  };
  managerOnly = {
    id: manager.id,
    fullName: manager.fullName,
    permissions: ["purchasing.view", "purchasing.manage"],
  };

  const warehouses = await inventorySvc.listWarehouses(db);
  mainWarehouse = warehouses.find((warehouse) => warehouse.name === "انبار اصلی")!.id;
  const hall = await inventorySvc.createWarehouse(db, admin, {
    name: "انبار سالن چاپ",
    description: "انبار دوم",
  });
  hallWarehouse = hall.id;
  const old = await inventorySvc.createWarehouse(db, admin, {
    name: "انبار قدیمی",
    description: "برای تست غیرفعال",
  });
  oldWarehouse = old.id;
  await inventorySvc.setWarehouseActive(db, admin, oldWarehouse, false);

  const categories = await catalogSvc.listCategories(db);
  const paperCategory = categories.find((category) => category.kind === "paper")!;
  const generalCategory = categories.find((category) => category.kind === "general")!;
  const catalogActor = { id: admin.id, fullName: admin.fullName };

  paperId = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کاغذ تحریر خرید",
      categoryId: paperCategory.id,
      unit: "sheet",
      basePrice: "1200",
      trackInventory: true,
      minStock: "100",
      isActive: true,
    })
  ).id;
  inkId = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "مرکب خرید",
      categoryId: generalCategory.id,
      unit: "kg",
      basePrice: "50000",
      trackInventory: true,
      minStock: "5",
      isActive: true,
    })
  ).id;
  serviceId = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "خدمات برش خرید",
      categoryId: generalCategory.id,
      unit: "piece",
      basePrice: "10000",
      isActive: true,
    })
  ).id;
  inactiveItemId = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کالای غیرفعال خرید",
      categoryId: generalCategory.id,
      unit: "piece",
      basePrice: "5000",
      isActive: false,
    })
  ).id;
  buyAId = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کالای کم‌موجود خرید",
      categoryId: generalCategory.id,
      unit: "piece",
      basePrice: "2000",
      trackInventory: true,
      minStock: "10",
      isActive: true,
    })
  ).id;
  buyBId = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کالای پرمصرف خرید",
      categoryId: generalCategory.id,
      unit: "piece",
      basePrice: "3000",
      trackInventory: true,
      minStock: "1",
      isActive: true,
    })
  ).id;
  await stockIn(buyBId, mainWarehouse, "5");

  supA = (
    await svc.createSupplier(db, manager, {
      type: "company",
      name: "کاغذ پارس",
      economicCode: "۱۰۱۰۱۲۳۴۵۶۷",
      contactPerson: "رضا احمدی",
      phone: "02133445566",
      mobile: "۰۹۱۲۱۱۱۲۲۳۳",
      email: "Sales@PaperPars.example",
      city: "تهران",
      address: "خیابان آزادی",
      paymentTerms: "چک ۳۰ روزه",
      notes: "تأمین‌کننده اصلی کاغذ",
      isActive: true,
      itemIds: [paperId, inkId],
    })
  ).id;
  supB = (
    await svc.createSupplier(db, manager, {
      type: "individual",
      name: "حسن مرکب‌فروش",
      city: "کرج",
      isActive: false,
    })
  ).id;
  supRep = (
    await svc.createSupplier(db, manager, {
      type: "individual",
      name: "تأمین‌کننده گزارش",
      city: "اصفهان",
    })
  ).id;
});

afterAll(async () => {
  await handle.close();
});

// ---------- pure pricing, validation and statuses ----------

describe("pricing (pure)", () => {
  it("computes line amounts with line discount and half-up rounding", () => {
    expect(computePurchaseLineAmount({ quantity: 100, unitPrice: 1200, discountPercent: 0 })).toBe(120000);
    expect(computePurchaseLineAmount({ quantity: 2, unitPrice: 50000, discountPercent: 10 })).toBe(90000);
    expect(computePurchaseLineAmount({ quantity: 2.5, unitPrice: 1200, discountPercent: 0 })).toBe(3000);
    expect(computePurchaseLineAmount({ quantity: 1, unitPrice: 333, discountPercent: 10 })).toBe(300); // 299.7
    expect(computePurchaseLineAmount({ quantity: 1, unitPrice: 5, discountPercent: 0 })).toBe(5);
    expect(computePurchaseLineAmount({ quantity: 0.5, unitPrice: 1, discountPercent: 0 })).toBe(1); // 0.5 → 1
    expect(computePurchaseLineAmount({ quantity: 1, unitPrice: 105, discountPercent: 9.5 })).toBe(95); // 95.025
  });

  it("computes invoice totals with discount and tax", () => {
    const totals = computePurchaseTotals({
      lines: [
        { quantity: 100, unitPrice: 1200, discountPercent: 0 },
        { quantity: 2, unitPrice: 50000, discountPercent: 10 },
        { quantity: 1, unitPrice: 10000, discountPercent: 0 },
      ],
      discountAmount: 20000,
      taxRate: 10,
    });
    expect(totals.lineAmounts).toEqual([120000, 90000, 10000]);
    expect(totals.subtotal).toBe(220000);
    expect(totals.discountAmount).toBe(20000);
    expect(totals.taxable).toBe(200000);
    expect(totals.taxRate).toBe(10);
    expect(totals.taxAmount).toBe(20000);
    expect(totals.total).toBe(220000);

    const custom = computePurchaseTotals({
      lines: [{ quantity: 1, unitPrice: 1000, discountPercent: 0 }],
      discountAmount: 0,
      taxRate: 9.5,
    });
    expect(custom.taxAmount).toBe(95);
    expect(custom.total).toBe(1095);

    // 10% of 5 is 0.5 → rounds half-up to 1.
    const small = computePurchaseTotals({
      lines: [{ quantity: 1, unitPrice: 5, discountPercent: 0 }],
      discountAmount: 0,
      taxRate: 10,
    });
    expect(small.taxAmount).toBe(1);
    expect(small.total).toBe(6);

    // Never discount more than the subtotal.
    const clamped = computePurchaseTotals({
      lines: [{ quantity: 1, unitPrice: 1000, discountPercent: 0 }],
      discountAmount: 5000,
      taxRate: 0,
    });
    expect(clamped.discountAmount).toBe(1000);
    expect(clamped.total).toBe(0);
  });
});

describe("validation and statuses (pure)", () => {
  it("validates supplier input", () => {
    const ok = validateSupplierInput({
      type: "company",
      name: "  شرکت  نمونه ",
      economicCode: "۱۰۱۰۱۲۳۴۵۶۷",
      mobile: "+98 912 111 2233",
      email: "INFO@Example.COM",
      itemIds: ["a", "a", "b"],
    });
    expect(ok.name).toBe("شرکت نمونه");
    expect(ok.economicCode).toBe("10101234567");
    expect(ok.mobile).toBe("09121112233");
    expect(ok.email).toBe("info@example.com");
    expect(ok.itemIds).toEqual(["a", "b"]);
    expect(ok.isActive).toBe(true);

    // Economic code is kept only for companies.
    const individual = validateSupplierInput({
      type: "individual",
      name: "حسن",
      economicCode: "1234567890",
    });
    expect(individual.economicCode).toBeNull();

    expect(() => validateSupplierInput({ name: "الف" })).toThrow("نوع تأمین‌کننده");
    expect(() => validateSupplierInput({ type: "individual", name: " " })).toThrow("نام و نام خانوادگی");
    expect(() => validateSupplierInput({ type: "company", name: "ا" })).toThrow("حداقل ۲");
    expect(() =>
      validateSupplierInput({ type: "company", name: "شرکت الف", economicCode: "123" }),
    ).toThrow("۱۰ تا ۱۴ رقم");
    expect(() => validateSupplierInput({ type: "individual", name: "حسن", mobile: "12345" })).toThrow(
      "موبایل معتبر نیست",
    );
    expect(() => validateSupplierInput({ type: "individual", name: "حسن", phone: "12" })).toThrow(
      "تلفن معتبر نیست",
    );
    expect(() => validateSupplierInput({ type: "individual", name: "حسن", email: "bad" })).toThrow(
      "ایمیل معتبر نیست",
    );
    expect(validateSupplierInput({ type: "individual", name: "حسن", isActive: false }).isActive).toBe(false);
  });

  it("validates invoice input", () => {
    const raw = invRaw({
      supplierInvoiceNumber: " 4582 ",
      discountAmount: "۲۰٬۰۰۰",
      taxRate: "۹٫۵",
      lines: [
        line({ description: "  کاغذ A4  ", discountPercent: "۱۰", warehouseId: hallWarehouse }),
        line({ itemId: inkId, quantity: "۲٫۵", unitPrice: "50,000", discountPercent: "" }),
      ],
    });
    const data = validateInvoiceInput(raw);
    expect(data.supplierInvoiceNumber).toBe("4582");
    expect(data.discountAmount).toBe(20000);
    expect(data.taxRate).toBe(9.5);
    expect(data.lines).toHaveLength(2);
    expect(data.lines[0]).toMatchObject({
      id: null,
      description: "کاغذ A4",
      quantity: 100,
      unitPrice: 1200,
      discountPercent: 10,
      warehouseId: hallWarehouse,
    });
    expect(data.lines[1]).toMatchObject({
      quantity: 2.5,
      unitPrice: 50000,
      discountPercent: 0,
      warehouseId: null,
    });

    // Empty tax rate means «use the VAT percent of the settings».
    expect(validateInvoiceInput(invRaw({ taxRate: "" })).taxRate).toBeNull();

    expect(() => validateInvoiceInput(invRaw({ supplierId: "" }))).toThrow("تأمین‌کننده را انتخاب کنید");
    expect(() => validateInvoiceInput(invRaw({ warehouseId: "" }))).toThrow("انبار پیش‌فرض");
    expect(() => validateInvoiceInput(invRaw({ invoiceDate: "2026-13-40" }))).toThrow("تاریخ فاکتور");
    expect(() => validateInvoiceInput(invRaw({ lines: [] }))).toThrow("حداقل یک سطر");
    expect(() => validateInvoiceInput(invRaw({ discountAmount: "abc" }))).toThrow("تخفیف کل");
    expect(() => validateInvoiceInput(invRaw({ discountAmount: "-5" }))).toThrow("تخفیف کل");
    expect(() => validateInvoiceInput(invRaw({ taxRate: "101" }))).toThrow("مالیات");
    expect(() => validateInvoiceInput(invRaw({ taxRate: "1.234" }))).toThrow("دو رقم اعشار");
    expect(() => validateInvoiceInput(invRaw({ lines: [line({ itemId: "" })] }))).toThrow("کالا را انتخاب کنید");
    expect(() => validateInvoiceInput(invRaw({ lines: [line({ quantity: "0" })] }))).toThrow("بیشتر از صفر");
    expect(() => validateInvoiceInput(invRaw({ lines: [line({ quantity: "1.2345" })] }))).toThrow("سه رقم اعشار");
    expect(() => validateInvoiceInput(invRaw({ lines: [line({ unitPrice: "12.5" })] }))).toThrow("عدد صحیح");
    expect(() => validateInvoiceInput(invRaw({ lines: [line({ unitPrice: "" })] }))).toThrow("قیمت واحد");
    expect(() => validateInvoiceInput(invRaw({ lines: [line({ discountPercent: "120" })] }))).toThrow("۱۰۰");
    expect(() =>
      validateInvoiceInput(invRaw({ lines: [line(), line(), line({ quantity: "x" })] })),
    ).toThrow("سطر ۳");
  });

  it("parses the lines JSON of the invoice form", () => {
    expect(parseInvoiceLinesJson("")).toEqual([]);
    const parsed = parseInvoiceLinesJson(
      JSON.stringify([{ id: "l1", itemId: "i1", quantity: 2, unitPrice: 500, extra: "x" }]),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: "l1",
      itemId: "i1",
      description: "",
      quantity: "2",
      unitPrice: "500",
      discountPercent: "",
      warehouseId: "",
    });
    expect(() => parseInvoiceLinesJson("{bad")).toThrow("خوانده نشد");
    expect(() => parseInvoiceLinesJson("{}")).toThrow("خوانده نشد");
  });

  it("parses money and percent helpers", () => {
    expect(parsePurchaseMoney("", "تخفیف", true)).toBe(0);
    expect(parsePurchaseMoney("۰", "تخفیف")).toBe(0);
    expect(parsePurchaseMoney("۱٬۲۵۰", "قیمت")).toBe(1250);
    expect(() => parsePurchaseMoney("", "قیمت")).toThrow("وارد کنید");
    expect(parsePurchasePercent("۱۰۰", "مالیات")).toBe(100);
    expect(parsePurchasePercent("۹٫۵", "مالیات")).toBe(9.5);
    expect(() => parsePurchasePercent("-1", "مالیات")).toThrow("۰ تا ۱۰۰");
  });

  it("keeps status transitions on the allowed paths", () => {
    expect(purchaseStatusLabel("draft")).toBe("پیش‌نویس");
    expect(purchaseStatusLabel("ordered")).toBe("سفارش خرید");
    expect(purchaseStatusLabel("received")).toBe("دریافت‌شده");
    expect(purchaseStatusLabel("cancelled")).toBe("لغو‌شده");
    expect(isPurchaseStatus("ordered")).toBe(true);
    expect(isPurchaseStatus("other")).toBe(false);

    expect(allowedPurchaseTransitions("draft")).toEqual(["ordered", "received", "cancelled"]);
    expect(allowedPurchaseTransitions("ordered")).toEqual(["received", "cancelled", "draft"]);
    expect(allowedPurchaseTransitions("received")).toEqual(["cancelled"]);
    expect(allowedPurchaseTransitions("cancelled")).toEqual([]);
    expect(canPurchaseTransition("received", "cancelled")).toBe(true);
    expect(canPurchaseTransition("received", "ordered")).toBe(false);
    expect(canPurchaseTransition("cancelled", "draft")).toBe(false);
    expect(canPurchaseTransition("draft", "draft")).toBe(false);
  });
});

describe("permissions of the default roles", () => {
  it("gives manager all purchasing permissions and operator view + receive", async () => {
    const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
    expect(managerRole.permissions).toEqual(
      expect.arrayContaining(["purchasing.view", "purchasing.manage", "purchasing.receive"]),
    );
    const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
    expect(operatorRole.permissions).toEqual(
      expect.arrayContaining(["purchasing.view", "purchasing.receive"]),
    );
    expect(operatorRole.permissions).not.toContain("purchasing.manage");
    expect(admin.permissions).toEqual(expect.arrayContaining(["purchasing.manage"]));
  });
});

// ---------- suppliers ----------

describe("suppliers", () => {
  it("creates suppliers with unique SUP codes", async () => {
    const list = await svc.listSuppliers(db, { pageSize: 100 });
    const codes = list.items.map((item) => item.code).sort();
    expect(codes).toEqual(expect.arrayContaining(["SUP-0001", "SUP-0002"]));
    // Each code is unique.
    expect(new Set(codes).size).toBe(codes.length);

    const created = await svc.createSupplier(db, manager, {
      type: "company",
      name: "شرکت جدید تست",
    });
    expect(created.code).toMatch(/^SUP-\d{4}$/);
    const first = list.items.find((item) => item.id === supA)!;
    expect(first.code).toBe("SUP-0001");
    const second = list.items.find((item) => item.id === supB)!;
    expect(second.code).toBe("SUP-0002");
  });

  it("normalizes fields and keeps the supplied items", async () => {
    const detail = await svc.getSupplier(db, supA);
    expect(detail).not.toBeNull();
    expect(detail!.name).toBe("کاغذ پارس");
    expect(detail!.type).toBe("company");
    expect(detail!.economicCode).toBe("10101234567");
    expect(detail!.mobile).toBe("09121112233");
    expect(detail!.email).toBe("sales@paperpars.example");
    expect(detail!.paymentTerms).toBe("چک ۳۰ روزه");
    expect(detail!.items.map((item) => item.itemId).sort()).toEqual([paperId, inkId].sort());
    expect(detail!.createdByName).toBe(manager.fullName);
    expect(detail!.isActive).toBe(true);

    expect(await svc.getSupplier(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("updates a supplier and replaces its items", async () => {
    const created = await svc.createSupplier(db, manager, {
      type: "company",
      name: "تأمین‌کننده قابل ویرایش",
      economicCode: "1234567890",
      itemIds: [paperId],
    });
    const updated = await svc.updateSupplier(db, manager, created.id, {
      type: "individual",
      name: "تأمین‌کننده ویرایش‌شده",
      economicCode: "1234567890",
      mobile: "09120000001",
      city: "شیراز",
      itemIds: [inkId, serviceId],
      isActive: false,
    });
    expect(updated.code).toBe(created.code);
    const detail = (await svc.getSupplier(db, created.id))!;
    expect(detail.name).toBe("تأمین‌کننده ویرایش‌شده");
    expect(detail.type).toBe("individual");
    expect(detail.economicCode).toBeNull();
    expect(detail.city).toBe("شیراز");
    expect(detail.isActive).toBe(false);
    expect(detail.items.map((item) => item.itemId).sort()).toEqual([inkId, serviceId].sort());

    await expectAppError(
      svc.updateSupplier(db, manager, "00000000-0000-0000-0000-000000000000", {
        type: "individual",
        name: "نام",
      }),
      "پیدا نشد",
    );
  });

  it("rejects unknown items and missing permissions", async () => {
    await expectAppError(
      svc.createSupplier(db, manager, {
        type: "individual",
        name: "تأمین‌کننده بد",
        itemIds: ["00000000-0000-0000-0000-000000000000"],
      }),
      "کالای انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createSupplier(db, operator, { type: "individual", name: "اپراتور" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createSupplier(db, receiver, { type: "individual", name: "گیرنده" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createSupplier(db, viewer, { type: "individual", name: "بیننده" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.updateSupplier(db, receiver, supA, { type: "individual", name: "نام" }),
      "دسترسی ندارید",
    );
  });

  it("searches, filters and paginates suppliers", async () => {
    for (let i = 1; i <= 12; i += 1) {
      await svc.createSupplier(db, manager, {
        type: "individual",
        name: `تأمین‌کننده تست ${String(i).padStart(2, "0")}`,
        city: "قم",
        mobile: `091200001${String(i).padStart(2, "0")}`,
      });
    }

    const byName = await svc.listSuppliers(db, { q: "تأمین‌کننده تست", pageSize: 5 });
    expect(byName.total).toBe(12);
    expect(byName.totalPages).toBe(3);
    expect(byName.items).toHaveLength(5);
    const page3 = await svc.listSuppliers(db, { q: "تأمین‌کننده تست", pageSize: 5, page: 3 });
    expect(page3.page).toBe(3);
    expect(page3.items).toHaveLength(2);
    // Page too high falls back to the last page.
    const page99 = await svc.listSuppliers(db, { q: "تأمین‌کننده تست", pageSize: 5, page: 99 });
    expect(page99.page).toBe(3);

    const byCode = await svc.listSuppliers(db, { q: "SUP-0001" });
    expect(byCode.items.map((item) => item.id)).toEqual([supA]);
    const byCodePersian = await svc.listSuppliers(db, { q: "sup-۰۰۰۲" });
    expect(byCodePersian.items.map((item) => item.id)).toContain(supB);

    const byCity = await svc.listSuppliers(db, { q: "کرج" });
    expect(byCity.items.map((item) => item.id)).toContain(supB);

    const companies = await svc.listSuppliers(db, { type: "company", pageSize: 100 });
    expect(companies.items.length).toBeGreaterThan(0);
    expect(companies.items.every((item) => item.type === "company")).toBe(true);

    const inactive = await svc.listSuppliers(db, { status: "inactive", pageSize: 100 });
    expect(inactive.items.map((item) => item.id)).toContain(supB);
    expect(inactive.items.every((item) => item.isActive === false)).toBe(true);

    const active = await svc.listSuppliers(db, { status: "active", pageSize: 100 });
    expect(active.items.map((item) => item.id)).toContain(supA);
    expect(active.items.every((item) => item.isActive)).toBe(true);

    const noMatch = await svc.listSuppliers(db, { q: "چیزی که نیست" });
    expect(noMatch.total).toBe(0);
    expect(noMatch.totalPages).toBe(1);
  });

  it("lists supplier options for the invoice form", async () => {
    const options = await svc.listSupplierOptions(db);
    expect(options.find((item) => item.id === supA)).toMatchObject({
      code: "SUP-0001",
      name: "کاغذ پارس",
      isActive: true,
      paymentTerms: "چک ۳۰ روزه",
    });
    expect(options.find((item) => item.id === supB)!.isActive).toBe(false);
  });
});

// ---------- invoice creation, totals and validation ----------

describe("purchase invoice creation and totals", () => {
  it("numbers invoices per Persian year", async () => {
    const y1405a = await createInvoice({ invoiceDate: "2026-12-26" });
    const y1405b = await createInvoice({ invoiceDate: "2026-12-27" });
    const y1406 = await createInvoice({ invoiceDate: "2027-03-25" });
    const y1407 = await createInvoice({ invoiceDate: "2028-03-25" });
    expect(y1405a.number).toBe("PO-1405-0001");
    expect(y1405b.number).toBe("PO-1405-0002");
    expect(y1406.number).toBe("PO-1406-0001");
    expect(y1407.number).toBe("PO-1407-0001");
  });

  it("saves a draft with server-side totals and per-line warehouses", async () => {
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      supplierInvoiceNumber: "4582",
      discountAmount: "20000",
      notes: "خرید ماه",
      lines: [
        line({ quantity: "100", unitPrice: "1200" }),
        line({ itemId: inkId, quantity: "2", unitPrice: "50000", discountPercent: "10", warehouseId: hallWarehouse }),
        line({ itemId: serviceId, quantity: "1", unitPrice: "10000", description: "برش کاغذ" }),
      ],
    });
    expect(created.number).toMatch(/^PO-1405-\d{4}$/);

    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("draft");
    expect(detail.supplierName).toBe("کاغذ پارس");
    expect(detail.supplierCode).toBe("SUP-0001");
    expect(detail.supplierInvoiceNumber).toBe("4582");
    expect(detail.warehouseName).toBe("انبار اصلی");
    expect(detail.notes).toBe("خرید ماه");
    expect(detail.currency).toBe("toman");
    expect(detail.subtotal).toBe(220000);
    expect(detail.discountAmount).toBe(20000);
    expect(detail.taxRate).toBe(10); // default VAT percent of the settings
    expect(detail.taxAmount).toBe(20000);
    expect(detail.total).toBe(220000);

    expect(detail.lines).toHaveLength(3);
    expect(detail.lines[0]).toMatchObject({
      itemId: paperId,
      description: "کاغذ تحریر خرید", // default description = item name
      unit: "sheet",
      warehouseId: mainWarehouse,
      warehouseName: "انبار اصلی",
      quantity: 100,
      unitPrice: 1200,
      discountPercent: 0,
      amount: 120000,
      trackInventory: true,
    });
    expect(detail.lines[1]).toMatchObject({
      itemId: inkId,
      warehouseId: hallWarehouse,
      warehouseName: "انبار سالن چاپ",
      amount: 90000,
      discountPercent: 10,
      trackInventory: true,
    });
    expect(detail.lines[2]).toMatchObject({
      itemId: serviceId,
      description: "برش کاغذ",
      warehouseId: mainWarehouse,
      amount: 10000,
      trackInventory: false,
    });

    // A draft has no inventory effect.
    expect(await invoiceTxs(created.id)).toHaveLength(0);
    expect(await stock(paperId, mainWarehouse)).toBe(0);

    // Status history: the first entry is the draft creation.
    expect(detail.history).toHaveLength(1);
    expect(detail.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: "draft",
      changedByName: manager.fullName,
    });
  });

  it("uses the invoice tax rate when it is given", async () => {
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      taxRate: "5",
      discountAmount: "0",
      lines: [line({ quantity: "10", unitPrice: "1200" })],
    });
    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.subtotal).toBe(12000);
    expect(detail.taxRate).toBe(5);
    expect(detail.taxAmount).toBe(600);
    expect(detail.total).toBe(12600);

    const zeroTax = await createInvoice({
      invoiceDate: "2026-12-26",
      taxRate: "0",
      lines: [line({ quantity: "10", unitPrice: "1200", discountPercent: "10" })],
    });
    const zero = (await svc.getPurchaseInvoice(db, zeroTax.id))!;
    expect(zero.subtotal).toBe(10800);
    expect(zero.taxRate).toBe(0);
    expect(zero.taxAmount).toBe(0);
    expect(zero.total).toBe(10800);
  });

  it("rejects invalid invoices on the server", async () => {
    const baseRaws = invRaw({ invoiceDate: "2026-12-26" });
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, {
        ...baseRaws,
        supplierId: "00000000-0000-0000-0000-000000000000",
      }),
      "تأمین‌کننده انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, { ...baseRaws, lines: [] }),
      "حداقل یک سطر",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, {
        ...baseRaws,
        lines: [line({ quantity: "1", unitPrice: "1000" })],
        discountAmount: "5000",
      }),
      "تخفیف کل بیشتر از جمع سطرهاست",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, {
        ...baseRaws,
        lines: [line({ itemId: "00000000-0000-0000-0000-000000000000" })],
      }),
      "کالای انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, { ...baseRaws, lines: [line({ itemId: inactiveItemId })] }),
      "غیرفعال است",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, {
        ...baseRaws,
        lines: [line({ warehouseId: "00000000-0000-0000-0000-000000000000" })],
      }),
      "انبار انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, { ...baseRaws, warehouseId: oldWarehouse }),
      "غیرفعال است",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, manager, {
        ...baseRaws,
        warehouseId: oldWarehouse,
        lines: [line({ itemId: serviceId })],
      }),
      "غیرفعال است",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, receiver, baseRaws),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, operator, baseRaws),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createPurchaseInvoice(db, viewer, baseRaws),
      "دسترسی ندارید",
    );
  });
});

// ---------- receiving and the inventory link ----------

describe("receiving a purchase invoice", () => {
  it("creates one «in» transaction per tracked line in the line warehouse", async () => {
    // Use a fresh tracked item so the stock numbers of this test are isolated.
    const categories = await catalogSvc.listCategories(db);
    const general = categories.find((category) => category.kind === "general")!;
    const fresh = await catalogSvc.createItem(db, admin, {
      name: "کالای دریافت تست",
      categoryId: general.id,
      unit: "piece",
      basePrice: "4000",
      trackInventory: true,
      minStock: "0",
      isActive: true,
    });
    const freshUntracked = await catalogSvc.createItem(db, admin, {
      name: "خدمت دریافت تست",
      categoryId: general.id,
      unit: "piece",
      basePrice: "9000",
      isActive: true,
    });

    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      supplierInvoiceNumber: "R-100",
      lines: [
        line({ itemId: fresh.id, quantity: "25", unitPrice: "4000" }),
        line({ itemId: fresh.id, quantity: "10", unitPrice: "4000", warehouseId: hallWarehouse }),
        line({ itemId: freshUntracked.id, quantity: "3", unitPrice: "9000" }),
      ],
    });
    const detailDraft = (await svc.getPurchaseInvoice(db, created.id))!;
    const [lineMain, lineHall, lineUntracked] = detailDraft.lines;

    // Draft → ordered: still no inventory effect, but «awaiting goods».
    await svc.changePurchaseStatus(db, manager, created.id, "ordered", { note: "سفارش داده شد" });
    expect(await invoiceTxs(created.id)).toHaveLength(0);
    expect(await stock(fresh.id, mainWarehouse)).toBe(0);
    expect(await stock(fresh.id, hallWarehouse)).toBe(0);
    const orderedList = await svc.listPurchaseInvoices(db, { status: "ordered", pageSize: 100 });
    expect(orderedList.items.map((item) => item.id)).toContain(created.id);
    expect(orderedList.items.every((item) => item.status === "ordered")).toBe(true);

    // The receiver (purchasing.receive only) records the receipt.
    const status = await receive(created.id, receiver, "2026-12-24");
    expect(status).toBe("received");

    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("received");
    expect(detail.receivedDate).toBe("2026-12-24");

    const txs = await invoiceTxs(created.id);
    expect(txs).toHaveLength(2); // the untracked line creates no transaction

    const mainTx = txs.find((tx) => tx.purchaseInvoiceItemId === lineMain.id)!;
    expect(mainTx).toMatchObject({
      itemId: fresh.id,
      warehouseId: mainWarehouse,
      warehouseName: "انبار اصلی",
      type: "in",
      quantity: 25,
      occurredOn: "2026-12-24",
      purchaseInvoiceId: created.id,
      purchaseInvoiceNumber: created.number,
      createdByName: receiver.fullName,
    });
    expect(mainTx.note).toContain(created.number);
    expect(mainTx.reversedById).toBeNull();

    const hallTx = txs.find((tx) => tx.purchaseInvoiceItemId === lineHall.id)!;
    expect(hallTx).toMatchObject({
      itemId: fresh.id,
      warehouseId: hallWarehouse,
      warehouseName: "انبار سالن چاپ",
      type: "in",
      quantity: 10,
    });
    expect(txs.some((tx) => tx.purchaseInvoiceItemId === lineUntracked.id)).toBe(false);
    expect(txs.some((tx) => tx.itemId === freshUntracked.id)).toBe(false);

    // Stock increases in the warehouse of each line.
    expect(await stock(fresh.id, mainWarehouse)).toBe(25);
    expect(await stock(fresh.id, hallWarehouse)).toBe(10);
    expect(await inventorySvc.getTotalStock(db, fresh.id)).toBe(35);
    expect(await inventorySvc.getTotalStock(db, freshUntracked.id)).toBe(0);

    // Detail page data contains the linked transactions.
    expect(detail.transactions.map((tx) => tx.id).sort()).toEqual(txs.map((tx) => tx.id).sort());

    // History: draft → ordered → received, with the user, date and note.
    expect(detail.history.map((entry) => entry.toStatus)).toEqual(["received", "ordered", "draft"]);
    expect(detail.history[0]).toMatchObject({
      fromStatus: "ordered",
      toStatus: "received",
      changedByName: receiver.fullName,
    });
    expect(detail.history[1].note).toBe("سفارش داده شد");
    expect(detail.history[1].changedByName).toBe(manager.fullName);
  });

  it("allows draft → received directly and skips untracked lines", async () => {
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: serviceId, quantity: "2", unitPrice: "10000" })],
    });
    await receive(created.id, operator); // operator has purchasing.receive
    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("received");
    expect(detail.receivedDate).toBe(todayIsoDate());
    expect(detail.transactions).toHaveLength(0);
  });

  it("allows ordered → draft without inventory effect", async () => {
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: serviceId })],
    });
    await svc.changePurchaseStatus(db, manager, created.id, "ordered");
    await svc.changePurchaseStatus(db, manager, created.id, "draft");
    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("draft");
    expect(await invoiceTxs(created.id)).toHaveLength(0);
    expect(detail.history.map((entry) => entry.toStatus)).toEqual(["draft", "ordered", "draft"]);
  });

  it("rejects unknown statuses and missing permissions on status change", async () => {
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: serviceId })],
    });
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "nope"), "معتبر نیست");
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "draft"), "عوض نشده");
    await expectAppError(svc.changePurchaseStatus(db, viewer, created.id, "received"), "دسترسی ندارید");
    await expectAppError(svc.changePurchaseStatus(db, viewer, created.id, "ordered"), "دسترسی ندارید");
    await expectAppError(svc.changePurchaseStatus(db, receiver, created.id, "ordered"), "دسترسی ندارید");
    await expectAppError(
      svc.changePurchaseStatus(db, manager, "00000000-0000-0000-0000-000000000000", "ordered"),
      "پیدا نشد",
    );
    // The failed calls did not change the invoice.
    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("draft");
    expect(detail.history).toHaveLength(1);
  });
});

// ---------- edit after receipt, cancel, permissions ----------

async function freshTrackedItem(name: string) {
  const categories = await catalogSvc.listCategories(db);
  const general = categories.find((category) => category.kind === "general")!;
  const created = await catalogSvc.createItem(db, admin, {
    name,
    categoryId: general.id,
    unit: "piece",
    basePrice: "4000",
    trackInventory: true,
    minStock: "0",
    isActive: true,
  });
  return created.id;
}

describe("editing a received invoice", () => {
  it("rejects wrong status paths after receipt", async () => {
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: serviceId })],
    });
    await receive(created.id, manager);
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "received"), "عوض نشده");
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "ordered"), "مجاز نیست");
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "draft"), "مجاز نیست");
    await expectAppError(svc.changePurchaseStatus(db, receiver, created.id, "cancelled"), "دسترسی ندارید");

    const other = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: serviceId })],
    });
    await expectAppError(
      svc.changePurchaseStatus(db, manager, other.id, "received", { receivedDate: "bad" }),
      "تاریخ دریافت معتبر نیست",
    );
    expect((await svc.getPurchaseInvoice(db, other.id))!.status).toBe("draft");
  });

  it("reverses and re-records stock rows when tracked lines change", async () => {
    const item = await freshTrackedItem("کالای اصلاح فاکتور");
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [
        line({ itemId: item, quantity: "30", unitPrice: "4000" }),
        line({ itemId: item, quantity: "4", unitPrice: "4000", warehouseId: hallWarehouse }),
        line({ itemId: serviceId, quantity: "1", unitPrice: "10000" }),
      ],
    });
    await receive(created.id, manager, "2026-12-25");

    let detail = (await svc.getPurchaseInvoice(db, created.id))!;
    const [mainLine, hallLine, serviceLine] = detail.lines;
    expect(await stock(item, mainWarehouse)).toBe(30);
    expect(await stock(item, hallWarehouse)).toBe(4);
    expect(await invoiceTxs(created.id)).toHaveLength(2);
    const originalCount = (await invoiceTxs(created.id)).length;

    // 1) Change the quantity of the main line: 30 → 20.
    await svc.updatePurchaseInvoice(
      db,
      manager,
      created.id,
      invRaw({
        invoiceDate: "2026-12-26",
        lines: [
          line({ id: mainLine.id, itemId: item, quantity: "20", unitPrice: "4000" }),
          line({
            id: hallLine.id,
            itemId: item,
            quantity: "4",
            unitPrice: "4000",
            warehouseId: hallWarehouse,
          }),
          line({ id: serviceLine.id, itemId: serviceId, quantity: "1", unitPrice: "10000" }),
        ],
      }),
    );

    expect(await stock(item, mainWarehouse)).toBe(20);
    expect(await stock(item, hallWarehouse)).toBe(4);
    let txs = await invoiceTxs(created.id);
    expect(txs).toHaveLength(originalCount + 2); // one reversal + one new «in»

    const oldMainReceipt = txs.find(
      (tx) => tx.purchaseInvoiceItemId === mainLine.id && tx.quantity === 30,
    )!;
    expect(oldMainReceipt).toBeDefined();
    expect(oldMainReceipt.reversedById).not.toBeNull();
    const mainReversal = txs.find((tx) => tx.reversalOfId === oldMainReceipt.id)!;
    expect(mainReversal).toMatchObject({
      type: "reversal",
      quantity: -30,
      warehouseId: mainWarehouse,
      purchaseInvoiceId: created.id,
    });
    const newMainReceipts = txs.filter(
      (tx) => tx.purchaseInvoiceItemId === mainLine.id && tx.type === "in" && tx.reversedById === null,
    );
    expect(newMainReceipts).toHaveLength(1);
    expect(newMainReceipts[0]).toMatchObject({ quantity: 20, warehouseId: mainWarehouse });
    // The untouched hall line keeps its original receipt.
    const hallReceipt = txs.find((tx) => tx.purchaseInvoiceItemId === hallLine.id)!;
    expect(hallReceipt).toMatchObject({ quantity: 4, reversedById: null });

    detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("received");
    expect(detail.subtotal).toBe(20 * 4000 + 4 * 4000 + 10000);
    expect(detail.taxRate).toBe(10);
    expect(detail.taxAmount).toBe(10600);
    expect(detail.total).toBe(116600);
    // Editing lines does not add a status history entry.
    expect(detail.history).toHaveLength(2);
    expect(detail.receivedDate).toBe("2026-12-25");

    // 2) Move the hall line to the main warehouse, remove the service line,
    //    and add a new tracked line (6 in the hall).
    const txsBeforeEdit2 = (await invoiceTxs(created.id)).length;
    await svc.updatePurchaseInvoice(
      db,
      manager,
      created.id,
      invRaw({
        invoiceDate: "2026-12-26",
        lines: [
          line({ id: mainLine.id, itemId: item, quantity: "20", unitPrice: "4000" }),
          line({ id: hallLine.id, itemId: item, quantity: "4", unitPrice: "4000", warehouseId: "" }),
          line({ itemId: item, quantity: "6", unitPrice: "4000", warehouseId: hallWarehouse }),
        ],
      }),
    );

    // Hall: 4 in → reversed (-4), new line +6 → 6. Main: 20 + moved 4 → 24.
    expect(await stock(item, hallWarehouse)).toBe(6);
    expect(await stock(item, mainWarehouse)).toBe(24);
    expect(await inventorySvc.getTotalStock(db, item)).toBe(30);

    txs = await invoiceTxs(created.id);
    expect(txs).toHaveLength(txsBeforeEdit2 + 3); // hall reversal + hall→main «in» + new line «in»
    const oldHallReceipt = txs.find((tx) => tx.id === hallReceipt.id)!;
    expect(oldHallReceipt.reversedById).not.toBeNull();
    const hallReversal = txs.find((tx) => tx.reversalOfId === hallReceipt.id)!;
    expect(hallReversal).toMatchObject({ type: "reversal", quantity: -4, warehouseId: hallWarehouse });
    const movedReceipts = txs.filter(
      (tx) =>
        tx.purchaseInvoiceItemId === hallLine.id &&
        tx.type === "in" &&
        tx.reversedById === null &&
        tx.id !== hallReceipt.id,
    );
    expect(movedReceipts).toHaveLength(1);
    expect(movedReceipts[0]).toMatchObject({ quantity: 4, warehouseId: mainWarehouse });

    detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.lines).toHaveLength(3);
    expect(detail.lines.some((entry) => entry.id === serviceLine.id)).toBe(false);
    expect(txs.some((tx) => tx.itemId === serviceId)).toBe(false);
    const newLine = detail.lines[2];
    expect(newLine.quantity).toBe(6);
    expect(newLine.warehouseId).toBe(hallWarehouse);
    const newLineReceipt = txs.find(
      (tx) => tx.purchaseInvoiceItemId === newLine.id && tx.type === "in",
    )!;
    expect(newLineReceipt).toMatchObject({ quantity: 6, warehouseId: hallWarehouse });

    // 3) Change only description and unit price of a line: no new stock row.
    const txsBeforeEdit3 = (await invoiceTxs(created.id)).length;
    await svc.updatePurchaseInvoice(
      db,
      manager,
      created.id,
      invRaw({
        invoiceDate: "2026-12-26",
        lines: [
          line({ id: mainLine.id, itemId: item, quantity: "20", unitPrice: "4000" }),
          line({ id: hallLine.id, itemId: item, quantity: "4", unitPrice: "4000", warehouseId: "" }),
          line({
            id: newLine.id,
            itemId: item,
            quantity: "6",
            unitPrice: "5000",
            warehouseId: hallWarehouse,
            description: "شرح تازه",
          }),
          line({ itemId: serviceId, quantity: "2", unitPrice: "10000" }),
        ],
      }),
    );
    expect(await invoiceTxs(created.id)).toHaveLength(txsBeforeEdit3);
    detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.subtotal).toBe(20 * 4000 + 4 * 4000 + 6 * 5000 + 2 * 10000);
    expect(detail.lines.find((entry) => entry.id === newLine.id)!.description).toBe("شرح تازه");
    expect(detail.lines.find((entry) => entry.id === newLine.id)!.unitPrice).toBe(5000);
    expect(await stock(item, mainWarehouse)).toBe(24);
    expect(await stock(item, hallWarehouse)).toBe(6);

    // 4) A user without purchasing.manage cannot edit, even with purchasing.receive.
    await expectAppError(
      svc.updatePurchaseInvoice(
        db,
        receiver,
        created.id,
        invRaw({
          invoiceDate: "2026-12-26",
          lines: [line({ id: mainLine.id, itemId: item, quantity: "20", unitPrice: "4000" })],
        }),
      ),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.updatePurchaseInvoice(
        db,
        operator,
        created.id,
        invRaw({
          invoiceDate: "2026-12-26",
          lines: [line({ id: mainLine.id, itemId: item, quantity: "20", unitPrice: "4000" })],
        }),
      ),
      "دسترسی ندارید",
    );
    // 5) A line id from another invoice is rejected.
    await expectAppError(
      svc.updatePurchaseInvoice(
        db,
        manager,
        created.id,
        invRaw({
          invoiceDate: "2026-12-26",
          lines: [line({ id: "00000000-0000-0000-0000-000000000000", itemId: item })],
        }),
      ),
      "تعلق ندارد",
    );
    // 6) Unknown invoice.
    await expectAppError(
      svc.updatePurchaseInvoice(db, manager, "00000000-0000-0000-0000-000000000000", invRaw()),
      "پیدا نشد",
    );
    // Nothing changed after the rejected edits.
    expect(await stock(item, mainWarehouse)).toBe(24);
  });

  it("edits draft and ordered invoices without any inventory effect", async () => {
    const item = await freshTrackedItem("کالای ویرایش پیش‌نویس");
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [
        line({ itemId: item, quantity: "8", unitPrice: "4000" }),
        line({ itemId: serviceId, quantity: "1", unitPrice: "10000" }),
      ],
    });

    // Draft edit: lines are replaced and totals are recomputed.
    await svc.updatePurchaseInvoice(
      db,
      manager,
      created.id,
      invRaw({
        invoiceDate: "2026-12-26",
        supplierInvoiceNumber: "NEW-1",
        notes: "ویرایش پیش‌نویس",
        discountAmount: "1000",
        lines: [line({ itemId: item, quantity: "5", unitPrice: "4000", discountPercent: "10" })],
      }),
    );
    let detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("draft");
    expect(detail.supplierInvoiceNumber).toBe("NEW-1");
    expect(detail.notes).toBe("ویرایش پیش‌نویس");
    expect(detail.lines).toHaveLength(1);
    expect(detail.subtotal).toBe(18000);
    expect(detail.discountAmount).toBe(1000);
    expect(detail.taxAmount).toBe(1700);
    expect(detail.total).toBe(18700);
    expect(await invoiceTxs(created.id)).toHaveLength(0);
    expect(detail.history).toHaveLength(1);

    // Ordered edit: same, and the status stays «سفارش خرید».
    await svc.changePurchaseStatus(db, manager, created.id, "ordered");
    await svc.updatePurchaseInvoice(
      db,
      manager,
      created.id,
      invRaw({
        invoiceDate: "2026-12-26",
        lines: [line({ itemId: item, quantity: "12", unitPrice: "4000" })],
      }),
    );
    detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("ordered");
    expect(detail.lines).toHaveLength(1);
    expect(detail.lines[0].quantity).toBe(12);
    expect(detail.subtotal).toBe(48000);
    expect(detail.total).toBe(52800);
    expect(await invoiceTxs(created.id)).toHaveLength(0);
    expect(await stock(item, mainWarehouse)).toBe(0);

    // Close it so it does not stay «منتظر کالا».
    await svc.changePurchaseStatus(db, manager, created.id, "cancelled");
  });
});

describe("cancelling a purchase invoice", () => {
  it("cancels a received invoice with reversal rows and keeps every row", async () => {
    const item = await freshTrackedItem("کالای لغو فاکتور");
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [
        line({ itemId: item, quantity: "40", unitPrice: "4000" }),
        line({ itemId: serviceId, quantity: "2", unitPrice: "10000" }),
      ],
    });
    await receive(created.id, manager);
    expect(await stock(item, mainWarehouse)).toBe(40);
    const before = await invoiceTxs(created.id);
    expect(before).toHaveLength(1);

    const status = await svc.changePurchaseStatus(db, manager, created.id, "cancelled", {
      note: "کالا مرجوع شد",
    });
    expect(status).toBe("cancelled");
    expect(await stock(item, mainWarehouse)).toBe(0);
    expect(await inventorySvc.getTotalStock(db, item)).toBe(0);

    const after = await invoiceTxs(created.id);
    expect(after).toHaveLength(2);
    const original = after.find((tx) => tx.id === before[0].id)!;
    expect(original).toMatchObject({ type: "in", quantity: 40 });
    expect(original.reversedById).not.toBeNull();
    const reversal = after.find((tx) => tx.reversalOfId === original.id)!;
    expect(reversal).toMatchObject({
      type: "reversal",
      quantity: -40,
      warehouseId: mainWarehouse,
      purchaseInvoiceId: created.id,
    });
    expect(reversal.note).toContain("لغو فاکتور خرید");
    expect(reversal.note).toContain(created.number);
    expect(reversal.createdByName).toBe(manager.fullName);

    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("cancelled");
    expect(detail.history[0]).toMatchObject({
      fromStatus: "received",
      toStatus: "cancelled",
      note: "کالا مرجوع شد",
      changedByName: manager.fullName,
    });
    expect(detail.transactions).toHaveLength(2);

    // «لغو‌شده» is final.
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "received"), "مجاز نیست");
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "draft"), "مجاز نیست");
    await expectAppError(svc.changePurchaseStatus(db, manager, created.id, "cancelled"), "عوض نشده");
    await expectAppError(
      svc.updatePurchaseInvoice(db, manager, created.id, invRaw()),
      "قابل تغییر نیست",
    );
    // Stock stays at zero after the rejected calls.
    expect(await stock(item, mainWarehouse)).toBe(0);
  });

  it("cancels draft and ordered invoices without touching the inventory", async () => {
    const item = await freshTrackedItem("کالای لغو پیش‌نویس");
    const draft = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: item, quantity: "5", unitPrice: "4000" })],
    });
    await svc.changePurchaseStatus(db, manager, draft.id, "cancelled");
    expect((await svc.getPurchaseInvoice(db, draft.id))!.status).toBe("cancelled");
    expect(await invoiceTxs(draft.id)).toHaveLength(0);
    expect(await stock(item, mainWarehouse)).toBe(0);

    const ordered = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: item, quantity: "5", unitPrice: "4000" })],
    });
    await svc.changePurchaseStatus(db, manager, ordered.id, "ordered");
    // The receiver cannot cancel; the invoice stays ordered.
    await expectAppError(
      svc.changePurchaseStatus(db, receiver, ordered.id, "cancelled"),
      "دسترسی ندارید",
    );
    expect((await svc.getPurchaseInvoice(db, ordered.id))!.status).toBe("ordered");
    await svc.changePurchaseStatus(db, manager, ordered.id, "cancelled");
    expect((await svc.getPurchaseInvoice(db, ordered.id))!.status).toBe("cancelled");
    expect(await invoiceTxs(ordered.id)).toHaveLength(0);
    expect(await stock(item, mainWarehouse)).toBe(0);
  });

  it("refuses to cancel when the received stock was already used", async () => {
    const item = await freshTrackedItem("کالای مصرف‌شده");
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: item, quantity: "50", unitPrice: "4000" })],
    });
    await receive(created.id, manager);
    expect(await stock(item, mainWarehouse)).toBe(50);

    await inventorySvc.createTransaction(db, admin, {
      itemId: item,
      warehouseId: mainWarehouse,
      type: "out",
      quantity: "30",
      countedQuantity: "",
      occurredOn: todayIsoDate(),
      note: "مصرف در تولید",
      orderId: "",
      jobId: "",
    });
    expect(await stock(item, mainWarehouse)).toBe(20);

    await expectAppError(
      svc.changePurchaseStatus(db, manager, created.id, "cancelled"),
      "موجودی کافی نیست",
    );
    // Nothing changed: the invoice is still received and no reversal was added.
    const detail = (await svc.getPurchaseInvoice(db, created.id))!;
    expect(detail.status).toBe("received");
    expect(await invoiceTxs(created.id)).toHaveLength(1);
    expect(await stock(item, mainWarehouse)).toBe(20);

    // After the stock comes back, the cancel works.
    await inventorySvc.createTransaction(db, admin, {
      itemId: item,
      warehouseId: mainWarehouse,
      type: "in",
      quantity: "30",
      countedQuantity: "",
      occurredOn: todayIsoDate(),
      note: "برگشت به انبار",
      orderId: "",
      jobId: "",
    });
    await svc.changePurchaseStatus(db, manager, created.id, "cancelled");
    expect(await stock(item, mainWarehouse)).toBe(0);
    expect(await invoiceTxs(created.id)).toHaveLength(2);
  });

  it("links the rows to the invoice in the inventory list and CSV", async () => {
    const item = await freshTrackedItem("کالای لینک انبار");
    const created = await createInvoice({
      invoiceDate: "2026-12-26",
      lines: [line({ itemId: item, quantity: "7", unitPrice: "4000" })],
    });
    await receive(created.id, manager);

    const listed = await inventorySvc.listTransactions(db, { purchaseInvoiceId: created.id });
    expect(listed.rows).toHaveLength(1);
    expect(listed.rows[0]).toMatchObject({
      type: "in",
      quantity: 7,
      purchaseInvoiceId: created.id,
      purchaseInvoiceNumber: created.number,
    });
    const all = await inventorySvc.listTransactions(db, { itemId: item });
    expect(all.rows.every((row) => row.purchaseInvoiceId === created.id)).toBe(true);

    const csv = await inventorySvc.exportTransactionsCsv(db, { warehouseId: mainWarehouse });
    const csvLines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
    expect(csvLines[0]).toContain("فاکتور خرید");
    expect(csvLines.some((csvLine) => csvLine.includes(created.number))).toBe(true);

    // Reverse helpers used by the purchasing module: once per row, no second reversal.
    const txId = listed.rows[0].id;
    await expectAppError(
      inventorySvc.reverseTransaction(db, { ...admin, permissions: ["inventory.view"] }, txId),
      "دسترسی ندارید",
    );
    await inventorySvc.reverseLinkedTransaction(db, manager, txId, "اصلاح دستی تست");
    expect(await stock(item, mainWarehouse)).toBe(0);
    await expectAppError(
      inventorySvc.reverseLinkedTransaction(db, manager, txId, "دوباره"),
      "قبلاً معکوس شده",
    );
    // The untracked item cannot receive a purchase row directly.
    await expectAppError(
      inventorySvc.recordPurchaseReceipt(db, manager, {
        itemId: serviceId,
        warehouseId: mainWarehouse,
        quantity: 1,
        occurredOn: "2026-12-26",
        purchaseInvoiceId: created.id,
        purchaseInvoiceItemId: "00000000-0000-0000-0000-000000000000",
      }),
      "انبارداری ندارد",
    );
  });
});

// ---------- list, search and reports ----------

describe("purchase invoice list and search", () => {
  it("searches by number, supplier and supplier invoice number, and filters", async () => {
    const created1 = await createInvoice({
      invoiceDate: "2026-11-10",
      supplierId: supA,
      supplierInvoiceNumber: "FIND-777",
    });
    const s1 = created1.id;
    const s1Number = created1.number;
    const created2 = await createInvoice({ invoiceDate: "2026-11-15", supplierId: supB });
    const s2 = created2.id;
    const created3 = await createInvoice({ invoiceDate: "2026-11-20", supplierId: supRep });
    const s3 = created3.id;
    await svc.changePurchaseStatus(db, manager, s3, "cancelled");

    const bySupplierInvoiceNumber = await svc.listPurchaseInvoices(db, { q: "FIND-777" });
    expect(bySupplierInvoiceNumber.items.map((item) => item.id)).toEqual([s1]);

    const byNumber = await svc.listPurchaseInvoices(db, { q: s1Number });
    expect(byNumber.items.map((item) => item.id)).toEqual([s1]);
    // Persian digits in the search are accepted.
    const byNumberPersian = await svc.listPurchaseInvoices(db, {
      q: s1Number.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]),
    });
    expect(byNumberPersian.items.map((item) => item.id)).toEqual([s1]);

    const bySupplierName = await svc.listPurchaseInvoices(db, { q: "مرکب‌فروش", pageSize: 100 });
    expect(bySupplierName.items.map((item) => item.id)).toContain(s2);
    expect(bySupplierName.items.every((item) => item.supplierId === supB)).toBe(true);

    const bySupplierCode = await svc.listPurchaseInvoices(db, { q: "SUP-0001", pageSize: 100 });
    expect(bySupplierCode.items.map((item) => item.id)).toContain(s1);
    expect(bySupplierCode.items.every((item) => item.supplierId === supA)).toBe(true);

    const cancelled = await svc.listPurchaseInvoices(db, { status: "cancelled", pageSize: 100 });
    expect(cancelled.items.map((item) => item.id)).toContain(s3);
    expect(cancelled.items.every((item) => item.status === "cancelled")).toBe(true);

    const drafts = await svc.listPurchaseInvoices(db, { status: "draft", pageSize: 100 });
    const draftIds = drafts.items.map((item) => item.id);
    expect(draftIds).toContain(s1);
    expect(draftIds).toContain(s2);
    expect(draftIds).not.toContain(s3);

    const inRange = await svc.listPurchaseInvoices(db, {
      from: "2026-11-11",
      to: "2026-11-30",
      pageSize: 100,
    });
    const rangeIds = inRange.items.map((item) => item.id);
    expect(rangeIds).toContain(s2);
    expect(rangeIds).toContain(s3);
    expect(rangeIds).not.toContain(s1);

    const fromOnly = await svc.listPurchaseInvoices(db, { from: "2026-11-11", pageSize: 100 });
    expect(fromOnly.items.map((item) => item.id)).not.toContain(s1);
    expect(fromOnly.items.map((item) => item.id)).toContain(s2);

    const toOnly = await svc.listPurchaseInvoices(db, { to: "2026-11-12", pageSize: 100 });
    expect(toOnly.items.map((item) => item.id)).toContain(s1);
    expect(toOnly.items.map((item) => item.id)).not.toContain(s2);

    // Row shape of the list.
    const one = (await svc.listPurchaseInvoices(db, { q: s1Number })).items[0];
    expect(one).toMatchObject({
      id: s1,
      number: s1Number,
      supplierId: supA,
      supplierName: "کاغذ پارس",
      supplierInvoiceNumber: "FIND-777",
      invoiceDate: "2026-11-10",
      status: "draft",
      currency: "toman",
    });
    expect(one.total).toBe(132000);

    // Pagination.
    const page1 = await svc.listPurchaseInvoices(db, { pageSize: 2, page: 1 });
    expect(page1.items.length).toBeLessThanOrEqual(2);
    expect(page1.totalPages).toBeGreaterThanOrEqual(2);
    const page2 = await svc.listPurchaseInvoices(db, { pageSize: 2, page: 2 });
    expect(page2.page).toBe(2);
    const ids1 = page1.items.map((item) => item.id);
    const ids2 = page2.items.map((item) => item.id);
    expect(ids1.some((id) => ids2.includes(id))).toBe(false);
  });
});

describe("purchasing reports and stats", () => {
  it("reports purchases per supplier in a date range", async () => {
    // June 2026 (Khordad 1405) is a quiet range for this test.
    const rep1 = await createInvoice({
      invoiceDate: "2026-06-10",
      supplierId: supRep,
      lines: [line({ quantity: "10", unitPrice: "1200" })],
    });
    const rep2 = await createInvoice({
      invoiceDate: "2026-06-20",
      supplierId: supRep,
      taxRate: "0",
      lines: [line({ quantity: "10", unitPrice: "1200" })],
    });
    const rep3 = await createInvoice({ invoiceDate: "2026-06-25", supplierId: supRep });
    await svc.changePurchaseStatus(db, manager, rep3.id, "cancelled");
    await createInvoice({
      invoiceDate: "2026-06-15",
      supplierId: supA,
      lines: [line({ quantity: "1", unitPrice: "1200" })],
    });
    // Outside the range.
    await createInvoice({ invoiceDate: "2026-07-02", supplierId: supRep });

    const report = await svc.getSupplierPurchaseReport(db, { from: "2026-06-01", to: "2026-06-30" });
    expect(report.from).toBe("2026-06-01");
    expect(report.to).toBe("2026-06-30");
    expect(report.rows).toHaveLength(2);
    expect(report.rows[0]).toMatchObject({
      supplierId: supRep,
      supplierName: "تأمین‌کننده گزارش",
      invoiceCount: 2,
      totalAmount: 13200 + 12000,
    });
    expect(report.rows[1]).toMatchObject({
      supplierId: supA,
      supplierName: "کاغذ پارس",
      invoiceCount: 1,
      totalAmount: 1320,
    });
    expect(report.totalInvoices).toBe(3);
    expect(report.totalAmount).toBe(13200 + 12000 + 1320);
    expect(rep1.number).toMatch(/^PO-1405-/);
    expect(rep2.number).toMatch(/^PO-1405-/);

    // A range with no invoices gives an empty report.
    const empty = await svc.getSupplierPurchaseReport(db, { from: "2025-01-01", to: "2025-01-31" });
    expect(empty.rows).toEqual([]);
    expect(empty.totalInvoices).toBe(0);
    expect(empty.totalAmount).toBe(0);

    await expectAppError(
      svc.getSupplierPurchaseReport(db, { from: "2026-06-30", to: "2026-06-01" }),
      "نباید بعد از",
    );

    // Default range: from the start of the current Persian month until today.
    const today = todayIsoDate();
    const defaults = await svc.getSupplierPurchaseReport(db);
    expect(defaults.to).toBe(today);
    expect(defaults.from <= defaults.to).toBe(true);
  });

  it("reports the items to buy and the quantity already on order", async () => {
    const before = await svc.getItemsToBuyReport(db);
    const buyA = before.find((row) => row.itemId === buyAId);
    expect(buyA).toMatchObject({
      stock: 0,
      minStock: 10,
      shortfall: 10,
      onOrder: 0,
    });
    // An item with enough stock is not listed.
    expect(before.some((row) => row.itemId === buyBId)).toBe(false);
    // An inactive item is not listed.
    expect(before.some((row) => row.itemId === inactiveItemId)).toBe(false);
    // Sorted by shortfall, largest first.
    for (let i = 1; i < before.length; i += 1) {
      expect(before[i - 1].shortfall).toBeGreaterThanOrEqual(before[i].shortfall);
    }

    // An ordered invoice puts quantity «on order» and increments the awaiting count.
    const today = todayIsoDate();
    const statsBefore = await svc.getPurchaseStats(db);
    const ordered = await createInvoice({
      invoiceDate: today,
      supplierId: supA,
      taxRate: "0",
      lines: [line({ itemId: buyAId, quantity: "25", unitPrice: "2000" })],
    });
    await svc.changePurchaseStatus(db, manager, ordered.id, "ordered");

    const statsOrdered = await svc.getPurchaseStats(db);
    expect(statsOrdered.awaitingGoods).toBe(statsBefore.awaitingGoods + 1);
    expect(statsOrdered.monthCount).toBe(statsBefore.monthCount + 1);
    expect(statsOrdered.monthTotal).toBe(statsBefore.monthTotal + 25 * 2000);
    expect(statsOrdered.currency).toBe("toman");

    const whileOrdered = await svc.getItemsToBuyReport(db);
    expect(whileOrdered.find((row) => row.itemId === buyAId)).toMatchObject({
      stock: 0,
      shortfall: 10,
      onOrder: 25,
    });

    // Receiving the invoice adds the stock, so the item is no longer «to buy».
    await receive(ordered.id, manager);
    const after = await svc.getItemsToBuyReport(db);
    expect(after.some((row) => row.itemId === buyAId)).toBe(false);
    expect(await stock(buyAId, mainWarehouse)).toBe(25);
    expect((await svc.getPurchaseStats(db)).awaitingGoods).toBe(statsBefore.awaitingGoods);
  });

  it("counts this month's non-cancelled invoices in the dashboard stats", async () => {
    const before = await svc.getPurchaseStats(db);
    const created = await createInvoice({
      invoiceDate: todayIsoDate(),
      supplierId: supA,
      lines: [line({ quantity: "1", unitPrice: "1200" })],
    });
    const after = await svc.getPurchaseStats(db);
    expect(after.monthCount).toBe(before.monthCount + 1);
    expect(after.monthTotal).toBe(before.monthTotal + 1320);
    expect(after.awaitingGoods).toBe(before.awaitingGoods);

    await svc.changePurchaseStatus(db, manager, created.id, "cancelled");
    const cancelled = await svc.getPurchaseStats(db);
    expect(cancelled.monthCount).toBe(before.monthCount);
    expect(cancelled.monthTotal).toBe(before.monthTotal);
  });
});


// ---------- purchase suggestions ----------

describe("purchase suggestions", () => {
  it("suggests low stock items, turns them into a draft order and stops suggesting after ordering", async () => {
    const categories = await catalogSvc.listCategories(db);
    const general = categories.find((category) => category.kind === "general")!;
    const item = await catalogSvc.createItem(db, { id: admin.id, fullName: admin.fullName }, {
      name: "کالای پیشنهاد تست",
      categoryId: general.id,
      unit: "piece",
      basePrice: "1500",
      trackInventory: true,
      minStock: "20",
      isActive: true,
    });

    const findSuggested = async () =>
      (await svc.getPurchaseSuggestions(db)).find((row) => row.itemId === item.id);

    const first = await findSuggested();
    expect(first).toMatchObject({
      itemId: item.id,
      name: "کالای پیشنهاد تست",
      stock: 0,
      minStock: 20,
      onOrder: 0,
      suggestedQuantity: 20,
      lastSupplierId: null,
    });

    await expectAppError(
      svc.createPurchaseFromSuggestion(db, operator, {
        itemId: item.id,
        supplierId: supA,
        quantity: "20",
        unitPrice: "1500",
      }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createPurchaseFromSuggestion(db, manager, {
        itemId: item.id,
        supplierId: supA,
        quantity: "",
        unitPrice: "1500",
      }),
      "تعداد",
    );

    const created = await svc.createPurchaseFromSuggestion(db, manager, {
      itemId: item.id,
      supplierId: supA,
      quantity: "20",
      unitPrice: "1500",
      invoiceDate: "2026-12-27",
    });
    const detail = await svc.getPurchaseInvoice(db, created.id);
    expect(detail).toMatchObject({ status: "draft", supplierId: supA });
    expect(detail!.lines).toHaveLength(1);
    expect(detail!.lines[0]).toMatchObject({ itemId: item.id, quantity: 20, unitPrice: 1500 });
    expect(detail!.warehouseId).toBe(mainWarehouse);

    // A draft order does not count as ordered yet; it is remembered as the last purchase.
    const afterDraft = await findSuggested();
    expect(afterDraft).toBeTruthy();
    expect(afterDraft!.onOrder).toBe(0);
    expect(afterDraft!.lastSupplierId).toBe(supA);
    expect(afterDraft!.lastUnitPrice).toBe(1500);

    await svc.changePurchaseStatus(db, manager, created.id, "ordered");
    expect(await findSuggested()).toBeUndefined();
  });
});
