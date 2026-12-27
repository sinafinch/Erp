import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { addDaysIso, jalaliMonthStart, todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import * as catalogSvc from "@/modules/catalog/service";
import * as customerSvc from "@/modules/customers/service";
import * as employeeSvc from "@/modules/employees/service";
import * as inventorySvc from "@/modules/inventory/service";
import * as invoicingSvc from "@/modules/invoicing/service";
import { invoices } from "@/modules/invoicing/schema";
import * as orderSvc from "@/modules/orders/service";
import { jobs } from "@/modules/orders/schema";
import * as productionSvc from "@/modules/production/service";
import { jobStages, productionStations } from "@/modules/production/schema";
import * as purchaseSvc from "@/modules/purchasing/service";
import { purchaseInvoiceItems, purchaseInvoices } from "@/modules/purchasing/schema";
import { quotes } from "@/modules/quotes/schema";
import { getDashboardData, type DashboardUser } from "./dashboard";
import { matchPreset, rangePresets, resolveReportRange } from "./dates";
import * as svc from "./service";
import type { ReportsActor } from "./service";

let handle: DbHandle;
let db: Db;

const TODAY = todayIsoDate();
const D = (offset: number) => addDaysIso(TODAY, offset);
const RANGE = { from: D(-10), to: TODAY };

let admin: ReportsActor;
let manager: ReportsActor;
let operator: ReportsActor;
let reportsOnly: ReportsActor;
let reportsAndInvoicing: ReportsActor;
let noReports: ReportsActor;

let custA = "";
let custB = "";
let paperA = ""; // latest purchase price 540 (after 10% discount)
let inkB = "";
let paperD = ""; // no purchase → catalog base price 2000
let serviceC = ""; // no purchase, base price 0 → note بدون بهای خرید
let lowItem = ""; // stock 0, min 12 → low

let orderA1 = "";
let jobA1 = "";
let jobA2 = "";
let orderBold = "";
let jobBold = "";
let jobBoldDone = "";
let orderC = "";

let station1 = "";
let station2 = "";

let invoiceA1 = "";
let invoiceA2 = "";
let invoiceB1 = "";
let invoiceDraft = "";
let invoiceCancelled = "";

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

function adminActor() {
  return { id: admin.id, fullName: admin.fullName };
}

function purchaseRaw(supplierId: string, invoiceDate: string, lines: Array<{ itemId: string; quantity: string; unitPrice: string; discountPercent?: string }>, warehouseId: string) {
  return {
    supplierId,
    supplierInvoiceNumber: "",
    invoiceDate,
    warehouseId,
    notes: "",
    discountAmount: "",
    taxRate: "0",
    lines: lines.map((line) => ({
      id: "",
      itemId: line.itemId,
      description: "",
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent ?? "0",
      warehouseId: "",
    })),
  };
}

async function issueInvoice(customerId: string, issueDate: string, lines: Array<{ itemId?: string; description: string; quantity: string; unitPrice: string }>) {
  const created = await invoicingSvc.createInvoice(db, manager, {
    customerId,
    issueDate,
    dueDate: "",
    orderId: "",
    jobId: "",
    notes: "",
    discountAmount: "",
    taxRate: "0",
    lines: lines.map((line) => ({
      itemId: line.itemId ?? "",
      description: line.description,
      quantity: line.quantity,
      unit: "piece",
      unitPrice: line.unitPrice,
      discountPercent: "0",
    })),
  });
  await invoicingSvc.changeInvoiceStatus(db, manager, created.id, "issued", {});
  return created.id;
}

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, { adminName: "مدیر آزمایشی", adminEmail: "admin@rep.test", adminPassword: "Admin@12345" });

  const adminUser = (await listUsers(db)).find((user) => user.email === "admin@rep.test")!;
  admin = { id: adminUser.id, fullName: adminUser.fullName, permissions: ALL_PERMISSIONS };

  const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
  const managerUser = await createUser(db, {
    fullName: "مدیر گزارش تست",
    email: "manager@rep.test",
    password: "User@12345",
    roleId: managerRole.id,
  });
  manager = { id: managerUser.id, fullName: managerUser.fullName, permissions: managerRole.permissions };

  const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
  const operatorUser = await createUser(db, {
    fullName: "اپراتور گزارش تست",
    email: "operator@rep.test",
    password: "User@12345",
    roleId: operatorRole.id,
  });
  operator = { id: operatorUser.id, fullName: operatorUser.fullName, permissions: operatorRole.permissions };

  reportsOnly = { id: operator.id, fullName: "بیننده گزارش", permissions: ["reports.view"] };
  reportsAndInvoicing = {
    id: operator.id,
    fullName: "بیننده گزارش و مالی",
    permissions: ["reports.view", "invoicing.view"],
  };
  noReports = {
    id: operator.id,
    fullName: "بدون دسترسی گزارش",
    permissions: ["orders.view", "invoicing.view", "production.view", "inventory.view"],
  };

  // ---------- customers ----------
  custA = (await customerSvc.createCustomer(db, adminActor(), { type: "individual", name: "مشتری الف", mobile: "09120000001" })).id;
  custB = (await customerSvc.createCustomer(db, adminActor(), { type: "company", name: "شرکت ب نمونه", economicCode: "12345678901" })).id;

  // ---------- catalog items ----------
  const categories = await catalogSvc.listCategories(db);
  const paperCategory = categories.find((category) => category.kind === "paper") ?? categories[0];
  const generalCategory = categories.find((category) => category.kind === "general") ?? categories[0];
  paperA = (
    await catalogSvc.createItem(db, adminActor(), {
      name: "کاغذ تحریر گزارش",
      categoryId: paperCategory.id,
      unit: "sheet",
      basePrice: "1000",
      trackInventory: true,
      minStock: "80",
      isActive: true,
    })
  ).id;
  inkB = (
    await catalogSvc.createItem(db, adminActor(), {
      name: "مرکب گزارش",
      categoryId: generalCategory.id,
      unit: "kg",
      basePrice: "50000",
      trackInventory: true,
      minStock: "2",
      isActive: true,
    })
  ).id;
  paperD = (
    await catalogSvc.createItem(db, adminActor(), {
      name: "کاغذ گلاسه گزارش",
      categoryId: paperCategory.id,
      unit: "sheet",
      basePrice: "2000",
      trackInventory: true,
      minStock: "10",
      isActive: true,
    })
  ).id;
  serviceC = (
    await catalogSvc.createItem(db, adminActor(), {
      name: "خدمات طراحی گزارش",
      categoryId: generalCategory.id,
      unit: "piece",
      basePrice: "0",
      trackInventory: false,
      isActive: true,
    })
  ).id;
  lowItem = (
    await catalogSvc.createItem(db, adminActor(), {
      name: "چسب صحافی گزارش",
      categoryId: generalCategory.id,
      unit: "kg",
      basePrice: "100000",
      trackInventory: true,
      minStock: "12",
      isActive: true,
    })
  ).id;

  // ---------- purchases ----------
  const supplier = await purchaseSvc.createSupplier(db, manager, {
    type: "company",
    name: "تأمین‌کننده گزارش",
    economicCode: "",
    contactPerson: "",
    phone: "",
    mobile: "09120000002",
    email: "",
    city: "",
    address: "",
    paymentTerms: "",
    notes: "",
    isActive: true,
    itemIds: [],
  });
  const supplierId = supplier.id;

  const warehouses = await inventorySvc.listWarehouses(db);
  const mainWarehouse = warehouses[0].id;
  const makePurchase = async (date: string, lines: Array<{ itemId: string; quantity: string; unitPrice: string; discountPercent?: string }>, receive: "yes" | "no" | "cancel") => {
    const created = await purchaseSvc.createPurchaseInvoice(
      db,
      manager,
      purchaseRaw(supplierId, date, lines, mainWarehouse),
    );
    if (receive === "yes") {
      await purchaseSvc.changePurchaseStatus(db, manager, created.id, "received", { receivedDate: date });
    } else if (receive === "no") {
      await purchaseSvc.changePurchaseStatus(db, manager, created.id, "ordered", {});
    } else {
      await purchaseSvc.changePurchaseStatus(db, manager, created.id, "cancelled", {});
    }
    return created.id;
  };

  // Old purchase of paperA (100 @ 800), received.
  await makePurchase(D(-15), [{ itemId: paperA, quantity: "100", unitPrice: "800" }], "yes");
  // Later purchase: paperA 50 @ 600 with 10% line discount → 540; inkB 5 @ 40000, both received.
  await makePurchase(
    D(-5),
    [
      { itemId: paperA, quantity: "50", unitPrice: "600", discountPercent: "10" },
      { itemId: inkB, quantity: "5", unitPrice: "40000" },
    ],
    "yes",
  );
  // Cancelled purchase with a very different price: must be ignored for cost.
  await makePurchase(D(-1), [{ itemId: paperA, quantity: "10", unitPrice: "999" }], "cancel");
  // An ordered (waiting for goods) invoice: counted by the dashboard.
  await makePurchase(D(0), [{ itemId: lowItem, quantity: "10", unitPrice: "90000" }], "no");
  // A draft purchase for the ignored-in-cost check is not needed; the cancelled one above is enough.

  // Direct cancelled purchase with the newest date for paperA to prove it is ignored.
  const [cancelledPurchase] = await db
    .insert(purchaseInvoices)
    .values({
      number: "PO-9999-0001",
      supplierId,
      invoiceDate: D(0),
      warehouseId: mainWarehouse,
      status: "cancelled",
      subtotal: 9990,
      total: 9990,
      currency: "toman",
    })
    .returning();
  await db.insert(purchaseInvoiceItems).values({
    invoiceId: cancelledPurchase.id,
    position: 0,
    itemId: paperA,
    description: "لغوشده",
    unit: "sheet",
    warehouseId: mainWarehouse,
    quantity: 10,
    unitPrice: 999,
    discountPercent: 0,
    amount: 9990,
  });

  // ---------- invoices ----------
  // A1: paperA 10 @ 5000 (cost 10×540=5400) + service 1 @ 100000 (no cost → note).
  invoiceA1 = await issueInvoice(custA, D(-2), [
    { itemId: paperA, description: "چاپ کاغذ تحریر", quantity: "10", unitPrice: "5000" },
    { itemId: serviceC, description: "طراحی", quantity: "1", unitPrice: "100000" },
  ]);
  // A2: inkB 2 @ 60000 (cost 2×40000=80000).
  invoiceA2 = await issueInvoice(custA, D(-1), [
    { itemId: inkB, description: "چاپ مرکب", quantity: "2", unitPrice: "60000" },
  ]);
  // B1: paperD 5 @ 3000 (no purchase → catalog base price 2000 → cost 10000).
  invoiceB1 = await issueInvoice(custB, D(-1), [
    { itemId: paperD, description: "چاپ گلاسه", quantity: "5", unitPrice: "3000" },
  ]);
  // Draft invoice: excluded from every report.
  invoiceDraft = (
    await invoicingSvc.createInvoice(db, manager, {
      customerId: custB,
      issueDate: D(-1),
      dueDate: "",
      orderId: "",
      jobId: "",
      notes: "",
      discountAmount: "",
      taxRate: "0",
      lines: [
        {
          itemId: paperD,
          description: "پیش‌نویس",
          quantity: "100",
          unit: "piece",
          unitPrice: "1000",
          discountPercent: "0",
        },
      ],
    })
  ).id;
  // Cancelled issued invoice: excluded from every report.
  invoiceCancelled = await issueInvoice(custB, D(-1), [
    { itemId: paperD, description: "لغوشده", quantity: "50", unitPrice: "3000" },
  ]);
  await invoicingSvc.changeInvoiceStatus(db, manager, invoiceCancelled, "cancelled", {});

  // Payment of 50000 on A1 today (this month, active).
  await invoicingSvc.recordPayment(db, manager, invoiceA1, {
    amount: "50000",
    paidOn: TODAY,
    method: "cash",
    reference: "",
    chequeDueDate: "",
    notes: "",
  });

  // ---------- orders & jobs ----------
  const orderA = await orderSvc.createManualOrder(db, admin as never, {
    customerId: custA,
    orderDate: D(-1),
    deliveryDate: D(3),
    notes: "",
    jobs: [
      {
        description: "کار الف ۱",
        quantity: "100",
        runSize: "1000",
        assigneeId: admin.id,
        printSize: "A4",
        paperType: "تحریر",
        grammage: "80",
        colorMode: "one",
        colorCount: "1",
        postPress: "",
      },
      {
        description: "کار الف ۲",
        quantity: "200",
        runSize: "1000",
        assigneeId: manager.id,
        printSize: "A4",
        paperType: "تحریر",
        grammage: "80",
        colorMode: "one",
        colorCount: "1",
        postPress: "",
      },
    ],
  });
  orderA1 = orderA.id;
  const orderADetail = (await orderSvc.getOrder(db, orderA1))!;
  jobA1 = orderADetail.jobs[0].id;
  jobA2 = orderADetail.jobs[1].id;

  // Old order of custA (outside the order count range), not overdue.
  await orderSvc.createManualOrder(db, admin as never, {
    customerId: custA,
    orderDate: D(-20),
    deliveryDate: D(5),
    notes: "",
    jobs: [
      {
        description: "کار قدیمی الف",
        quantity: "10",
        runSize: "100",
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

  // Overdue order of custB: one pending job (overdue) and one delivered job (not overdue).
  const orderB = await orderSvc.createManualOrder(db, admin as never, {
    customerId: custB,
    orderDate: D(-20),
    deliveryDate: D(-5),
    notes: "",
    jobs: [
      {
        description: "کار قدیمی ب",
        quantity: "10",
        runSize: "100",
        assigneeId: admin.id,
        printSize: "A4",
        paperType: "تحریر",
        grammage: "80",
        colorMode: "one",
        colorCount: "1",
        postPress: "",
      },
      {
        description: "کار تحویل‌شده ب",
        quantity: "10",
        runSize: "100",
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
  orderBold = orderB.id;
  const orderBDetail = (await orderSvc.getOrder(db, orderBold))!;
  jobBold = orderBDetail.jobs[0].id;
  jobBoldDone = orderBDetail.jobs[1].id;
  await db.update(jobs).set({ status: "delivered" }).where(eq(jobs.id, jobBoldDone));

  // Cancelled order with a job in the past: excluded from overdue jobs and open orders.
  const createdOrderC = await orderSvc.createManualOrder(db, admin as never, {
    customerId: custB,
    orderDate: D(-20),
    deliveryDate: D(-5),
    notes: "",
    jobs: [
      {
        description: "کار سفارش لغوشده",
        quantity: "10",
        runSize: "100",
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
  orderC = createdOrderC.id;
  await orderSvc.cancelOrder(db, admin as never, orderC);

  // ---------- stations & stages ----------
  station1 = (await productionSvc.createStation(db, admin as never, { name: "ایستگاه گزارش ۱", kind: "digital" })).id;
  station2 = (await productionSvc.createStation(db, admin as never, { name: "ایستگاه گزارش ۲", kind: "cutting" })).id;

  const at = (date: string, hour: number, minute = 0) => new Date(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);
  const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const future = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const hourLater = new Date(now.getTime() + 60 * 60 * 1000);
  const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  // S1: two done stages in range (90 min on jobA1, 45 min on jobA2), one in-progress overdue stage, one old done stage.
  await db.insert(jobStages).values([
    {
      jobId: jobA1,
      name: "چاپ مرحله ۱",
      stationId: station1,
      status: "done",
      durationMinutes: 60,
      actualStart: at(D(-2), 6, 0),
      actualEnd: at(D(-2), 7, 30),
      plannedEnd: at(D(-2), 7, 30),
    },
    {
      jobId: jobA2,
      name: "چاپ مرحله ۲",
      stationId: station1,
      status: "done",
      durationMinutes: 60,
      actualStart: at(D(-1), 6, 0),
      actualEnd: at(D(-1), 6, 45),
      plannedEnd: at(D(-1), 6, 45),
    },
    {
      jobId: jobA1,
      name: "چاپ در جریان عقب‌افتاده",
      stationId: station1,
      status: "in_progress",
      durationMinutes: 60,
      plannedEnd: past,
    },
    {
      jobId: jobA1,
      name: "چاپ قدیمی",
      stationId: station1,
      status: "done",
      durationMinutes: 30,
      actualStart: at(D(-20), 6, 0),
      actualEnd: at(D(-20), 6, 30),
      plannedEnd: at(D(-20), 6, 30),
    },
  ]);

  // S2: one done stage in range (20 min on jobA2), one overdue pending, one future pending.
  await db.insert(jobStages).values([
    {
      jobId: jobA2,
      name: "برش مرحله ۱",
      stationId: station2,
      status: "done",
      durationMinutes: 30,
      actualStart: at(D(-1), 8, 0),
      actualEnd: at(D(-1), 8, 20),
      plannedEnd: at(D(-1), 8, 20),
    },
    {
      jobId: jobA2,
      name: "برش عقب‌افتاده",
      stationId: station2,
      status: "pending",
      durationMinutes: 30,
      plannedEnd: past,
    },
    {
      jobId: jobA1,
      name: "برش آینده",
      stationId: station2,
      status: "pending",
      durationMinutes: 30,
      plannedEnd: future,
    },
  ]);

  // Today's schedule: two overlapping pending stages on S1 (one conflict pair).
  await db.insert(jobStages).values([
    {
      jobId: jobA1,
      name: "چاپ امروز ۱",
      stationId: station1,
      status: "pending",
      durationMinutes: 60,
      plannedStart: hourAgo,
      plannedEnd: hourLater,
    },
    {
      jobId: jobA2,
      name: "چاپ امروز ۲",
      stationId: station1,
      status: "pending",
      durationMinutes: 60,
      plannedStart: now,
      plannedEnd: twoHoursLater,
    },
  ]);

  // ---------- inventory movements ----------
  const move = async (itemId: string, type: string, quantity: string, occurredOn: string) =>
    (
      await inventorySvc.createTransaction(db, admin as never, {
        itemId,
        warehouseId: mainWarehouse,
        type,
        quantity,
        countedQuantity: "",
        occurredOn,
        note: "گردش گزارش",
        orderId: "",
        jobId: "",
      })
    ).id;

  // paperA: received 100 + 50 = 150; out 20 (older) + 5 + 40 + 7 (reversed; +7 back from reversal) → 85 (>= min 80).
  await move(paperA, "out", "20", D(-2));
  await move(paperA, "out", "5", D(-1));
  const reversedOut = await move(paperA, "out", "7", D(-1));
  await inventorySvc.reverseTransaction(db, admin as never, reversedOut, "خروج اشتباه");
  await move(paperA, "out", "40", D(-20));
  // inkB: received 5; out 3 → stock 2 (>= min 2).
  await move(inkB, "out", "3", D(-1));

  // ---------- employees & leaves ----------
  const employee = await employeeSvc.createEmployee(db, manager, {
    firstName: "کارمند",
    lastName: "گزارش",
    nationalId: "",
    birthDate: "",
    phone: "",
    mobile: "09120000003",
    email: "",
    address: "",
    position: "اپراتور",
    department: "چاپ",
    stationId: "",
    hireDate: D(-30),
    employmentType: "full_time",
    baseSalary: "",
    bankAccount: "",
    isActive: true,
    notes: "",
    userId: "",
  });
  await employeeSvc.createLeave(db, manager, {
    employeeId: employee.id,
    type: "entitlement",
    fromDate: D(1),
    toDate: D(2),
    reason: "",
  });

  // ---------- quotes ----------
  let priceLists = await catalogSvc.listPriceLists(db);
  if (priceLists.length === 0) {
    await catalogSvc.createPriceList(db, { name: "لیست قیمت گزارش", description: "" });
    priceLists = await catalogSvc.listPriceLists(db);
  }
  await db.insert(quotes).values({
    number: "QT-REP-0001",
    customerId: custA,
    priceListId: priceLists[0].id,
    issueDate: TODAY,
    validUntil: D(10),
    status: "sent",
    total: 120000,
    subtotal: 120000,
  });
});

afterAll(async () => {
  await handle.close();
});

// ---------- dates ----------

describe("report dates", () => {
  it("gives presets and resolves the range", () => {
    const presets = rangePresets(TODAY);
    expect(presets.map((preset) => preset.key)).toEqual(["today", "week", "month", "prev-month"]);
    expect(presets[0]).toMatchObject({ from: TODAY, to: TODAY });
    expect(presets[2]).toMatchObject({ from: jalaliMonthStart(TODAY), to: TODAY });
    expect(presets[3].to).toBe(addDaysIso(jalaliMonthStart(TODAY), -1));
    expect(matchPreset({ from: TODAY, to: TODAY }, TODAY)).toBe("today");

    expect(resolveReportRange(undefined, undefined, TODAY)).toEqual({ from: jalaliMonthStart(TODAY), to: TODAY });
    expect(resolveReportRange(D(-10), TODAY, TODAY)).toEqual({ from: D(-10), to: TODAY });
    expect(resolveReportRange("bad", "bad", TODAY)).toEqual({ from: jalaliMonthStart(TODAY), to: TODAY });
    expect(() => resolveReportRange(TODAY, D(-5), TODAY)).toThrow("نباید بعد");
  });
});

// ---------- permissions ----------

describe("report permissions", () => {
  it("needs reports.view; money reports also need invoicing.view", async () => {
    // reports.view alone opens operational reports…
    expect((await svc.getStationPerformanceReport(db, reportsOnly)).rows.length).toBeGreaterThan(0);
    expect((await svc.getOverdueJobsReport(db, reportsOnly)).totalJobs).toBe(1);
    expect(await svc.getConsumptionReport(db, reportsOnly)).toBeTruthy();
    // …but not the money reports.
    await expectAppError(svc.getGrossProfitReport(db, reportsOnly), "دسترسی");
    await expectAppError(svc.getCustomerPerformanceReport(db, reportsOnly), "دسترسی");
    expect(svc.canSeeMoneyReports(reportsOnly)).toBe(false);

    // reports.view + invoicing.view opens them.
    expect(svc.canSeeMoneyReports(reportsAndInvoicing)).toBe(true);
    expect((await svc.getGrossProfitReport(db, reportsAndInvoicing)).rows.length).toBe(3);
    expect((await svc.getCustomerPerformanceReport(db, reportsAndInvoicing)).rows.length).toBe(2);

    // invoicing.view without reports.view is not enough.
    await expectAppError(svc.getGrossProfitReport(db, noReports), "دسترسی");
    await expectAppError(svc.getConsumptionReport(db, noReports), "دسترسی");
    await expectAppError(svc.getOverdueJobsReport(db, noReports), "دسترسی");

    // Default roles have reports.view.
    expect(manager.permissions).toContain("reports.view");
    expect(operator.permissions).toContain("reports.view");
  });
});

// ---------- gross profit ----------

describe("gross profit report", () => {
  it("uses the latest purchase price, then the catalog price, then zero with a note", async () => {
    const report = await svc.getGrossProfitReport(db, manager, RANGE);
    expect(report.rows).toHaveLength(3);
    const byNumber = new Map(report.rows.map((row) => [row.number, row]));

    // A1: paperA cost 540 each (latest non-cancelled purchase, after 10% discount) + service with no cost.
    const a1 = byNumber.get("INV-1405-0001")!;
    expect(a1).toMatchObject({
      customerName: "مشتری الف",
      issueDate: D(-2),
      total: 150000,
      cost: 5400,
      profit: 144600,
      marginPercent: 96.4,
      note: "بدون بهای خرید",
    });
    // A2: inkB cost 40000 each from the same purchase invoice.
    const a2 = byNumber.get("INV-1405-0002")!;
    expect(a2).toMatchObject({
      total: 120000,
      cost: 80000,
      profit: 40000,
      marginPercent: 33.33,
      note: null,
    });
    // B1: paperD has no purchase → catalog price 2000 each.
    const b1 = byNumber.get("INV-1405-0003")!;
    expect(b1).toMatchObject({
      customerName: "شرکت ب نمونه",
      total: 15000,
      cost: 10000,
      profit: 5000,
      marginPercent: 33.33,
      note: null,
    });

    // Draft and cancelled invoices are not in the report.
    expect(byNumber.has("INV-1405-0004")).toBe(false);
    expect(byNumber.size).toBe(3);
    expect(report.rows.some((row) => row.invoiceId === invoiceDraft || row.invoiceId === invoiceCancelled)).toBe(false);

    expect(report.totals).toEqual({ total: 285000, cost: 95400, profit: 189600 });
    expect(report.withoutCostCount).toBe(1);
    expect(report.from).toBe(RANGE.from);
    expect(report.to).toBe(RANGE.to);
  });

  it("follows the date range and gives CSV with BOM", async () => {
    const onlyToday = await svc.getGrossProfitReport(db, manager, { from: TODAY, to: TODAY });
    expect(onlyToday.rows).toHaveLength(0);
    expect(onlyToday.totals).toEqual({ total: 0, cost: 0, profit: 0 });

    const onlyA2Day = await svc.getGrossProfitReport(db, manager, { from: D(-1), to: D(-1) });
    expect(onlyA2Day.rows.map((row) => row.number).sort()).toEqual(["INV-1405-0002", "INV-1405-0003"]);

    await expectAppError(svc.getGrossProfitReport(db, manager, { from: TODAY, to: D(-5) }), "نباید بعد");

    // The cancelled `invoiceCancelled` invoice must not change other numbers; sanity check its status.
    const [cancelledRow] = await db.select().from(invoices).where(eq(invoices.id, invoiceCancelled));
    expect(cancelledRow.status).toBe("cancelled");

    const csv = svc.grossProfitCsv(await svc.getGrossProfitReport(db, manager, RANGE));
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(5); // header + 3 rows + total
    expect(lines[0]).toContain("سود ناخالص");
    expect(lines[0]).toContain("یادداشت");
    // Rows are ordered by issue date desc: D(-1) invoices first, then D(-2).
    expect(lines[1]).toContain("INV-1405-0003");
    expect(lines[1]).toContain("شرکت ب نمونه");
    expect(lines[2]).toContain("INV-1405-0002");
    expect(lines[3]).toContain("INV-1405-0001");
    expect(lines[3]).toContain("بدون بهای خرید");
    expect(lines[4]).toBe("جمع کل,,10 تا 0,285000,95400,189600,,1 صورت‌حساب بدون بهای خرید,تومان".replace("10 تا 0", `${RANGE.from} تا ${RANGE.to}`));
  });
});

// ---------- customer performance ----------

describe("customer performance report", () => {
  it("counts orders and invoices in the range, with all-time balance", async () => {
    const report = await svc.getCustomerPerformanceReport(db, manager, RANGE);
    expect(report.rows.map((row) => row.customerName)).toEqual(["مشتری الف", "شرکت ب نمونه"]);

    const a = report.rows[0];
    expect(a).toMatchObject({
      customerId: custA,
      orderCount: 1, // only the order of D(-1) is in the range; the old order is outside
      invoicedTotal: 270000,
      balance: 220000, // A1 remaining 100000 + A2 remaining 120000
      lastOrderDate: D(-1), // the old order of D(-20) is earlier
    });
    const b = report.rows[1];
    expect(b).toMatchObject({
      customerId: custB,
      orderCount: 0, // its only open order is D(-20), outside the range
      invoicedTotal: 15000,
      balance: 15000,
      lastOrderDate: D(-20),
    });

    expect(report.totals).toEqual({ orderCount: 1, invoicedTotal: 285000, balance: 235000 });

    // A range that covers the old orders too.
    const wide = await svc.getCustomerPerformanceReport(db, manager, { from: D(-25), to: TODAY });
    expect(wide.rows.find((row) => row.customerId === custA)!.orderCount).toBe(2);
    expect(wide.rows.find((row) => row.customerId === custB)!.orderCount).toBe(2);
    // Ordered by invoiced amount: A (270000) before B (15000).
    expect(wide.rows.map((row) => row.customerId)).toEqual([custA, custB]);

    // Sorted by invoiced amount descending.
    expect(report.rows[0].invoicedTotal).toBeGreaterThan(report.rows[1].invoicedTotal);

    const csv = svc.customerPerformanceCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("مانده حساب");
    expect(lines[1]).toBe(`مشتری الف,1,270000,220000,${D(-1)},تومان`);
    expect(lines[2]).toBe(`شرکت ب نمونه,0,15000,15000,${D(-20)},تومان`);
    expect(lines[3]).toBe("جمع کل,1,285000,235000,0 تا 0,".replace("0 تا 0", `${RANGE.from} تا ${RANGE.to}`));
  });
});

// ---------- station performance ----------

describe("station performance report", () => {
  it("counts done stages, average minutes and overdue stages per station", async () => {
    const report = await svc.getStationPerformanceReport(db, manager, RANGE);
    const s1 = report.rows.find((row) => row.stationId === station1)!;
    const s2 = report.rows.find((row) => row.stationId === station2)!;

    // S1: done in range: jobA1 (90 min) and jobA2 (45 min) → 2 jobs, 2 stages, avg 68, 1 overdue.
    expect(s1).toMatchObject({
      stationName: "ایستگاه گزارش ۱",
      completedJobs: 2,
      completedStages: 2,
      avgMinutes: 68,
      overdueStages: 1,
    });
    // S2: one done stage (20 min) on jobA2, one overdue pending.
    expect(s2).toMatchObject({
      stationName: "ایستگاه گزارش ۲",
      completedJobs: 1,
      completedStages: 1,
      avgMinutes: 20,
      overdueStages: 1,
    });

    expect(report.totals.completedStages).toBe(3);
    expect(report.totals.overdueStages).toBe(2);
    // Weighted average over the completed stages: (68×2 + 20×1) / 3 = 52.
    expect(report.totals.avgMinutes).toBe(52);

    // The old done stage (D(-20)) is outside the range.
    const inRange = await svc.getStationPerformanceReport(db, manager, { from: D(-3), to: TODAY });
    expect(inRange.rows.find((row) => row.stationId === station1)!.completedStages).toBe(2);
    const onlyOld = await svc.getStationPerformanceReport(db, manager, { from: D(-22), to: D(-19) });
    expect(onlyOld.rows.find((row) => row.stationId === station1)).toMatchObject({
      completedJobs: 1,
      completedStages: 1,
      avgMinutes: 30,
    });

    const csv = svc.stationPerformanceCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines[0]).toContain("میانگین زمان هر مرحله");
    const csvS1 = lines.find((line) => line.startsWith("ایستگاه گزارش ۱,"))!;
    expect(csvS1).toBe("ایستگاه گزارش ۱,فعال,2,2,68,1");
    expect(lines[lines.length - 1]).toBe(`جمع کل,${RANGE.from} تا ${RANGE.to},,3,52,2`);
  });
});

// ---------- overdue jobs ----------

describe("overdue jobs report", () => {
  it("lists open jobs whose delivery date passed, with days overdue and the customer", async () => {
    const report = await svc.getOverdueJobsReport(db, manager, TODAY);
    expect(report.totalJobs).toBe(1);
    expect(report.totalOrders).toBe(1);
    const row = report.rows[0];
    expect(row).toMatchObject({
      jobId: jobBold,
      orderId: orderBold,
      customerName: "شرکت ب نمونه",
      description: "کار قدیمی ب",
      deliveryDate: D(-5),
      daysOverdue: 5,
      assigneeName: admin.fullName,
    });
    // The delivered job of the same order and the job of the cancelled order are not in the list.
    expect(report.rows.some((item) => item.jobId === jobBoldDone)).toBe(false);
    expect(report.rows.some((item) => item.orderId === orderC)).toBe(false);
    // Open jobs of orders that are not due yet are not in the list.
    expect(report.rows.some((item) => item.jobId === jobA1 || item.jobId === jobA2)).toBe(false);

    // Another as-of date: 3 days after the delivery date → 2 days overdue.
    const earlier = await svc.getOverdueJobsReport(db, manager, D(-3));
    expect(earlier.rows[0].daysOverdue).toBe(2);
    // Before the delivery date there is no overdue job.
    const before = await svc.getOverdueJobsReport(db, manager, D(-10));
    expect(before.totalJobs).toBe(0);
    expect(before.rows).toEqual([]);

    const csv = svc.overdueJobsCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("روز تأخیر");
    expect(lines[1]).toBe(
      `${row.orderNumber},شرکت ب نمونه,کار قدیمی ب,${D(-5)},5,${row.status},${admin.fullName}`,
    );
    expect(lines[2]).toBe(`جمع کل,1 کار از 1 سفارش,,${TODAY},,,`);
  });
});

// ---------- consumption ----------

describe("consumption report", () => {
  it("sums out transactions per item in the range and skips reversed rows", async () => {
    const report = await svc.getConsumptionReport(db, manager, RANGE);
    expect(report.rows.map((row) => row.name)).toEqual(["کاغذ تحریر گزارش", "مرکب گزارش"]);
    const paper = report.rows[0];
    expect(paper).toMatchObject({
      itemId: paperA,
      unit: "sheet",
      transactionCount: 2, // 20 and 5; the reversed 7 and the D(-20) out are not counted
      totalQuantity: 25,
    });
    const ink = report.rows[1];
    expect(ink).toMatchObject({ itemId: inkB, unit: "kg", transactionCount: 1, totalQuantity: 3 });
    expect(report.totals).toEqual({ transactionCount: 3, totalQuantity: 28 });

    // Range with only the old out transaction.
    const old = await svc.getConsumptionReport(db, manager, { from: D(-21), to: D(-19) });
    expect(old.rows).toHaveLength(1);
    expect(old.rows[0]).toMatchObject({ itemId: paperA, transactionCount: 1, totalQuantity: 40 });

    const empty = await svc.getConsumptionReport(db, manager, { from: D(1), to: D(5) });
    expect(empty.rows).toEqual([]);
    expect(empty.totals).toEqual({ transactionCount: 0, totalQuantity: 0 });

    const csv = svc.consumptionCsv(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("کد کالا,نام کالا,واحد,تعداد گردش خروج,مجموع مصرف");
    expect(lines[1]).toContain("کاغذ تحریر گزارش,برگ,2,25");
    expect(lines[2]).toContain("مرکب گزارش,کیلوگرم,1,3");
    expect(lines[3]).toBe(`جمع کل,,${RANGE.from} تا ${RANGE.to},3,28`);
  });
});

// ---------- CSV of existing reports ----------

describe("CSV of linked reports", () => {
  it("exports sales, supplier purchases and items to buy with BOM", async () => {
    const sales = await invoicingSvc.getSalesReport(db, RANGE);
    const salesCsv = svc.salesCsv(sales);
    expect(salesCsv.startsWith("\uFEFF")).toBe(true);
    expect(salesCsv).toContain("صورت‌حساب‌های صادرشده");
    expect(salesCsv).toContain("285000");
    expect(salesCsv).toContain("وصولی به تفکیک روش");
    expect(salesCsv).toContain("نقد");

    const suppliers = await purchaseSvc.getSupplierPurchaseReport(db, RANGE);
    const supplierCsv = svc.supplierPurchaseCsv(suppliers);
    expect(supplierCsv.startsWith("\uFEFF")).toBe(true);
    expect(supplierCsv).toContain("تأمین‌کننده گزارش");
    expect(supplierCsv).toContain("جمع کل");

    const toBuy = await purchaseSvc.getItemsToBuyReport(db);
    const toBuyCsv = svc.itemsToBuyCsv(toBuy);
    expect(toBuyCsv.startsWith("\uFEFF")).toBe(true);
    expect(toBuyCsv).toContain("چسب صحافی گزارش");
    expect(toBuyCsv).toContain("کمبود");
  });
});

// ---------- dashboard ----------

describe("dashboard", () => {
  it("computes the numbers of the manager dashboard", async () => {
    const now = new Date();
    const data = await getDashboardData(db, manager, now);

    // Key numbers: open orders (orderA1, orderBold and the old order of custA; orderC is cancelled),
    // one overdue job, the three issued invoices are past their due date, collected this month 50000.
    expect(data.keyNumbers).toMatchObject({
      openOrders: 3, // orderA1, orderBold, old order of custA
      overdueJobs: 1,
      overdueInvoicesCount: 3, // all three issued invoices have dueDate = issueDate (past)
      overdueInvoicesTotal: 235000,
      monthCollected: 50000,
    });

    expect(data.myWork).toEqual({
      openOrders: 3,
      overdueJobs: 1,
      myStationStages: 0,
    });

    // Today block.
    expect(data.today.attendance).toMatchObject({
      presentCount: 0,
      absentCount: 0,
      leaveCount: 0,
      pendingLeaves: 1,
    });
    expect(data.today.purchaseAwaiting).toBe(1); // the ordered purchase invoice
    expect(data.today.quotesAwaiting).toBe(1); // the sent quote

    // Finance block equals the invoicing stats.
    expect(data.finance).toEqual({
      totalBalance: 235000,
      overdueCount: 3,
      overdueTotal: 235000,
      monthCollected: 50000,
    });

    // Production block: today's two overlapping stages on station1, one conflict pair.
    const production = data.production!;
    expect(production.todayStages.map((stage) => stage.name).sort()).toEqual(["چاپ امروز ۱", "چاپ امروز ۲"]);
    expect(production.conflictPairs).toBe(1);
    expect(production.statusCounts.in_progress).toBe(1);
    expect(production.statusCounts.paused).toBe(0);
    expect(production.statusCounts.pending).toBeGreaterThanOrEqual(2);

    // Inventory block: two items below minimum (paperD and lowItem), at most five rows.
    const inventory = data.inventory!;
    expect(inventory.lowStockCount).toBe(2);
    expect(inventory.items).toHaveLength(2);
    expect(inventory.items.map((item) => item.name).sort()).toEqual(["چسب صحافی گزارش", "کاغذ گلاسه گزارش"].sort());
    expect(inventory.items.every((item) => item.stock < item.minStock && item.shortfall > 0)).toBe(true);
  });

  it("filters dashboard blocks by permission", async () => {
    // A user with only dashboard.view gets no blocks and no numbers.
    const empty: DashboardUser = { id: operator.id, fullName: "بی‌دسترسی", permissions: ["dashboard.view"] };
    const none = await getDashboardData(db, empty);
    expect(none.keyNumbers).toEqual({
      openOrders: null,
      overdueJobs: null,
      overdueInvoicesCount: null,
      overdueInvoicesTotal: null,
      monthCollected: null,
    });
    expect(none.myWork).toBeNull();
    expect(none.finance).toBeNull();
    expect(none.production).toBeNull();
    expect(none.inventory).toBeNull();
    expect(none.today).toEqual({ attendance: null, purchaseAwaiting: null, quotesAwaiting: null });

    // Orders only: key cards open orders/overdue jobs, my work block; no money, production or inventory.
    const ordersOnly: DashboardUser = { id: manager.id, fullName: "سفارش‌ها", permissions: ["orders.view"] };
    const orders = await getDashboardData(db, ordersOnly);
    expect(orders.keyNumbers).toMatchObject({ openOrders: 3, overdueJobs: 1, monthCollected: null });
    expect(orders.myWork).toEqual({ openOrders: 3, overdueJobs: 1, myStationStages: 0 });
    expect(orders.finance).toBeNull();
    expect(orders.production).toBeNull();
    expect(orders.inventory).toBeNull();
    expect(orders.today).toEqual({ attendance: null, purchaseAwaiting: null, quotesAwaiting: null });

    // Invoicing only: money numbers and the finance block, nothing else.
    const invoicingOnly: DashboardUser = { id: operator.id, fullName: "مالی", permissions: ["invoicing.view"] };
    const money = await getDashboardData(db, invoicingOnly);
    expect(money.keyNumbers).toMatchObject({ openOrders: null, overdueJobs: null, monthCollected: 50000 });
    expect(money.finance).toMatchObject({ totalBalance: 235000 });
    expect(money.myWork).toBeNull();
    expect(money.production).toBeNull();

    // Employee permission only: attendance rows.
    const employeesOnly: DashboardUser = { id: manager.id, fullName: "کارمندان", permissions: ["employees.view"] };
    const employees = await getDashboardData(db, employeesOnly);
    expect(employees.today.attendance).toMatchObject({ pendingLeaves: 1 });
    expect(employees.today.purchaseAwaiting).toBeNull();
    expect(employees.today.quotesAwaiting).toBeNull();

    // The operator role (default permissions) sees fewer blocks than the manager:
    // no role/user admin data, but the blocks it has permission for.
    const opData = await getDashboardData(db, operator);
    expect(opData.myWork).not.toBeNull();
    expect(opData.finance).not.toBeNull(); // operator has invoicing.view
    expect(opData.production).not.toBeNull();
    expect(opData.inventory).not.toBeNull();
    expect(opData.today.attendance).toMatchObject({ pendingLeaves: 1 });
  });

  it("counts open jobs helper and empty database data", async () => {
    // Sanity of the jobs table state used above.
    const openJobs = await db.select({ id: jobs.id, status: jobs.status }).from(jobs);
    expect(openJobs.length).toBeGreaterThanOrEqual(5);
    const stationRows = await db.select({ id: productionStations.id }).from(productionStations);
    expect(stationRows.length).toBeGreaterThanOrEqual(2);
  });
});
