import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { addDaysIso, jalaliYear, toPersianDigits, todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import * as catalog from "@/modules/catalog/service";
import { customers } from "@/modules/customers/schema";
import * as quoteSvc from "@/modules/quotes/service";
import type { QuoteFormRaw, QuoteLineFormRaw } from "@/modules/quotes/validation";
import * as svc from "./service";
import type { OrderActor } from "./service";
import {
  IN_PROGRESS_JOB_STATUSES,
  allowedJobTransitions,
  canChangeJobStatus,
  deriveOrderStatus,
  isOverdue,
  jobStatusLabel,
  orderStatusLabel,
} from "./status";
import {
  parseConvertJobsJson,
  parseOrderJobsJson,
  validateJobNote,
  type OrderConvertFormRaw,
  type OrderFormRaw,
  type OrderJobFormRaw,
} from "./validation";

let handle: DbHandle;
let db: Db;

let admin: OrderActor;
let operator: OrderActor;
let manager: OrderActor;

let customerAId = "";
let customerBId = "";
let searchCustomerId = "";
let paperItemId = "";
let printItemId = "";
let mainListId = "";

const ADMIN_EMAIL = "admin@test.local";
const OPERATOR_EMAIL = "operator@test.local";
const MANAGER_EMAIL = "manager@test.local";
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";

/** State shared between the conversion test and the job-status tests. */
let flow: { orderId: string; job1Id: string; job2Id: string };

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
    quantity: "5000",
    unitPrice: "1200",
    discountPercent: "2",
    wastePercent: "5",
    priceReason: "",
    printSize: "A4",
    paperType: "تحریر",
    grammage: "80",
    colorMode: "one",
    colorCount: "1",
    postPress: "برش",
    ...overrides,
  };
}

function printLine(overrides: Partial<QuoteLineFormRaw> = {}): QuoteLineFormRaw {
  return {
    itemId: printItemId,
    description: "",
    quantity: "2000",
    unitPrice: "1800",
    discountPercent: "0",
    wastePercent: "0",
    priceReason: "",
    printSize: "A3",
    paperType: "",
    grammage: "",
    colorMode: "two",
    colorCount: "4",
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
    lines: [line(), printLine()],
    ...overrides,
  };
}

async function makeApprovedQuote(customerId = customerAId): Promise<{ id: string; number: string }> {
  const created = await quoteSvc.createQuote(db, admin, quoteInput({ customerId }));
  await quoteSvc.changeQuoteStatus(db, admin, created.id, "sent");
  await quoteSvc.changeQuoteStatus(db, admin, created.id, "approved");
  return created;
}

function convertInput(overrides: Partial<OrderConvertFormRaw> = {}): OrderConvertFormRaw {
  return {
    deliveryDate: addDaysIso(todayIsoDate(), 3),
    notes: "",
    jobs: [
      { assigneeId: admin.id, runSize: "5000" },
      { assigneeId: operator.id, runSize: "" },
    ],
    ...overrides,
  };
}

function manualJob(overrides: Partial<OrderJobFormRaw> = {}): OrderJobFormRaw {
  return {
    description: "کارت ویزیت لمینت مات",
    quantity: "1000",
    runSize: "2000",
    assigneeId: admin.id,
    printSize: "A4",
    paperType: "گلاسه",
    grammage: "135",
    colorMode: "two",
    colorCount: "4",
    postPress: "سلفون مات",
    ...overrides,
  };
}

function orderInput(overrides: Partial<OrderFormRaw> = {}): OrderFormRaw {
  const today = todayIsoDate();
  return {
    customerId: customerAId,
    orderDate: today,
    deliveryDate: addDaysIso(today, 7),
    notes: "تحویل در چاپخانه",
    jobs: [manualJob()],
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

/** Moves a job through the given statuses as the admin. */
async function advanceJob(jobId: string, statuses: string[], actor: OrderActor = admin) {
  let last: Awaited<ReturnType<typeof svc.changeJobStatus>> | null = null;
  for (const status of statuses) {
    last = await svc.changeJobStatus(db, actor, jobId, { status, note: "" });
  }
  return last!;
}

const TO_DELIVERED = ["ready_print", "printing", "ready_delivery", "delivered"];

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
  admin = { id: adminUser.id, fullName: adminUser.fullName, permissions: ALL_PERMISSIONS };

  const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
  const operatorUser = await createUser(db, {
    fullName: "اپراتور تست",
    email: OPERATOR_EMAIL,
    password: "User@12345",
    roleId: operatorRole.id,
  });
  operator = {
    id: operatorUser.id,
    fullName: operatorUser.fullName,
    permissions: operatorRole.permissions,
  };

  const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
  const managerUser = await createUser(db, {
    fullName: "مدیر چاپخانه تست",
    email: MANAGER_EMAIL,
    password: "User@12345",
    roleId: managerRole.id,
  });
  manager = {
    id: managerUser.id,
    fullName: managerUser.fullName,
    permissions: managerRole.permissions,
  };

  const categories = await catalog.listCategories(db);
  const paperCategory = categories.find((c) => c.kind === "paper")!.id;
  const printCategory = categories.find((c) => c.name === "خدمات چاپ")!.id;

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
  mainListId = (await catalog.listPriceLists(db)).find((list) => list.isDefault)!.id;

  customerAId = await insertCustomer("مشتری الف", { mobile: "09121111111" });
  customerBId = await insertCustomer("مشتری ب", { mobile: "09122222222" });
  searchCustomerId = await insertCustomer("مشتری جستجو", {
    mobile: "09127777777",
    phone: "02699999999",
  });
});

afterAll(async () => {
  await handle.close();
});

// ---------- derived status (pure) ----------

describe("derived order status and overdue (pure)", () => {
  it("derives the order status from the job statuses", () => {
    // nothing started
    expect(deriveOrderStatus(["pending", "pending"], false)).toBe("pending");
    // at least one job is ready to print
    expect(deriveOrderStatus(["ready_print", "pending"], false)).toBe("ready_print");
    // any printing or postpress job → in production
    expect(deriveOrderStatus(["printing", "pending"], false)).toBe("in_production");
    expect(deriveOrderStatus(["postpress", "pending"], false)).toBe("in_production");
    expect(deriveOrderStatus(["printing", "ready_delivery"], false)).toBe("in_production");
    // nothing in production, at least one ready for delivery
    expect(deriveOrderStatus(["ready_delivery", "pending"], false)).toBe("ready_delivery");
    expect(deriveOrderStatus(["ready_delivery", "delivered"], false)).toBe("ready_delivery");
    // delivered jobs do not hold the order back
    expect(deriveOrderStatus(["delivered", "delivered"], false)).toBe("delivered");
    expect(deriveOrderStatus(["delivered", "cancelled"], false)).toBe("delivered");
    // cancelled jobs do not hold the order back either
    expect(deriveOrderStatus(["cancelled", "pending"], false)).toBe("pending");
    expect(deriveOrderStatus(["cancelled", "ready_print"], false)).toBe("ready_print");
    expect(deriveOrderStatus(["cancelled", "printing"], false)).toBe("in_production");
    expect(deriveOrderStatus(["cancelled", "delivered"], false)).toBe("delivered");
    // every job cancelled → cancelled
    expect(deriveOrderStatus(["cancelled", "cancelled"], false)).toBe("cancelled");
    expect(deriveOrderStatus([], false)).toBe("cancelled");
    // manual cancel always wins
    expect(deriveOrderStatus(["pending", "printing"], true)).toBe("cancelled");
    expect(deriveOrderStatus(["delivered", "delivered"], true)).toBe("cancelled");
  });

  it("marks an order overdue only after its delivery date while it is open", () => {
    const today = "2026-12-25";
    expect(isOverdue({ deliveryDate: "2026-12-24", status: "pending" }, today)).toBe(true);
    expect(isOverdue({ deliveryDate: "2026-12-24", status: "in_production" }, today)).toBe(true);
    expect(isOverdue({ deliveryDate: "2026-12-24", status: "ready_delivery" }, today)).toBe(true);
    expect(isOverdue({ deliveryDate: "2026-12-24", status: "delivered" }, today)).toBe(false);
    expect(isOverdue({ deliveryDate: "2026-12-24", status: "cancelled" }, today)).toBe(false);
    expect(isOverdue({ deliveryDate: "2026-12-25", status: "pending" }, today)).toBe(false);
    expect(isOverdue({ deliveryDate: "2026-12-26", status: "pending" }, today)).toBe(false);
  });

  it("allows only the defined job status changes", () => {
    expect(canChangeJobStatus("pending", "ready_print")).toBe(true);
    expect(canChangeJobStatus("pending", "cancelled")).toBe(true);
    expect(canChangeJobStatus("pending", "printing")).toBe(false);
    expect(canChangeJobStatus("ready_print", "printing")).toBe(true);
    expect(canChangeJobStatus("ready_print", "pending")).toBe(true);
    expect(canChangeJobStatus("printing", "postpress")).toBe(true);
    expect(canChangeJobStatus("printing", "ready_delivery")).toBe(true);
    expect(canChangeJobStatus("postpress", "ready_delivery")).toBe(true);
    expect(canChangeJobStatus("ready_delivery", "delivered")).toBe(true);
    expect(canChangeJobStatus("ready_delivery", "pending")).toBe(false);
    expect(canChangeJobStatus("delivered", "ready_delivery")).toBe(false);
    expect(canChangeJobStatus("cancelled", "pending")).toBe(false);
    expect(canChangeJobStatus("pending", "unknown")).toBe(false);
    expect(allowedJobTransitions("delivered")).toEqual([]);
    expect(allowedJobTransitions("cancelled")).toEqual([]);
    expect(jobStatusLabel("postpress")).toBe("خدمات پس از چاپ");
    expect(orderStatusLabel("in_production")).toBe("در حال تولید");
  });

  it("validates job notes", () => {
    expect(validateJobNote("")).toBeNull();
    expect(validateJobNote("  برش   انجام شد ")).toBe("برش انجام شد");
    expect(validateJobNote("x".repeat(500))).toHaveLength(500);
    expect(() => validateJobNote("x".repeat(501))).toThrow(AppError);
  });

  it("parses the jobs JSON of the forms", () => {
    expect(parseOrderJobsJson("")).toEqual([]);
    const jobs = parseOrderJobsJson(JSON.stringify([{ description: "کار", quantity: 10, runSize: "" }]));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].description).toBe("کار");
    expect(jobs[0].quantity).toBe("10");
    expect(jobs[0].runSize).toBe("");
    expect(jobs[0].assigneeId).toBe("");
    expect(() => parseOrderJobsJson("not json")).toThrow(AppError);
    expect(parseConvertJobsJson(JSON.stringify([{ assigneeId: "u1", runSize: 200 }]))).toEqual([
      { assigneeId: "u1", runSize: "200" },
    ]);
  });
});

// ---------- permissions ----------

describe("permissions", () => {
  it("gives each default role the right order permissions", async () => {
    const adminRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin))!;
    const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
    const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;

    for (const role of [adminRole, managerRole]) {
      expect(hasPermission(role.permissions, "orders.view")).toBe(true);
      expect(hasPermission(role.permissions, "orders.manage")).toBe(true);
      expect(hasPermission(role.permissions, "jobs.update_status")).toBe(true);
    }
    // The operator sees orders and changes only the status of their own jobs.
    expect(hasPermission(operatorRole.permissions, "orders.view")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "jobs.update_status")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "orders.manage")).toBe(false);
    expect(hasPermission(operatorRole.permissions, "quotes.manage")).toBe(false);
  });
});

// ---------- quote conversion ----------

describe("converting a quote to an order", () => {
  it("copies the lines and print specs and marks the quote as converted", async () => {
    const quote = await makeApprovedQuote();
    const today = todayIsoDate();
    const deliveryDate = addDaysIso(today, 3);

    const result = await svc.convertQuoteToOrder(db, admin, quote.id, {
      deliveryDate,
      notes: "از پیش‌فاکتور تأییدشده",
      jobs: [
        { assigneeId: admin.id, runSize: "5000" },
        { assigneeId: operator.id, runSize: "" },
      ],
    });
    expect(result.number).toBe(`OR-${jalaliYear(today)}-0001`);

    const order = (await svc.getOrder(db, result.id))!;
    expect(order.number).toBe(result.number);
    expect(order.quoteId).toBe(quote.id);
    expect(order.quoteNumber).toBe(quote.number);
    expect(order.customerId).toBe(customerAId);
    expect(order.customerName).toBe("مشتری الف");
    expect(order.orderDate).toBe(today);
    expect(order.deliveryDate).toBe(deliveryDate);
    expect(order.notes).toBe("از پیش‌فاکتور تأییدشده");
    expect(order.status).toBe("pending");
    expect(order.cancelledManually).toBe(false);
    expect(order.createdByName).toBe("مدیر آزمایشی");
    expect(order.isOverdue).toBe(false);
    expect(order.jobs).toHaveLength(2);

    const [first, second] = order.jobs;
    expect(first.description).toBe("کاغذ تحریر ۸۰ گرم");
    expect(first.quantity).toBe(5000);
    expect(first.runSize).toBe(5000);
    expect(first.printSize).toBe("A4");
    expect(first.paperType).toBe("تحریر");
    expect(first.grammage).toBe(80);
    expect(first.colorMode).toBe("one");
    expect(first.colorCount).toBe(1);
    expect(first.postPress).toBe("برش");
    expect(first.assigneeId).toBe(admin.id);
    expect(first.assigneeName).toBe("مدیر آزمایشی");
    expect(first.status).toBe("pending");
    expect(first.history).toHaveLength(1);
    expect(first.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: "pending",
      note: "ایجاد کار",
      changedByName: "مدیر آزمایشی",
    });
    expect(first.history[0].changedAt).toBeInstanceOf(Date);

    expect(second.description).toBe("چاپ چهاررنگ A3");
    expect(second.quantity).toBe(2000);
    expect(second.runSize).toBeNull();
    expect(second.printSize).toBe("A3");
    expect(second.paperType).toBeNull();
    expect(second.grammage).toBeNull();
    expect(second.colorMode).toBe("two");
    expect(second.colorCount).toBe(4);
    expect(second.postPress).toBeNull();
    expect(second.assigneeId).toBe(operator.id);
    expect(second.assigneeName).toBe("اپراتور تست");
    expect(second.status).toBe("pending");
    expect(second.history).toHaveLength(1);

    // Order history starts with the creation entry.
    expect(order.history).toHaveLength(1);
    expect(order.history[0].fromStatus).toBeNull();
    expect(order.history[0].toStatus).toBe("pending");
    expect(order.history[0].note).toContain(quote.number);
    expect(order.history[0].changedByName).toBe("مدیر آزمایشی");
    expect(order.history[0].changedAt).toBeInstanceOf(Date);

    // The quote is converted with the user and date in its history.
    const convertedQuote = (await quoteSvc.getQuote(db, quote.id))!;
    expect(convertedQuote.status).toBe("converted");
    expect(convertedQuote.history).toHaveLength(4);
    expect(convertedQuote.history[0]).toMatchObject({
      fromStatus: "approved",
      toStatus: "converted",
      changedByName: "مدیر آزمایشی",
    });
    expect(convertedQuote.history[0].changedAt).toBeInstanceOf(Date);
    expect(convertedQuote.history.map((h) => [h.fromStatus, h.toStatus])).toEqual([
      ["approved", "converted"],
      ["sent", "approved"],
      ["draft", "sent"],
      [null, "draft"],
    ]);

    expect(await svc.getOrderByQuoteId(db, quote.id)).toEqual({
      id: result.id,
      number: result.number,
    });

    // A quote converts only once.
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, quote.id, convertInput()),
      "قبلاً به سفارش تبدیل شده",
    );
    const afterAttempt = (await svc.getOrder(db, result.id))!;
    expect(afterAttempt.jobs).toHaveLength(2);
    expect(afterAttempt.history).toHaveLength(1);

    flow = { orderId: result.id, job1Id: first.id, job2Id: second.id };
  });

  it("refuses quotes that are not approved and checks the conversion input", async () => {
    // draft
    const draft = await quoteSvc.createQuote(db, admin, quoteInput());
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, draft.id, convertInput()),
      "فقط پیش‌فاکتور تأیید مشتری",
    );
    // sent
    await quoteSvc.changeQuoteStatus(db, admin, draft.id, "sent");
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, draft.id, convertInput()),
      "فقط پیش‌فاکتور تأیید مشتری",
    );
    // rejected
    const rejected = await quoteSvc.createQuote(db, admin, quoteInput());
    await quoteSvc.changeQuoteStatus(db, admin, rejected.id, "sent");
    await quoteSvc.changeQuoteStatus(db, admin, rejected.id, "rejected");
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, rejected.id, convertInput()),
      "فقط پیش‌فاکتور تأیید مشتری",
    );
    // unknown quote
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, EMPTY_ID, convertInput()),
      "پیش‌فاکتور پیدا نشد",
    );

    const approved = await makeApprovedQuote();
    // input validation
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, approved.id, convertInput({ deliveryDate: "" })),
      "تاریخ تحویل توافقی را وارد کنید",
    );
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, approved.id, convertInput({ deliveryDate: "2026-13-40" })),
      "معتبر نیست",
    );
    await expectAppError(
      svc.convertQuoteToOrder(db, admin, approved.id, convertInput({ deliveryDate: "2020-01-01" })),
      "قبل از امروز",
    );
    await expectAppError(
      svc.convertQuoteToOrder(
        db,
        admin,
        approved.id,
        convertInput({
          jobs: [
            { assigneeId: admin.id, runSize: "abc" },
            { assigneeId: operator.id, runSize: "" },
          ],
        }),
      ),
      "تعداد برگ یا تیراژ",
    );
    await expectAppError(
      svc.convertQuoteToOrder(
        db,
        admin,
        approved.id,
        convertInput({
          jobs: [
            { assigneeId: EMPTY_ID, runSize: "" },
            { assigneeId: operator.id, runSize: "" },
          ],
        }),
      ),
      "مسئول انتخاب‌شده پیدا نشد",
    );
    // operator cannot convert (no orders.manage)
    await expectAppError(
      svc.convertQuoteToOrder(db, operator, approved.id, convertInput()),
      "دسترسی ندارید",
    );
    // none of the failed attempts created an order or changed the quote
    expect(await svc.getOrderByQuoteId(db, approved.id)).toBeNull();
    expect((await quoteSvc.getQuote(db, approved.id))!.status).toBe("approved");
    // manager (orders.manage) can convert
    const converted = await svc.convertQuoteToOrder(db, manager, approved.id, convertInput());
    const order = (await svc.getOrder(db, converted.id))!;
    expect(order.createdByName).toBe("مدیر چاپخانه تست");
    expect(order.jobs.every((job) => job.status === "pending")).toBe(true);
    expect(order.jobs[0].assigneeId).toBe(admin.id);
    expect(order.jobs[1].assigneeId).toBe(operator.id);
  });

  it("no longer allows setting a quote to converted by hand", async () => {
    const quote = await makeApprovedQuote(customerBId);
    await expectAppError(
      quoteSvc.changeQuoteStatus(db, admin, quote.id, "converted"),
      "فقط با تبدیل",
    );
    expect((await quoteSvc.getQuote(db, quote.id))!.status).toBe("approved");
  });
});

// ---------- manual orders ----------

describe("manual orders and numbering", () => {
  it("numbers orders per Persian year with the OR prefix", async () => {
    const first = await svc.createManualOrder(
      db,
      admin,
      orderInput({
        orderDate: "2025-01-15",
        deliveryDate: "2025-01-20",
        jobs: [
          manualJob(),
          manualJob({ description: "فولدر سلفون براق", quantity: "500", runSize: "1000", assigneeId: operator.id }),
        ],
      }),
    );
    expect(first.number).toBe("OR-1403-0001");

    const order = (await svc.getOrder(db, first.id))!;
    expect(order.quoteId).toBeNull();
    expect(order.quoteNumber).toBeNull();
    expect(order.number).toBe("OR-1403-0001");
    expect(order.status).toBe("pending");
    expect(order.notes).toBe("تحویل در چاپخانه");
    expect(order.jobs).toHaveLength(2);

    const [job1, job2] = order.jobs;
    expect(job1.description).toBe("کارت ویزیت لمینت مات");
    expect(job1.quantity).toBe(1000);
    expect(job1.runSize).toBe(2000);
    expect(job1.printSize).toBe("A4");
    expect(job1.paperType).toBe("گلاسه");
    expect(job1.grammage).toBe(135);
    expect(job1.colorMode).toBe("two");
    expect(job1.colorCount).toBe(4);
    expect(job1.postPress).toBe("سلفون مات");
    expect(job1.assigneeId).toBe(admin.id);
    expect(job1.assigneeName).toBe("مدیر آزمایشی");
    expect(job1.status).toBe("pending");
    expect(job1.history).toHaveLength(1);
    expect(job1.history[0]).toMatchObject({ fromStatus: null, toStatus: "pending", note: "ایجاد کار" });

    expect(job2.description).toBe("فولدر سلفون براق");
    expect(job2.assigneeName).toBe("اپراتور تست");
    expect(job2.history).toHaveLength(1);

    expect(order.history).toHaveLength(1);
    expect(order.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: "pending",
      note: "ثبت دستی سفارش",
      changedByName: "مدیر آزمایشی",
    });

    // same year continues the sequence
    const second = await svc.createManualOrder(
      db,
      admin,
      orderInput({ orderDate: "2025-02-01", deliveryDate: "2025-02-05" }),
    );
    expect(second.number).toBe("OR-1403-0002");

    // next Persian year starts again from 0001
    const nextYear = await svc.createManualOrder(
      db,
      admin,
      orderInput({ orderDate: "2027-04-01", deliveryDate: "2027-04-10" }),
    );
    expect(nextYear.number).toBe("OR-1406-0001");
  });

  it("validates the manual order input", async () => {
    await expectAppError(
      svc.createManualOrder(db, admin, orderInput({ jobs: [] })),
      "حداقل یک کار",
    );
    await expectAppError(
      svc.createManualOrder(db, admin, orderInput({ customerId: EMPTY_ID })),
      "مشتری انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createManualOrder(db, admin, orderInput({ customerId: "" })),
      "مشتری را انتخاب کنید",
    );
    await expectAppError(
      svc.createManualOrder(db, admin, orderInput({ orderDate: "1403/01/01" })),
      "تاریخ ثبت معتبر نیست",
    );
    await expectAppError(
      svc.createManualOrder(
        db,
        admin,
        orderInput({ orderDate: "2026-01-10", deliveryDate: "2026-01-09" }),
      ),
      "قبل از تاریخ ثبت",
    );
    await expectAppError(
      svc.createManualOrder(db, admin, orderInput({ deliveryDate: "" })),
      "تاریخ تحویل توافقی را وارد کنید",
    );

    const bad = async (overrides: Partial<OrderJobFormRaw>, part: string) =>
      expectAppError(
        svc.createManualOrder(db, admin, orderInput({ jobs: [manualJob(overrides)] })),
        part,
      );
    await bad({ description: "  " }, "شرح کار");
    await bad({ quantity: "0" }, "بیشتر از صفر");
    await bad({ quantity: "abc" }, "تعداد باید عدد مثبت");
    await bad({ runSize: "1.5" }, "تعداد برگ یا تیراژ باید عدد صحیح");
    await bad({ runSize: "-3" }, "تعداد برگ یا تیراژ");
    await bad({ assigneeId: "" }, "مسئول کار را انتخاب کنید");
    await bad({ assigneeId: EMPTY_ID }, "مسئول انتخاب‌شده پیدا نشد");
    await bad({ colorMode: "three" }, "یک‌رو یا دورو");
    await bad({ grammage: "20" }, "گراماژ");
    await bad({ colorCount: "13" }, "تعداد رنگ");
    await bad({ printSize: "x".repeat(61) }, "ابعاد");
    // a bad job gets its number in the message
    await expectAppError(
      svc.createManualOrder(
        db,
        admin,
        orderInput({ jobs: [manualJob(), manualJob({ description: "" })] }),
      ),
      "کار ۲",
    );
  });

  it("lets only orders.manage create manual orders", async () => {
    await expectAppError(
      svc.createManualOrder(db, operator, orderInput()),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createManualOrder(
        db,
        { id: operator.id, fullName: operator.fullName, permissions: [] },
        orderInput(),
      ),
      "دسترسی ندارید",
    );
    // manager can
    const created = await svc.createManualOrder(db, manager, orderInput());
    expect(created.number).toMatch(/^OR-\d{4}-\d{4}$/);
  });
});

// ---------- job status, derived order status, history ----------

describe("job status, derived order status and history", () => {
  it("derives the order status as jobs move forward", async () => {
    const start = await svc.getOrder(db, flow.orderId);
    expect(start!.status).toBe("pending");
    expect(start!.history).toHaveLength(1);

    // pending → printing is not allowed
    await expectAppError(
      svc.changeJobStatus(db, operator, flow.job2Id, { status: "printing", note: "" }),
      "مجاز نیست",
    );
    await expectAppError(
      svc.changeJobStatus(db, admin, flow.job1Id, { status: "xxx", note: "" }),
      "معتبر نیست",
    );
    await expectAppError(
      svc.changeJobStatus(db, admin, EMPTY_ID, { status: "ready_print", note: "" }),
      "کار پیدا نشد",
    );

    // the operator moves their own job with a note
    const step1 = await svc.changeJobStatus(db, operator, flow.job2Id, {
      status: "ready_print",
      note: "برش شروع شد",
    });
    expect(step1).toMatchObject({ jobStatus: "ready_print", orderStatus: "ready_print", orderChanged: true });

    let order = (await svc.getOrder(db, flow.orderId))!;
    expect(order.status).toBe("ready_print");
    expect(order.history).toHaveLength(2);
    expect(order.history[0]).toMatchObject({
      fromStatus: "pending",
      toStatus: "ready_print",
      changedByName: "اپراتور تست",
    });
    expect(order.history[0].note).toContain("با تغییر وضعیت کار");
    expect(order.history[0].note).toContain("چاپ چهاررنگ A3");
    let job2 = order.jobs.find((job) => job.id === flow.job2Id)!;
    expect(job2.status).toBe("ready_print");
    expect(job2.note).toBe("برش شروع شد");
    expect(job2.history).toHaveLength(2);
    expect(job2.history[0]).toMatchObject({
      fromStatus: "pending",
      toStatus: "ready_print",
      changedByName: "اپراتور تست",
    });
    // no approved file exists in this test: the history note carries the warning
    expect(job2.history[0].note).toContain("برش شروع شد");
    expect(job2.history[0].note).toContain("بدون فایل تأییدشده");

    // moving the other job to the same stage does not change the order status
    const step2 = await svc.changeJobStatus(db, admin, flow.job1Id, {
      status: "ready_print",
      note: "",
    });
    expect(step2).toMatchObject({ jobStatus: "ready_print", orderStatus: "ready_print", orderChanged: false });
    // same status again
    await expectAppError(
      svc.changeJobStatus(db, admin, flow.job1Id, { status: "ready_print", note: "" }),
      "عوض نشده است",
    );

    // admin (orders.manage) moves the job assigned to them to printing
    const step3 = await svc.changeJobStatus(db, admin, flow.job1Id, {
      status: "printing",
      note: "شروع چاپ",
    });
    expect(step3).toMatchObject({ jobStatus: "printing", orderStatus: "in_production", orderChanged: true });

    // operator moves their own job forward: printing, then postpress
    const step4 = await svc.changeJobStatus(db, operator, flow.job2Id, { status: "printing", note: "" });
    expect(step4).toMatchObject({ jobStatus: "printing", orderStatus: "in_production", orderChanged: false });
    const step5 = await svc.changeJobStatus(db, operator, flow.job2Id, {
      status: "postpress",
      note: "سلفون مات انجام شد",
    });
    expect(step5).toMatchObject({ jobStatus: "postpress", orderStatus: "in_production", orderChanged: false });

    // first job ready for delivery, second still in postpress → order stays in production
    const step6 = await svc.changeJobStatus(db, admin, flow.job1Id, {
      status: "ready_delivery",
      note: "",
    });
    expect(step6).toMatchObject({ jobStatus: "ready_delivery",
      orderStatus: "in_production",
      orderChanged: false,
    });

    // second job ready for delivery → order ready for delivery
    const step7 = await svc.changeJobStatus(db, operator, flow.job2Id, {
      status: "ready_delivery",
      note: "",
    });
    expect(step7).toMatchObject({ jobStatus: "ready_delivery",
      orderStatus: "ready_delivery",
      orderChanged: true,
    });

    // delivering one job does not deliver the order
    const step8 = await svc.changeJobStatus(db, admin, flow.job1Id, { status: "delivered", note: "" });
    expect(step8).toMatchObject({ jobStatus: "delivered",
      orderStatus: "ready_delivery",
      orderChanged: false,
    });
    // delivered jobs are final
    await expectAppError(
      svc.changeJobStatus(db, admin, flow.job1Id, { status: "ready_delivery", note: "" }),
      "مجاز نیست",
    );

    // delivering the last job delivers the order
    const step9 = await svc.changeJobStatus(db, operator, flow.job2Id, { status: "delivered", note: "" });
    expect(step9).toMatchObject({ jobStatus: "delivered", orderStatus: "delivered", orderChanged: true });

    order = (await svc.getOrder(db, flow.orderId))!;
    expect(order.status).toBe("delivered");
    expect(order.isOverdue).toBe(false);
    expect(order.history.map((h) => [h.fromStatus, h.toStatus])).toEqual([
      ["ready_delivery", "delivered"],
      ["in_production", "ready_delivery"],
      ["ready_print", "in_production"],
      ["pending", "ready_print"],
      [null, "pending"],
    ]);
    expect(order.history.every((h) => h.changedByName !== null)).toBe(true);
    expect(order.history.every((h) => h.changedAt instanceof Date)).toBe(true);

    job2 = order.jobs.find((job) => job.id === flow.job2Id)!;
    expect(job2.status).toBe("delivered");
    // the note only changes when a new note is given
    expect(job2.note).toBe("سلفون مات انجام شد");
    expect(job2.history.map((h) => h.toStatus)).toEqual([
      "delivered",
      "ready_delivery",
      "postpress",
      "printing",
      "ready_print",
      "pending",
    ]);
    expect(job2.history[0].note).toBeNull();
    expect(job2.history[2].note).toBe("سلفون مات انجام شد");

    // a job note must be short
    const fresh = await svc.createManualOrder(db, admin, orderInput({ jobs: [manualJob({ assigneeId: admin.id })] }));
    const freshOrder = (await svc.getOrder(db, fresh.id))!;
    await expectAppError(
      svc.changeJobStatus(db, admin, freshOrder.jobs[0].id, {
        status: "ready_print",
        note: "x".repeat(501),
      }),
      "یادداشت حداکثر",
    );
    const job1 = order.jobs.find((job) => job.id === flow.job1Id)!;
    expect(job1.history).toHaveLength(5);
  });

  it("lets jobs.update_status change only the user's own jobs", async () => {
    const created = await svc.createManualOrder(
      db,
      admin,
      orderInput({
        jobs: [
          manualJob({ description: "کار مدیر", assigneeId: admin.id }),
          manualJob({ description: "کار اپراتور", assigneeId: operator.id }),
        ],
      }),
    );
    const order = (await svc.getOrder(db, created.id))!;
    const adminJob = order.jobs[0];
    const operatorJob = order.jobs[1];

    // operator has jobs.update_status but not orders.manage
    await expectAppError(
      svc.changeJobStatus(db, operator, adminJob.id, { status: "ready_print", note: "" }),
      "فقط می‌توانید وضعیت کارهای خودتان",
    );

    // a user with only jobs.update_status can still move their own job
    const onlyJobs: OrderActor = {
      id: operator.id,
      fullName: operator.fullName,
      permissions: ["jobs.update_status"],
    };
    const result = await svc.changeJobStatus(db, onlyJobs, operatorJob.id, {
      status: "ready_print",
      note: "",
    });
    expect(result.orderStatus).toBe("ready_print");

    // a user with no permission at all cannot
    await expectAppError(
      svc.changeJobStatus(
        db,
        { id: operator.id, fullName: operator.fullName, permissions: [] },
        operatorJob.id,
        { status: "printing", note: "" },
      ),
      "دسترسی ندارید",
    );
  });
});

// ---------- manual cancel and cancelled jobs ----------

describe("cancelling", () => {
  it("cancels an order by hand, keeps delivered jobs and records everything", async () => {
    const today = todayIsoDate();
    const created = await svc.createManualOrder(
      db,
      admin,
      orderInput({
        deliveryDate: addDaysIso(today, 2),
        jobs: [
          manualJob({ description: "کار الف", assigneeId: admin.id }),
          manualJob({ description: "کار ب", assigneeId: operator.id }),
          manualJob({ description: "کار ج", assigneeId: admin.id }),
        ],
      }),
    );
    const order = (await svc.getOrder(db, created.id))!;
    const [jobA, jobB, jobC] = order.jobs;

    await advanceJob(jobA.id, ["ready_print", "printing"]);
    await advanceJob(jobC.id, TO_DELIVERED);
    const before = (await svc.getOrder(db, created.id))!;
    expect(before.status).toBe("in_production");

    await expectAppError(svc.cancelOrder(db, operator, created.id), "دسترسی ندارید");

    await svc.cancelOrder(db, admin, created.id);
    const cancelled = (await svc.getOrder(db, created.id))!;
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelledManually).toBe(true);
    expect(cancelled.cancelledByName).toBe("مدیر آزمایشی");
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    expect(cancelled.isOverdue).toBe(false);

    const jobsAfter = new Map(cancelled.jobs.map((job) => [job.id, job]));
    expect(jobsAfter.get(jobA.id)!.status).toBe("cancelled");
    expect(jobsAfter.get(jobB.id)!.status).toBe("cancelled");
    expect(jobsAfter.get(jobC.id)!.status).toBe("delivered");

    expect(jobsAfter.get(jobA.id)!.history[0]).toMatchObject({
      fromStatus: "printing",
      toStatus: "cancelled",
      note: "لغو سفارش",
      changedByName: "مدیر آزمایشی",
    });
    expect(jobsAfter.get(jobB.id)!.history[0]).toMatchObject({
      fromStatus: "pending",
      toStatus: "cancelled",
      note: "لغو سفارش",
    });
    // the delivered job got no cancel entry
    expect(jobsAfter.get(jobC.id)!.history.some((h) => h.toStatus === "cancelled")).toBe(false);

    expect(cancelled.history[0]).toMatchObject({
      fromStatus: "in_production",
      toStatus: "cancelled",
      note: "لغو دستی سفارش",
      changedByName: "مدیر آزمایشی",
    });

    // no more job changes on a cancelled order
    await expectAppError(
      svc.changeJobStatus(db, admin, jobA.id, { status: "ready_print", note: "" }),
      "این سفارش لغو شده است",
    );
    // cancelling twice is refused
    await expectAppError(svc.cancelOrder(db, admin, created.id), "قبلاً لغو شده");
  });

  it("does not cancel a delivered order", async () => {
    const created = await svc.createManualOrder(db, admin, orderInput());
    const order = (await svc.getOrder(db, created.id))!;
    await advanceJob(order.jobs[0].id, TO_DELIVERED);
    expect((await svc.getOrder(db, created.id))!.status).toBe("delivered");
    await expectAppError(svc.cancelOrder(db, admin, created.id), "تحویل‌شده قابل لغو نیست");
  });

  it("derives cancelled when every job is cancelled one by one", async () => {
    const past = addDaysIso(todayIsoDate(), -3);
    const created = await svc.createManualOrder(
      db,
      admin,
      orderInput({
        orderDate: addDaysIso(todayIsoDate(), -5),
        deliveryDate: past,
        jobs: [
          manualJob({ assigneeId: operator.id }),
          manualJob({ assigneeId: operator.id }),
        ],
      }),
    );
    const order = (await svc.getOrder(db, created.id))!;
    // open past the delivery date → overdue
    expect(order.isOverdue).toBe(true);
    expect(order.status).toBe("pending");

    const first = await svc.changeJobStatus(db, operator, order.jobs[0].id, {
      status: "cancelled",
      note: "مشتری کار اول را حذف کرد",
    });
    expect(first.orderStatus).toBe("pending");
    const second = await svc.changeJobStatus(db, operator, order.jobs[1].id, {
      status: "cancelled",
      note: "",
    });
    expect(second).toMatchObject({ jobStatus: "cancelled", orderStatus: "cancelled", orderChanged: true });

    const after = (await svc.getOrder(db, created.id))!;
    expect(after.status).toBe("cancelled");
    expect(after.cancelledManually).toBe(false);
    expect(after.isOverdue).toBe(false);
    expect(after.history[0]).toMatchObject({ fromStatus: "pending", toStatus: "cancelled" });
    expect(after.history[0].note).toContain("با تغییر وضعیت کار");
  });
});

// ---------- list, search, filters, overdue ----------

describe("order list, search, filters and overdue", () => {
  const numbers: string[] = [];
  const ids: string[] = [];
  let today = "";

  beforeAll(async () => {
    today = todayIsoDate();
    for (let i = 1; i <= 12; i += 1) {
      const orderDate = addDaysIso(today, -i);
      const wantedDelivery = addDaysIso(today, i - 6);
      // The delivery date cannot be before the order date, so the two oldest
      // orders get the earliest allowed delivery date (still in the past).
      const deliveryDate = wantedDelivery < orderDate ? orderDate : wantedDelivery;
      const created = await svc.createManualOrder(
        db,
        admin,
        orderInput({
          customerId: searchCustomerId,
          orderDate,
          deliveryDate,
          jobs: [manualJob({ description: `کار جستجو ${i}`, assigneeId: operator.id })],
        }),
      );
      numbers[i] = created.number;
      ids[i] = created.id;
      const order = (await svc.getOrder(db, created.id))!;
      if (i % 4 === 0) {
        await advanceJob(order.jobs[0].id, TO_DELIVERED);
      } else if (i % 4 === 1) {
        await advanceJob(order.jobs[0].id, ["ready_print", "printing"]);
      }
    }
  });

  it("searches by number, customer name, mobile and phone", async () => {
    const byName = await svc.listOrders(db, { q: "مشتری جستجو", pageSize: 100 });
    expect(byName.total).toBe(12);
    expect(byName.items.every((item) => item.customerName === "مشتری جستجو")).toBe(true);

    const byMobile = await svc.listOrders(db, { q: "09127777777", pageSize: 100 });
    expect(byMobile.total).toBe(12);

    const byPhone = await svc.listOrders(db, { q: "02699999999", pageSize: 100 });
    expect(byPhone.total).toBe(12);

    const byNumber = await svc.listOrders(db, { q: numbers[5] });
    expect(byNumber.total).toBe(1);
    expect(byNumber.items[0].number).toBe(numbers[5]);
    expect(byNumber.items[0].id).toBe(ids[5]);

    // Persian digits in the search are accepted
    const byPersianNumber = await svc.listOrders(db, { q: toPersianDigits(numbers[7]) });
    expect(byPersianNumber.total).toBe(1);
    expect(byPersianNumber.items[0].number).toBe(numbers[7]);

    // LIKE wildcards are treated as plain text
    expect((await svc.listOrders(db, { q: "%" })).total).toBe(0);
    expect((await svc.listOrders(db, { q: "ناموجود" })).total).toBe(0);
  });

  it("filters by derived status and delivery date range", async () => {
    const delivered = await svc.listOrders(db, { q: "مشتری جستجو", status: "delivered", pageSize: 100 });
    expect(delivered.total).toBe(3);
    expect(delivered.items.every((item) => item.status === "delivered")).toBe(true);
    expect(delivered.items.map((item) => item.number).sort()).toEqual(
      [numbers[4], numbers[8], numbers[12]].sort(),
    );

    const inProduction = await svc.listOrders(db, {
      q: "مشتری جستجو",
      status: "in_production",
      pageSize: 100,
    });
    expect(inProduction.total).toBe(3);
    expect(inProduction.items.map((item) => item.number).sort()).toEqual(
      [numbers[1], numbers[5], numbers[9]].sort(),
    );

    const pending = await svc.listOrders(db, { q: "مشتری جستجو", status: "pending", pageSize: 100 });
    expect(pending.total).toBe(6);

    // any status value that is not an order status is ignored
    const all = await svc.listOrders(db, { q: "مشتری جستجو", status: "bogus", pageSize: 100 });
    expect(all.total).toBe(12);

    const range = await svc.listOrders(db, {
      q: "مشتری جستجو",
      from: addDaysIso(today, -1),
      to: addDaysIso(today, 2),
      pageSize: 100,
    });
    expect(range.total).toBe(5);
    expect(range.items.map((item) => item.number).sort()).toEqual(
      [numbers[1], numbers[5], numbers[6], numbers[7], numbers[8]].sort(),
    );

    const combined = await svc.listOrders(db, {
      q: "مشتری جستجو",
      status: "delivered",
      from: today,
      to: addDaysIso(today, 10),
    });
    expect(combined.total).toBe(2);
    expect(combined.items.map((item) => item.number).sort()).toEqual(
      [numbers[8], numbers[12]].sort(),
    );
  });

  it("marks overdue orders and shows job progress", async () => {
    const all = await svc.listOrders(db, { q: "مشتری جستجو", pageSize: 100 });
    const byNumber = new Map(all.items.map((item) => [item.number, item]));

    const overdueNumbers = all.items.filter((item) => item.isOverdue).map((item) => item.number).sort();
    expect(overdueNumbers).toEqual([numbers[1], numbers[2], numbers[3], numbers[5]].sort());
    // delivered in the past is not overdue
    expect(byNumber.get(numbers[4])!.isOverdue).toBe(false);
    expect(byNumber.get(numbers[4])!.status).toBe("delivered");
    // delivery today is not overdue yet
    expect(byNumber.get(numbers[6])!.isOverdue).toBe(false);
    expect(byNumber.get(numbers[6])!.deliveryDate).toBe(today);
    expect(byNumber.get(numbers[1])!.isOverdue).toBe(true);
    expect(byNumber.get(numbers[1])!.deliveryDate).toBe(addDaysIso(today, -1));
    expect(byNumber.get(numbers[2])!.isOverdue).toBe(true);
    expect(byNumber.get(numbers[2])!.deliveryDate).toBe(addDaysIso(today, -2));
    expect(byNumber.get(numbers[3])!.deliveryDate).toBe(addDaysIso(today, -3));

    // job progress: delivered jobs of the order
    expect(byNumber.get(numbers[4])!.jobCount).toBe(1);
    expect(byNumber.get(numbers[4])!.deliveredJobCount).toBe(1);
    expect(byNumber.get(numbers[1])!.jobCount).toBe(1);
    expect(byNumber.get(numbers[1])!.deliveredJobCount).toBe(0);
    // quote link is empty for manual orders
    expect(byNumber.get(numbers[1])!.quoteId).toBeNull();
    expect(byNumber.get(numbers[1])!.quoteNumber).toBeNull();
  });

  it("paginates the newest orders first", async () => {
    const page1 = await svc.listOrders(db, { q: "مشتری جستجو", page: 1, pageSize: 10 });
    expect(page1.total).toBe(12);
    expect(page1.totalPages).toBe(2);
    expect(page1.page).toBe(1);
    expect(page1.items).toHaveLength(10);
    // orderDate = today - i, so i=1 is the newest
    expect(page1.items[0].number).toBe(numbers[1]);
    expect(page1.items[9].number).toBe(numbers[10]);

    const page2 = await svc.listOrders(db, { q: "مشتری جستجو", page: 2, pageSize: 10 });
    expect(page2.items.map((item) => item.number)).toEqual([numbers[11], numbers[12]]);
    expect(page2.page).toBe(2);

    // out-of-range pages clamp to the last page
    const page99 = await svc.listOrders(db, { q: "مشتری جستجو", page: 99, pageSize: 10 });
    expect(page99.page).toBe(2);
    expect(page99.items.map((item) => item.number)).toEqual([numbers[11], numbers[12]]);

    const page1Again = await svc.listOrders(db, { q: "مشتری جستجو", page: 1, pageSize: 12 });
    expect(page1Again.totalPages).toBe(1);
    expect(page1Again.items).toHaveLength(12);
  });
});

// ---------- «کارهای من» ----------

describe("my jobs (کارهای من)", () => {
  let user2: OrderActor;
  let user3Id = "";
  let orderA = "";
  let orderB = "";
  let orderC = "";

  beforeAll(async () => {
    const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
    const created = await createUser(db, {
      fullName: "کارگر تست",
      email: "worker@test.local",
      password: "User@12345",
      roleId: operatorRole.id,
    });
    user2 = { id: created.id, fullName: created.fullName, permissions: operatorRole.permissions };
    const other = await createUser(db, {
      fullName: "کاربر بدون کار",
      email: "nojobs@test.local",
      password: "User@12345",
      roleId: operatorRole.id,
    });
    user3Id = other.id;

    const today = todayIsoDate();
    const make = async (deliveryOffset: number, description: string) => {
      const res = await svc.createManualOrder(
        db,
        admin,
        orderInput({
          customerId: customerBId,
          // keep the order date on or before the delivery date
          orderDate: addDaysIso(today, Math.min(0, deliveryOffset - 1)),
          deliveryDate: addDaysIso(today, deliveryOffset),
          jobs: [manualJob({ description, assigneeId: user2.id })],
        }),
      );
      return { id: res.id, jobId: (await svc.getOrder(db, res.id))!.jobs[0].id };
    };

    orderA = (await make(-2, "کار دیرکرد کاربر")).id;
    const b = await make(1, "کار در حال آماده‌سازی");
    orderB = b.id;
    await svc.changeJobStatus(db, admin, b.jobId, { status: "ready_print", note: "" });
    const c = await make(3, "کار تحویل‌شده");
    orderC = c.id;
    await advanceJob(c.jobId, TO_DELIVERED);
  });

  it("shows only the jobs assigned to the user, with count and delivery date", async () => {
    const open = await svc.listMyJobs(db, user2.id);
    expect(open.filter).toBe("open");
    expect(open.openCount).toBe(2);
    expect(open.overdueCount).toBe(1);
    expect(open.items).toHaveLength(2);
    // soonest delivery first
    expect(open.items.map((item) => item.orderId)).toEqual([orderA, orderB]);

    const [a, b] = open.items;
    expect(a.orderNumber).toMatch(/^OR-\d{4}-\d{4}$/);
    expect(a.customerName).toBe("مشتری ب");
    expect(a.description).toBe("کار دیرکرد کاربر");
    expect(a.quantity).toBe(1000);
    expect(a.runSize).toBe(2000);
    expect(a.printSize).toBe("A4");
    expect(a.status).toBe("pending");
    expect(a.orderStatus).toBe("pending");
    expect(a.deliveryDate).toBe(addDaysIso(todayIsoDate(), -2));
    expect(a.isOverdue).toBe(true);

    expect(b.description).toBe("کار در حال آماده‌سازی");
    expect(b.status).toBe("ready_print");
    expect(b.orderStatus).toBe("ready_print");
    expect(b.isOverdue).toBe(false);
  });

  it("filters by status and supports all", async () => {
    const all = await svc.listMyJobs(db, user2.id, "all");
    expect(all.filter).toBe("all");
    expect(all.items.map((item) => item.orderId)).toEqual([orderA, orderB, orderC]);
    expect(all.openCount).toBe(2);
    expect(all.overdueCount).toBe(1);
    expect(all.items[2].status).toBe("delivered");
    expect(all.items[2].isOverdue).toBe(false);

    const delivered = await svc.listMyJobs(db, user2.id, "delivered");
    expect(delivered.items.map((item) => item.orderId)).toEqual([orderC]);

    const readyPrint = await svc.listMyJobs(db, user2.id, "ready_print");
    expect(readyPrint.items.map((item) => item.orderId)).toEqual([orderB]);

    const pending = await svc.listMyJobs(db, user2.id, "pending");
    expect(pending.items.map((item) => item.orderId)).toEqual([orderA]);

    // a value that is not a filter falls back to «open»
    const fallback = await svc.listMyJobs(db, user2.id, "bogus");
    expect(fallback.filter).toBe("open");
    expect(fallback.items).toHaveLength(2);
  });

  it("returns an empty list for a user without jobs", async () => {
    const none = await svc.listMyJobs(db, user3Id);
    expect(none.items).toEqual([]);
    expect(none.openCount).toBe(0);
    expect(none.overdueCount).toBe(0);
  });
});

// ---------- dashboard stats ----------

describe("order stats for the dashboard", () => {
  it("counts open orders, jobs in progress and overdue orders", async () => {
    const stats = await svc.getOrderStats(db);

    // Compute the expected numbers from the orders themselves.
    const all = await svc.listOrders(db, { pageSize: 100 });
    expect(all.total).toBeLessThanOrEqual(100);
    let openOrders = 0;
    let overdueOrders = 0;
    let activeJobs = 0;
    for (const item of all.items) {
      const order = (await svc.getOrder(db, item.id))!;
      if (order.status !== "delivered" && order.status !== "cancelled") openOrders += 1;
      if (order.isOverdue) overdueOrders += 1;
      activeJobs += order.jobs.filter((job) => IN_PROGRESS_JOB_STATUSES.includes(job.status)).length;
    }

    expect(stats).toEqual({ openOrders, activeJobs, overdueOrders });
    // sanity: the seeded scenarios create all three kinds of numbers
    expect(stats.openOrders).toBeGreaterThan(0);
    expect(stats.activeJobs).toBeGreaterThan(0);
    expect(stats.overdueOrders).toBeGreaterThan(0);
  });
});
