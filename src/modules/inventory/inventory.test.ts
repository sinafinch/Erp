import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import * as catalogSvc from "@/modules/catalog/service";
import { customers } from "@/modules/customers/schema";
import * as orderSvc from "@/modules/orders/service";
import type { OrderActor } from "@/modules/orders/service";
import {
  formatQuantity,
  formatQuantityWithUnit,
  formatSignedQuantity,
  roundQuantity,
} from "./format";
import * as svc from "./service";
import type { InventoryActor } from "./service";
import {
  isManualTransactionType,
  isTransactionType,
  MANUAL_TRANSACTION_TYPES,
  transactionTypeBadgeClass,
  transactionTypeLabel,
} from "./status";
import {
  parseCountedQuantity,
  parsePositiveQuantity,
  validateReversalNote,
  validateTransactionInput,
  validateWarehouseInput,
} from "./validation";

let handle: DbHandle;
let db: Db;

let admin: InventoryActor & OrderActor;
let manager: InventoryActor;
let operator: InventoryActor;
let viewer: InventoryActor;
let issuer: InventoryActor;

let customerId = "";
let orderSeq = 0;

const ADMIN_EMAIL = "admin@test.local";
const MANAGER_EMAIL = "manager@test.local";
const OPERATOR_EMAIL = "operator@test.local";
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";

let mainWarehouse = "";
let hallWarehouse = "";

let paperId = "";
let paperCode = "";
let inkId = "";
let inkCode = "";
let serviceId = "";
let serviceCode = "";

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

async function createOrderWithJob(description: string): Promise<{ orderId: string; jobId: string }> {
  orderSeq += 1;
  const created = await orderSvc.createManualOrder(db, admin, {
    customerId,
    orderDate: "2026-12-25",
    deliveryDate: "2026-12-30",
    notes: `سفارش انبار ${orderSeq}`,
    jobs: [
      {
        description,
        quantity: "1000",
        runSize: "1000",
        assigneeId: admin.id,
        printSize: "A4",
        paperType: "تحریر",
        grammage: "80",
        colorMode: "one",
        colorCount: "1",
        postPress: "",
      },
    ],
  });
  const order = (await orderSvc.getOrder(db, created.id))!;
  return { orderId: created.id, jobId: order.jobs[0].id };
}

function txRaw(overrides: Record<string, string> = {}) {
  return {
    itemId: paperId,
    warehouseId: mainWarehouse,
    type: "in",
    quantity: "100",
    countedQuantity: "",
    occurredOn: "2026-12-20",
    note: "",
    orderId: "",
    jobId: "",
    ...overrides,
  };
}

async function itemStock(warehouseId: string, itemId: string): Promise<number> {
  return svc.getStock(db, itemId, warehouseId);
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
    fullName: "مدیر انبار تست",
    email: MANAGER_EMAIL,
    password: "User@12345",
    roleId: managerRole.id,
  });
  manager = { id: managerUser.id, fullName: managerUser.fullName, permissions: managerRole.permissions };

  const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
  const operatorUser = await createUser(db, {
    fullName: "اپراتور انبار تست",
    email: OPERATOR_EMAIL,
    password: "User@12345",
    roleId: operatorRole.id,
  });
  operator = { id: operatorUser.id, fullName: operatorUser.fullName, permissions: operatorRole.permissions };

  viewer = { id: operator.id, fullName: operator.fullName, permissions: ["inventory.view"] };
  issuer = { id: operator.id, fullName: operator.fullName, permissions: ["inventory.view", "inventory.issue"] };

  const [customer] = await db
    .insert(customers)
    .values({ name: "مشتری انبار", type: "individual", city: "تهران", mobile: "09120003333" })
    .returning();
  customerId = customer.id;

  const warehouses = await svc.listWarehouses(db);
  mainWarehouse = warehouses.find((warehouse) => warehouse.name === "انبار اصلی")!.id;

  // Three catalog items: two tracked (paper and ink) and one service without inventory.
  const categories = await catalogSvc.listCategories(db);
  const paperCategory = categories.find((category) => category.kind === "paper")!;
  const generalCategory = categories.find((category) => category.kind === "general")!;

  const catalogActor = { id: admin.id, fullName: admin.fullName };
  const paper = await catalogSvc.createItem(db, catalogActor, {
    name: "کاغذ تحریر ۸۰ گرم",
    categoryId: paperCategory.id,
    unit: "sheet",
    basePrice: "1200",
    trackInventory: true,
    minStock: "100",
    isActive: true,
  });
  paperId = paper.id;
  paperCode = paper.code;

  const ink = await catalogSvc.createItem(db, catalogActor, {
    name: "مرکب مشکی",
    categoryId: generalCategory.id,
    unit: "kg",
    basePrice: "50000",
    trackInventory: true,
    minStock: "۵", // Persian digit
    isActive: true,
  });
  inkId = ink.id;
  inkCode = ink.code;

  const service = await catalogSvc.createItem(db, catalogActor, {
    name: "خدمات چاپ",
    categoryId: generalCategory.id,
    unit: "piece",
    basePrice: "10000",
    isActive: true,
  });
  serviceId = service.id;
  serviceCode = service.code;
});

afterAll(async () => {
  await handle.close();
});

// ---------- pure rules, validation and formatting ----------

describe("validation and formatting (pure)", () => {
  it("parses positive and counted quantities with Persian digits", () => {
    expect(parsePositiveQuantity("۱۰۰")).toBe(100);
    expect(parsePositiveQuantity("1,200")).toBe(1200);
    expect(parsePositiveQuantity("۱۲٫۵")).toBe(12.5);
    expect(parsePositiveQuantity("2.345")).toBe(2.345);
    expect(() => parsePositiveQuantity("")).toThrow("را وارد کنید");
    expect(() => parsePositiveQuantity("0")).toThrow("عدد مثبت");
    expect(() => parsePositiveQuantity("-5")).toThrow("عدد مثبت");
    expect(() => parsePositiveQuantity("1.2345")).toThrow("عدد مثبت");
    expect(() => parsePositiveQuantity("abc")).toThrow("عدد مثبت");

    expect(parseCountedQuantity("0")).toBe(0);
    expect(parseCountedQuantity("۹۵")).toBe(95);
    expect(() => parseCountedQuantity("")).toThrow("شمارش‌شده را وارد کنید");
    expect(() => parseCountedQuantity("-1")).toThrow("صفر یا بیشتر");
    expect(() => parseCountedQuantity("1.2345")).toThrow("صفر یا بیشتر");
  });

  it("validates a warehouse", () => {
    expect(validateWarehouseInput({ name: "  انبار  سالن  ", description: " " })).toEqual({
      name: "انبار سالن",
      description: null,
    });
    expect(() => validateWarehouseInput({ name: "" })).toThrow("نام انبار");
    expect(() => validateWarehouseInput({ name: "x".repeat(101) })).toThrow("حداکثر ۱۰۰");
    expect(() => validateWarehouseInput({ name: "انبار", description: "x".repeat(301) })).toThrow(
      "حداکثر ۳۰۰",
    );
  });

  it("validates a transaction and its type", () => {
    const base = {
      itemId: "item-1",
      warehouseId: "wh-1",
      type: "out",
      quantity: "۵۰",
      occurredOn: "",
      note: "",
      orderId: "",
      jobId: "",
    };
    const parsed = validateTransactionInput(base, "2026-12-26");
    expect(parsed).toEqual({
      type: "out",
      itemId: "item-1",
      warehouseId: "wh-1",
      quantity: 50,
      countedQuantity: null,
      occurredOn: "2026-12-26",
      note: null,
      orderId: null,
      jobId: null,
    });

    const adjust = validateTransactionInput({ ...base, type: "adjust", quantity: "", countedQuantity: "۹۵" });
    expect(adjust.quantity).toBeNull();
    expect(adjust.countedQuantity).toBe(95);

    expect(() => validateTransactionInput({ ...base, type: "bogus" })).toThrow("نوع گردش");
    expect(() => validateTransactionInput({ ...base, type: "reversal" })).toThrow("نوع گردش");
    expect(() => validateTransactionInput({ ...base, itemId: "" })).toThrow("کالا را انتخاب کنید");
    expect(() => validateTransactionInput({ ...base, warehouseId: "" })).toThrow("انبار را انتخاب کنید");
    expect(() => validateTransactionInput({ ...base, occurredOn: "2026-13-40" })).toThrow("تاریخ گردش");
    expect(() => validateTransactionInput({ ...base, note: "x".repeat(501) })).toThrow("حداکثر ۵۰۰");
    expect(() => validateTransactionInput({ ...base, type: "adjust", countedQuantity: "" })).toThrow(
      "شمارش‌شده را وارد کنید",
    );

    expect(validateReversalNote("  ")).toBeNull();
    expect(validateReversalNote(" اشتباه در ثبت ")).toBe("اشتباه در ثبت");
    expect(() => validateReversalNote("x".repeat(301))).toThrow("حداکثر ۳۰۰");
  });

  it("has labels, badges and quantity formatting", () => {
    for (const type of MANUAL_TRANSACTION_TYPES) {
      expect(isManualTransactionType(type)).toBe(true);
      expect(isTransactionType(type)).toBe(true);
    }
    expect(isManualTransactionType("reversal")).toBe(false);
    expect(isTransactionType("bogus")).toBe(false);
    expect(transactionTypeLabel("in")).toBe("ورود (خرید)");
    expect(transactionTypeLabel("out")).toBe("خروج (مصرف)");
    expect(transactionTypeLabel("return")).toBe("برگشت به انبار");
    expect(transactionTypeLabel("adjust")).toBe("اصلاح موجودی");
    expect(transactionTypeLabel("reversal")).toBe("معکوس");
    expect(transactionTypeBadgeClass("in")).toContain("green");
    expect(transactionTypeBadgeClass("out")).toContain("red");
    expect(transactionTypeBadgeClass("reversal")).toContain("orange");

    expect(formatQuantity(80)).toBe("۸۰");
    expect(formatQuantity(12.5)).toBe("۱۲٫۵");
    expect(formatQuantityWithUnit(80, "sheet")).toBe("۸۰ برگ");
    expect(formatSignedQuantity(100)).toBe("+۱۰۰");
    expect(formatSignedQuantity(-30)).toBe("−۳۰");
    expect(formatSignedQuantity(0)).toBe("۰");
    expect(roundQuantity(12.3456)).toBe(12.346);
  });
});

// ---------- permissions ----------

describe("permissions", () => {
  it("gives each default role the right inventory permissions", async () => {
    const adminRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin))!;
    const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
    const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;

    for (const role of [adminRole, managerRole]) {
      expect(hasPermission(role.permissions, "inventory.view")).toBe(true);
      expect(hasPermission(role.permissions, "inventory.manage")).toBe(true);
      expect(hasPermission(role.permissions, "inventory.issue")).toBe(true);
    }
    // The operator sees the stock, issues material and cannot manage the warehouse.
    expect(hasPermission(operatorRole.permissions, "inventory.view")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "inventory.issue")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "inventory.manage")).toBe(false);
  });

  it("refuses warehouse changes to users without inventory.manage", async () => {
    await expectAppError(
      svc.createWarehouse(db, operator, { name: "انبار اپراتور", description: "" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createWarehouse(db, issuer, { name: "انبار صدور", description: "" }),
      "دسترسی ندارید",
    );
  });
});

// ---------- warehouses ----------

describe("warehouses", () => {
  it("ships the default warehouse and manages the others", async () => {
    const list = await svc.listWarehouses(db);
    const main = list.find((warehouse) => warehouse.name === "انبار اصلی")!;
    expect(main).toMatchObject({ isActive: true, itemCount: 0, transactionCount: 0 });
    expect(main.description).toBeTruthy();

    await expectAppError(svc.createWarehouse(db, manager, { name: " " }), "نام انبار");
    await expectAppError(svc.createWarehouse(db, manager, { name: "انبار اصلی" }), "از قبل وجود دارد");

    const hall = await svc.createWarehouse(db, manager, {
      name: "انبار سالن چاپ",
      description: "کاغذ سالن چاپ",
    });
    hallWarehouse = hall.id;
    expect(hall).toMatchObject({ name: "انبار سالن چاپ", description: "کاغذ سالن چاپ", isActive: true });

    await expectAppError(
      svc.updateWarehouse(db, manager, hall.id, { name: "انبار اصلی", description: "" }),
      "از قبل وجود دارد",
    );
    const updated = await svc.updateWarehouse(db, manager, hall.id, {
      name: "انبار سالن چاپ شرق",
      description: "",
    });
    expect(updated).toMatchObject({ name: "انبار سالن چاپ شرق", description: null });
    await svc.updateWarehouse(db, manager, hall.id, { name: "انبار سالن چاپ", description: "کاغذ سالن چاپ" });

    await expectAppError(svc.updateWarehouse(db, manager, EMPTY_ID, { name: "x", description: "" }), "پیدا نشد");
    expect(await svc.getWarehouse(db, EMPTY_ID)).toBeNull();

    // toggle: deactivating the last active warehouse is refused
    await svc.setWarehouseActive(db, manager, hall.id, false);
    expect((await svc.listWarehouses(db)).some((warehouse) => warehouse.id === hall.id)).toBe(false);
    expect(
      (await svc.listWarehouses(db, { includeInactive: true })).some((warehouse) => warehouse.id === hall.id),
    ).toBe(true);
    await expectAppError(svc.setWarehouseActive(db, manager, hall.id, false), "از قبل غیرفعال");
    await expectAppError(svc.setWarehouseActive(db, manager, mainWarehouse, false), "حداقل یک انبار فعال");
    await svc.setWarehouseActive(db, manager, hall.id, true);
    await expectAppError(svc.setWarehouseActive(db, manager, hall.id, true), "از قبل فعال");
    await expectAppError(svc.setWarehouseActive(db, operator, hall.id, false), "دسترسی ندارید");
  });
});

// ---------- stock from transactions ----------

describe("stock from transactions", () => {
  it("computes stock as the sum of transactions, per warehouse", async () => {
    // validation and guards
    await expectAppError(svc.createTransaction(db, viewer, txRaw()), "دسترسی ندارید");
    await expectAppError(svc.createTransaction(db, operator, txRaw()), "فقط می‌توانید خروج");
    await expectAppError(svc.createTransaction(db, admin, txRaw({ itemId: EMPTY_ID })), "کالا پیدا نشد");
    await expectAppError(
      svc.createTransaction(db, admin, txRaw({ warehouseId: EMPTY_ID })),
      "انبار انتخاب‌شده پیدا نشد",
    );
    await expectAppError(svc.createTransaction(db, admin, txRaw({ itemId: serviceId })), "انبارداری ندارد");
    await expectAppError(svc.createTransaction(db, admin, txRaw({ quantity: "0" })), "عدد مثبت");

    // an inactive warehouse cannot take new transactions
    const old = await svc.createWarehouse(db, admin, { name: "انبار قدیمی", description: "" });
    await svc.setWarehouseActive(db, admin, old.id, false);
    await expectAppError(
      svc.createTransaction(db, admin, txRaw({ warehouseId: old.id })),
      "غیرفعال است",
    );

    // empty item: no stock rows yet
    expect(await itemStock(mainWarehouse, paperId)).toBe(0);

    // in 100 → out 30 → return 10 in the main warehouse
    const first = await svc.createTransaction(db, manager, txRaw({ note: "خرید اولیه" }));
    expect(first).toMatchObject({ itemId: paperId, type: "in", quantity: 100 });
    expect(await itemStock(mainWarehouse, paperId)).toBe(100);
    expect(await svc.getTotalStock(db, paperId)).toBe(100);

    await svc.createTransaction(db, manager, txRaw({ type: "out", quantity: "۳۰" })); // Persian digits
    expect(await itemStock(mainWarehouse, paperId)).toBe(70);

    await svc.createTransaction(db, manager, txRaw({ type: "return", quantity: "10" }));
    expect(await itemStock(mainWarehouse, paperId)).toBe(80);

    // stock is not a field: the rows sum up to the stock
    const listMain = await svc.listTransactions(db, { itemId: paperId, warehouseId: mainWarehouse });
    expect(listMain.total).toBe(3);
    expect(listMain.rows.reduce((sum, row) => sum + row.quantity, 0)).toBe(80);
    expect(listMain.rows.map((row) => row.type).sort()).toEqual(["in", "out", "return"]);
    const outRow = listMain.rows.find((row) => row.type === "out")!;
    expect(outRow).toMatchObject({ quantity: -30, countedQuantity: null, createdByName: "مدیر انبار تست" });
    expect(outRow.occurredOn).toBe("2026-12-20");

    // a second warehouse has its own stock
    await svc.createTransaction(db, manager, txRaw({ warehouseId: hallWarehouse, type: "in", quantity: "20" }));
    expect(await itemStock(mainWarehouse, paperId)).toBe(80);
    expect(await itemStock(hallWarehouse, paperId)).toBe(20);
    expect(await svc.getTotalStock(db, paperId)).toBe(100);

    // an out cannot take more than the warehouse has
    await expectAppError(
      svc.createTransaction(db, manager, txRaw({ warehouseId: hallWarehouse, type: "out", quantity: "25" })),
      "موجودی کافی نیست",
    );
    expect(await itemStock(hallWarehouse, paperId)).toBe(20);

    // ink: in 8 kg → out 4 kg → below its minimum of 5 kg
    await svc.createTransaction(db, manager, txRaw({ itemId: inkId, type: "in", quantity: "8" }));
    expect(await itemStock(mainWarehouse, inkId)).toBe(8);
    await svc.createTransaction(db, manager, txRaw({ itemId: inkId, type: "out", quantity: "4" }));
    expect(await itemStock(mainWarehouse, inkId)).toBe(4);

    const paper = (await svc.getItemStockDetail(db, paperId))!;
    expect(paper).toMatchObject({ trackInventory: true, minStock: 100, totalStock: 100, isLow: false });
    expect(
      paper.warehouses.find((warehouse) => warehouse.warehouseId === hallWarehouse),
    ).toMatchObject({ quantity: 20 });
    expect(paper.transactions.length).toBe(4);
    const ink = (await svc.getItemStockDetail(db, inkId))!;
    expect(ink).toMatchObject({ minStock: 5, totalStock: 4, isLow: true });
    expect(await svc.getItemStockDetail(db, EMPTY_ID)).toBeNull();
    const serviceItem = (await svc.getItemStockDetail(db, serviceId))!;
    expect(serviceItem.trackInventory).toBe(false);
  });

  it("lets inventory.issue users record only an out", async () => {
    // the operator (inventory.view + inventory.issue) can issue material
    const issued = await svc.createTransaction(db, operator, txRaw({ type: "out", quantity: "5", note: "مصرف" }));
    expect(issued).toMatchObject({ type: "out", quantity: -5 });
    expect(await itemStock(mainWarehouse, paperId)).toBe(75);

    await expectAppError(svc.createTransaction(db, operator, txRaw({ type: "in", quantity: "5" })), "فقط می‌توانید خروج");
    await expectAppError(svc.createTransaction(db, operator, txRaw({ type: "return", quantity: "5" })), "فقط می‌توانید خروج");
    await expectAppError(
      svc.createTransaction(db, operator, txRaw({ type: "adjust", countedQuantity: "1" })),
      "فقط می‌توانید خروج",
    );
    await expectAppError(
      svc.createTransaction(db, viewer, txRaw({ type: "out", quantity: "5" })),
      "دسترسی ندارید",
    );
  });
});

// ---------- adjustment and reversal ----------

describe("stock adjustment and reversal", () => {
  let wrongOutId = "";
  let reverseId = "";
  let initialInId = "";

  it("adjusts stock by the counted amount and the difference", async () => {
    // paper in main is 75 now
    expect(await itemStock(mainWarehouse, paperId)).toBe(75);

    const up = await svc.createTransaction(
      db,
      manager,
      txRaw({ type: "adjust", quantity: "", countedQuantity: "۹۵", note: "شمارش پایان ماه" }),
    );
    expect(up).toMatchObject({ type: "adjust", quantity: 20 });
    expect(await itemStock(mainWarehouse, paperId)).toBe(95);

    const rows = await svc.listTransactions(db, { itemId: paperId, type: "adjust" });
    expect(rows.total).toBe(1);
    expect(rows.rows[0]).toMatchObject({
      type: "adjust",
      quantity: 20,
      countedQuantity: 95,
      note: "شمارش پایان ماه",
    });

    // same counted amount → nothing to record
    await expectAppError(
      svc.createTransaction(db, manager, txRaw({ type: "adjust", quantity: "", countedQuantity: "95" })),
      "برابر است",
    );

    // counted less than the stock → negative difference
    const down = await svc.createTransaction(
      db,
      manager,
      txRaw({ type: "adjust", quantity: "", countedQuantity: "70" }),
    );
    expect(down.quantity).toBe(-25);
    expect(await itemStock(mainWarehouse, paperId)).toBe(70);
    // total = 70 (main) + 20 (hall) = 90 ; minimum is 100 → low
    expect(await svc.getTotalStock(db, paperId)).toBe(90);

    // counted zero is allowed (the whole stock is written off)
    const zero = await svc.createTransaction(db, manager, txRaw({ type: "adjust", quantity: "", countedQuantity: "0" }));
    expect(zero.quantity).toBe(-70);
    expect(await itemStock(mainWarehouse, paperId)).toBe(0);
    // put it back for the next tests: in 80
    await svc.createTransaction(db, manager, txRaw({ type: "in", quantity: "80" }));
    expect(await itemStock(mainWarehouse, paperId)).toBe(80);
  });

  it("reverses a wrong transaction with the opposite row and keeps both rows", async () => {
    const wrong = await svc.createTransaction(
      db,
      manager,
      txRaw({ type: "out", quantity: "10", note: "خروج اشتباه" }),
    );
    wrongOutId = wrong.id;
    expect(await itemStock(mainWarehouse, paperId)).toBe(70);

    await expectAppError(svc.reverseTransaction(db, operator, wrongOutId), "دسترسی ندارید");
    await expectAppError(svc.reverseTransaction(db, manager, EMPTY_ID), "گردش پیدا نشد");

    const reversed = await svc.reverseTransaction(db, manager, wrongOutId);
    reverseId = reversed.id;
    expect(reversed).toMatchObject({ itemId: paperId, quantity: 10 });
    expect(await itemStock(mainWarehouse, paperId)).toBe(80);

    const all = await svc.listTransactions(db, { itemId: paperId, warehouseId: mainWarehouse });
    const original = all.rows.find((row) => row.id === wrongOutId)!;
    const reversal = all.rows.find((row) => row.id === reverseId)!;
    expect(original).toMatchObject({ type: "out", quantity: -10, reversedById: reverseId, reversalOfId: null });
    expect(reversal).toMatchObject({
      type: "reversal",
      quantity: 10,
      reversalOfId: wrongOutId,
      reversedById: null,
    });
    expect(reversal.note).toContain("معکوس گردش");
    expect(reversal.note).toContain("خروج (مصرف)");
    expect(reversal.occurredOn).toBe(todayIsoDate());
    // the original row was not deleted or changed
    expect(original.note).toBe("خروج اشتباه");
    expect(original.createdByName).toBe("مدیر انبار تست");

    // one reversal per row; a reversal cannot be reversed again
    await expectAppError(svc.reverseTransaction(db, manager, wrongOutId), "قبلاً معکوس شده");
    await expectAppError(svc.reverseTransaction(db, manager, reverseId), "نمی‌توان دوباره معکوس");
  });

  it("does not allow a reversal that would make the stock negative", async () => {
    // the first «in 100» of the main warehouse; reversing it now takes 100 from 80
    const rows = await svc.listTransactions(db, { itemId: paperId, warehouseId: mainWarehouse, pageSize: 100 });
    initialInId = rows.rows.find((row) => row.type === "in" && row.quantity === 100 && row.note === "خرید اولیه")!.id;
    await expectAppError(svc.reverseTransaction(db, manager, initialInId), "موجودی کافی نیست");
    expect(await itemStock(mainWarehouse, paperId)).toBe(80);
  });
});

// ---------- low stock, search, pagination and value ----------

describe("low stock warning, search, pagination and value", () => {
  it("marks items below their minimum stock and filters them", async () => {
    // paper total = 80 (main) + 20 (hall) = 100, minimum 100 → not low yet; ink 4 < 5 → low
    let stock = await svc.listStock(db);
    expect(stock.trackedCount).toBe(2);
    expect(stock.lowCount).toBe(1);
    expect(stock.rows.find((row) => row.itemId === inkId)).toMatchObject({ isLow: true, stock: 4, minStock: 5 });
    expect(stock.rows.find((row) => row.itemId === paperId)).toMatchObject({ isLow: false, stock: 100 });

    // out 30 from main → paper 70 total → low
    await svc.createTransaction(db, manager, txRaw({ type: "out", quantity: "30" }));
    stock = await svc.listStock(db);
    expect(stock.lowCount).toBe(2);
    expect(stock.rows.find((row) => row.itemId === paperId)).toMatchObject({ isLow: true, stock: 70, totalStock: 70 });
    expect(stock.rows.find((row) => row.itemId === paperId)!.value).toBe(70 * 1200);

    const lowOnly = await svc.listStock(db, { lowOnly: true });
    expect(lowOnly.total).toBe(2);
    expect(lowOnly.rows.every((row) => row.isLow)).toBe(true);

    // per warehouse: paper has 70 in main and 20 in hall; low is judged on the total
    const hallOnly = await svc.listStock(db, { warehouseId: hallWarehouse });
    const hallPaper = hallOnly.rows.find((row) => row.itemId === paperId)!;
    expect(hallPaper).toMatchObject({ stock: 20, totalStock: 70, isLow: true, value: 20 * 1200 });
    const hallInk = hallOnly.rows.find((row) => row.itemId === inkId)!;
    expect(hallInk).toMatchObject({ stock: 0, totalStock: 4, isLow: true, value: 0 });

    // low only in the hall warehouse: both items have no stock there
    const hallLow = await svc.listStock(db, { warehouseId: hallWarehouse, lowOnly: true });
    expect(hallLow.total).toBe(2);

    // restock paper: in 100 → main 150, total 170 → normal
    await svc.createTransaction(db, manager, txRaw({ type: "in", quantity: "100" }));
    stock = await svc.listStock(db);
    expect(stock.lowCount).toBe(1);
    expect(stock.rows.find((row) => row.itemId === paperId)).toMatchObject({ isLow: false, stock: 170 });
    const lowAfter = await svc.listStock(db, { lowOnly: true });
    expect(lowAfter.rows.map((row) => row.itemId)).toEqual([inkId]);

    // statistics for the dashboard
    const stats = await svc.getInventoryStats(db);
    expect(stats).toMatchObject({ trackedItems: 2, lowStockCount: 1, activeWarehouses: 2 });
    // 170 * 1200 + 4 * 50000 = 204000 + 200000 = 404000
    expect(stats.totalValue).toBe(404000);
  });

  it("searches by name and code and paginates", async () => {
    const byName = await svc.listStock(db, { q: "کاغذ" });
    expect(byName.total).toBe(1);
    expect(byName.rows[0]).toMatchObject({ itemId: paperId, code: paperCode });

    const byCode = await svc.listStock(db, { q: paperCode.toLowerCase() });
    expect(byCode.rows.map((row) => row.itemId)).toEqual([paperId]);

    const inkSearch = await svc.listStock(db, { q: "مرکب" });
    expect(inkSearch.rows.map((row) => row.itemId)).toEqual([inkId]);
    expect(inkSearch.rows[0].code).toBe(inkCode);

    const nothing = await svc.listStock(db, { q: "چیزی-که-نیست" });
    expect(nothing.total).toBe(0);
    expect(nothing.rows).toEqual([]);

    // the service without inventory is not in the stock list
    const all = await svc.listStock(db, { q: "خدمات" });
    expect(all.total).toBe(0);

    const page1 = await svc.listStock(db, { pageSize: 1, page: 1 });
    expect(page1).toMatchObject({ total: 2, totalPages: 2, page: 1, pageSize: 1 });
    expect(page1.rows).toHaveLength(1);
    const page2 = await svc.listStock(db, { pageSize: 1, page: 2 });
    expect(page2.rows).toHaveLength(1);
    expect(page2.rows[0].itemId).not.toBe(page1.rows[0].itemId);
    const page99 = await svc.listStock(db, { pageSize: 1, page: 99 });
    expect(page99.page).toBe(2);

    // the stock list total value is the sum of all matching rows
    expect(page1.totalValue).toBe(404000);
  });
});

// ---------- links to orders and jobs ----------

describe("links to an order or a job", () => {
  let orderA = "";
  let jobA = "";
  let orderB = "";
  let jobB = "";

  it("stores the optional order and job and validates them", async () => {
    const a = await createOrderWithJob("کارت ویزیت");
    orderA = a.orderId;
    jobA = a.jobId;
    const b = await createOrderWithJob("تراکت");
    orderB = b.orderId;
    jobB = b.jobId;

    // a job alone fills the order too
    const withJob = await svc.createTransaction(
      db,
      manager,
      txRaw({ itemId: inkId, type: "in", quantity: "1", jobId: jobA, note: "خرید برای کار" }),
    );
    const detail = (await svc.getItemStockDetail(db, inkId))!;
    const jobRow = detail.transactions.find((row) => row.id === withJob.id)!;
    expect(jobRow).toMatchObject({ orderId: orderA, jobId: jobA });
    const order = (await orderSvc.getOrder(db, orderA))!;
    expect(jobRow.orderNumber).toBe(order.number);
    expect(jobRow.jobDescription).toBe("کارت ویزیت");

    // an order alone is fine
    const withOrder = await svc.createTransaction(
      db,
      manager,
      txRaw({ itemId: inkId, type: "out", quantity: "1", orderId: orderB }),
    );
    const orderRow = (await svc.listTransactions(db, { itemId: inkId, pageSize: 100 })).rows.find(
      (row) => row.id === withOrder.id,
    )!;
    expect(orderRow).toMatchObject({ orderId: orderB, jobId: null });
    expect(orderRow.orderNumber).toMatch(/^OR-/);
    expect(orderRow.jobDescription).toBeNull();

    // both, matching
    const both = await svc.createTransaction(
      db,
      manager,
      txRaw({ itemId: inkId, type: "return", quantity: "1", orderId: orderA, jobId: jobA }),
    );
    const bothRow = (await svc.listTransactions(db, { itemId: inkId, pageSize: 100 })).rows.find(
      (row) => row.id === both.id,
    )!;
    expect(bothRow).toMatchObject({ orderId: orderA, jobId: jobA });

    // both, but the job belongs to another order
    await expectAppError(
      svc.createTransaction(db, manager, txRaw({ type: "out", quantity: "1", orderId: orderA, jobId: jobB })),
      "تعلق ندارد",
    );
    await expectAppError(
      svc.createTransaction(db, manager, txRaw({ type: "out", quantity: "1", orderId: EMPTY_ID })),
      "سفارش انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createTransaction(db, manager, txRaw({ type: "out", quantity: "1", jobId: EMPTY_ID })),
      "کار انتخاب‌شده پیدا نشد",
    );

    // filtering transactions by warehouse and type
    const outRows = await svc.listTransactions(db, { type: "out", warehouseId: mainWarehouse });
    expect(outRows.rows.every((row) => row.type === "out" && row.warehouseId === mainWarehouse)).toBe(true);
    expect(outRows.total).toBeGreaterThan(0);

    // pagination of transactions
    const txPage1 = await svc.listTransactions(db, { pageSize: 2, page: 1 });
    expect(txPage1.rows).toHaveLength(2);
    expect(txPage1.totalPages).toBe(Math.ceil(txPage1.total / 2));
    expect(txPage1.total).toBeGreaterThan(2);
  });
});

// ---------- CSV export ----------

describe("CSV export", () => {
  it("exports stock and transactions with headers and values", async () => {
    // ink is 5 kg after the link tests; use 1 kg → 4 kg < minimum 5 kg → low again
    await svc.createTransaction(db, manager, txRaw({ itemId: inkId, type: "out", quantity: "1" }));
    const stockCsv = await svc.exportStockCsv(db);
    const stockLines = stockCsv.replace(/^\uFEFF/, "").trim().split(/\r\n/);
    expect(stockLines[0]).toContain("کد,نام کالا,دسته‌بندی,واحد,انبار,موجودی,حداقل موجودی,وضعیت");
    expect(stockLines[0]).toContain("ارزش موجودی");
    expect(stockCsv).toContain(paperCode);
    expect(stockCsv).toContain("کاغذ تحریر ۸۰ گرم");
    expect(stockCsv).toContain("همه انبارها");
    expect(stockCsv).toContain(inkCode);
    // ink is low, paper is not
    expect(stockCsv).toContain("کمبود");
    expect(stockCsv).toContain("عادی");
    // the item without inventory is not exported
    expect(stockCsv).not.toContain(serviceCode);
    expect(stockLines.filter((line) => line !== stockLines[0])).toHaveLength(2);

    const hallCsv = await svc.exportStockCsv(db, { warehouseId: hallWarehouse });
    expect(hallCsv).toContain("انبار سالن چاپ");
    const hallPaperLine = hallCsv.split(/\r\n/).find((line) => line.includes(paperCode))!;
    expect(hallPaperLine).toContain("انبار سالن چاپ,20,100,عادی");

    const txCsv = await svc.exportTransactionsCsv(db);
    const txLines = txCsv.replace(/^\uFEFF/, "").trim().split(/\r\n/);
    expect(txLines[0]).toBe(
      "تاریخ,کد کالا,نام کالا,انبار,نوع گردش,تعداد,مقدار شمارش‌شده,سفارش,کار,فاکتور خرید,کاربر,توضیح",
    );
    expect(txCsv).toContain("خرید اولیه");
    expect(txCsv).toContain("معکوس گردش");
    expect(txCsv).toContain("OR-");
    expect(txCsv).toContain("کارت ویزیت");

    const outOnly = await svc.exportTransactionsCsv(db, { type: "out", warehouseId: mainWarehouse });
    expect(outOnly).toContain("خروج (مصرف)");
    expect(outOnly).not.toContain("ورود (خرید)");
    expect(outOnly).not.toContain("انبار سالن چاپ");
  });
});


// ---------- multi-row (batch) transaction entry ----------

describe("batch transaction entry", () => {
  it("saves all rows together and rolls back everything when one row fails", async () => {
    const before = await itemStock(mainWarehouse, paperId);
    const saved = await svc.createTransactionsBatch(db, admin, [
      txRaw({ type: "in", quantity: "25", note: "سطر اول دسته" }),
      txRaw({ type: "out", quantity: "5", note: "سطر دوم دسته" }),
    ]);
    expect(saved.count).toBe(2);
    expect(saved.itemIds).toEqual([paperId]);
    expect(await itemStock(mainWarehouse, paperId)).toBe(before + 20);

    await expectAppError(svc.createTransactionsBatch(db, admin, []), "حداقل یک سطر");
    await expectAppError(
      svc.createTransactionsBatch(db, admin, [
        txRaw({ type: "in", quantity: "10", note: "سطر سالم" }),
        txRaw({ type: "out", quantity: "999999", note: "سطر خراب" }),
      ]),
      "سطر ۲",
    );
    // The first row was rolled back too.
    expect(await itemStock(mainWarehouse, paperId)).toBe(before + 20);

    // An issuer without inventory.manage may only record out rows.
    await expectAppError(
      svc.createTransactionsBatch(db, issuer, [
        txRaw({ type: "out", quantity: "1" }),
        txRaw({ type: "in", quantity: "1" }),
      ]),
      "سطر ۲",
    );
    await svc.createTransactionsBatch(db, issuer, [txRaw({ type: "out", quantity: "1" })]);
    expect(await itemStock(mainWarehouse, paperId)).toBe(before + 19);
  });
});
