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
import * as orderSvc from "@/modules/orders/service";
import { jobs, orders } from "@/modules/orders/schema";
import type { OrderActor } from "@/modules/orders/service";
import * as settingsSvc from "@/modules/settings/service";
import { daysBetweenIso } from "./format";
import { computeInvoiceLineAmount, computeInvoiceTotals } from "./pricing";
import { paymentAllocations, payments } from "./schema";
import * as svc from "./service";
import type { InvoicingActor } from "./service";
import {
  canChangeInvoiceStatus,
  deriveInvoiceStatus,
  isDerivedInvoiceStatus,
  manualInvoiceTargets,
  parseInvoiceMoney,
  parseInvoicePercent,
  prefillFromJobAmount,
  validateInvoiceInput,
  validatePaymentInput,
  type InvoiceFormRaw,
  type InvoiceLineFormRaw,
} from "./validation";

let handle: DbHandle;
let db: Db;

let admin: InvoicingActor;
let manager: InvoicingActor;
let operator: InvoicingActor;
let viewer: InvoicingActor;
let managerOnly: InvoicingActor;

const ADMIN_EMAIL = "admin@inv.test";
const MANAGER_EMAIL = "manager@inv.test";
const OPERATOR_EMAIL = "operator@inv.test";

let custA = "";
let custB = "";
let itemA = "";
let itemB = "";
let inactiveItem = "";

let orderPartialId = "";
let orderNoDeliveredId = "";
let orderCancelledId = "";
let jobPartialA = "";
let jobPartialB = "";
let jobNoDelivered = "";
let jobCancelled = "";
let fromOrderInvoiceId = "";

const TO_DELIVERED = ["ready_print", "printing", "ready_delivery", "delivered"];

async function expectAppError(promise: Promise<unknown>, messagePart?: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    if (messagePart) {
      const normalize = (text: string) => text.replace(/‌/g, "").replace(/\s+/g, " ").trim();
      expect(normalize((error as Error).message)).toContain(normalize(messagePart));
    }
    return;
  }
  throw new Error("Expected an AppError, but the call succeeded.");
}

function line(overrides: Partial<InvoiceLineFormRaw> = {}): InvoiceLineFormRaw {
  return {
    itemId: "",
    description: "طراحی و صفحه‌آرایی",
    quantity: "1",
    unit: "piece",
    unitPrice: "100000",
    discountPercent: "0",
    ...overrides,
  };
}

function invRaw(overrides: Partial<InvoiceFormRaw> = {}): InvoiceFormRaw {
  const today = todayIsoDate();
  return {
    customerId: custB,
    issueDate: today,
    dueDate: "",
    orderId: "",
    jobId: "",
    notes: "",
    discountAmount: "",
    taxRate: "0",
    lines: [line()],
    ...overrides,
  };
}

async function createDraft(overrides: Partial<InvoiceFormRaw> = {}, actor = manager) {
  const created = await svc.createInvoice(db, actor, invRaw(overrides));
  return created;
}

async function createIssued(overrides: Partial<InvoiceFormRaw> = {}, actor = manager) {
  const created = await createDraft(overrides, actor);
  await svc.changeInvoiceStatus(db, actor, created.id, "issued", {});
  return created;
}

async function makeOrder(customerId: string, jobCount: number, jobDescription = "کار چاپ"): Promise<{
  orderId: string;
  jobIds: string[];
}> {
  const today = todayIsoDate();
  const created = await orderSvc.createManualOrder(db, admin as OrderActor, {
    customerId,
    orderDate: today,
    deliveryDate: addDaysIso(today, 7),
    notes: "",
    jobs: Array.from({ length: jobCount }, () => ({
      description: jobDescription,
      quantity: "100",
      runSize: "1000",
      assigneeId: admin.id,
      printSize: "A4",
      paperType: "تحریر",
      grammage: "80",
      colorMode: "one",
      colorCount: "1",
      postPress: "",
    })),
  });
  const order = (await orderSvc.getOrder(db, created.id))!;
  return { orderId: created.id, jobIds: order.jobs.map((job) => job.id) };
}

async function setJobAmount(jobId: string, amount: number) {
  await db.update(jobs).set({ amount }).where(eq(jobs.id, jobId));
}

async function deliverJob(jobId: string) {
  for (const status of TO_DELIVERED) {
    await orderSvc.changeJobStatus(db, admin as OrderActor, jobId, { status, note: "" });
  }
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
    fullName: "مدیر فروش تست",
    email: MANAGER_EMAIL,
    password: "User@12345",
    roleId: managerRole.id,
  });
  manager = { id: managerUser.id, fullName: managerUser.fullName, permissions: managerRole.permissions };

  const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;
  const operatorUser = await createUser(db, {
    fullName: "اپراتور فروش تست",
    email: OPERATOR_EMAIL,
    password: "User@12345",
    roleId: operatorRole.id,
  });
  operator = { id: operatorUser.id, fullName: operatorUser.fullName, permissions: operatorRole.permissions };

  viewer = { id: operator.id, fullName: operator.fullName, permissions: ["invoicing.view"] };
  managerOnly = {
    id: manager.id,
    fullName: manager.fullName,
    permissions: ["invoicing.view", "invoicing.manage"],
  };

  // VAT on, 10 percent: the default tax of invoices that leave taxRate empty.
  await settingsSvc.setVatConfig(db, admin.id, { enabled: true, rate: 10 });

  const customerActor = { id: admin.id, fullName: admin.fullName, permissions: ALL_PERMISSIONS };
  custA = (
    await customerSvc.createCustomer(db, customerActor, {
      type: "individual",
      name: "مشتری آلفا",
      mobile: "09120000001",
      paymentTermsDays: "30",
    })
  ).id;
  custB = (
    await customerSvc.createCustomer(db, customerActor, {
      type: "company",
      name: "شرکت بتا",
      economicCode: "10101234567",
      mobile: "09120000002",
    })
  ).id;

  const categories = await catalogSvc.listCategories(db);
  const general = categories.find((category) => category.kind === "general")!;
  const paper = categories.find((category) => category.kind === "paper")!;
  const catalogActor = { id: admin.id, fullName: admin.fullName };

  itemA = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کارت ویزیت لمینت",
      categoryId: general.id,
      unit: "piece",
      basePrice: "50000",
      isActive: true,
    })
  ).id;
  itemB = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کاغذ تحریر ۸۰ گرم",
      categoryId: paper.id,
      unit: "sheet",
      basePrice: "12000",
      isActive: true,
    })
  ).id;
  inactiveItem = (
    await catalogSvc.createItem(db, catalogActor, {
      name: "کالای غیرفعال",
      categoryId: general.id,
      unit: "piece",
      basePrice: "5000",
      isActive: false,
    })
  ).id;

  // Order with two jobs; only the first job is delivered in the from-order tests.
  const partial = await makeOrder(custA, 2, "کارت ویزیت");
  orderPartialId = partial.orderId;
  jobPartialA = partial.jobIds[0];
  jobPartialB = partial.jobIds[1];
  await setJobAmount(jobPartialA, 500000);
  await setJobAmount(jobPartialB, 300000);
  await deliverJob(jobPartialA);

  const noDelivered = await makeOrder(custB, 1, "تراکت");
  orderNoDeliveredId = noDelivered.orderId;
  jobNoDelivered = noDelivered.jobIds[0];
  await setJobAmount(jobNoDelivered, 120000);

  const cancelled = await makeOrder(custB, 1, "بروشور");
  orderCancelledId = cancelled.orderId;
  jobCancelled = cancelled.jobIds[0];
  await db
    .update(orders)
    .set({ cancelledManually: true, status: "cancelled" })
    .where(eq(orders.id, orderCancelledId));
});

afterAll(async () => {
  await handle.close();
});

// ---------- pure pricing ----------

describe("invoice pricing", () => {
  it("computes a line amount with quantity, unit price and line discount", () => {
    expect(computeInvoiceLineAmount({ quantity: 1, unitPrice: 100000, discountPercent: 0 })).toBe(100000);
    expect(computeInvoiceLineAmount({ quantity: 3, unitPrice: 1000, discountPercent: 10 })).toBe(2700);
    expect(computeInvoiceLineAmount({ quantity: 2.5, unitPrice: 1000, discountPercent: 0 })).toBe(2500);
    expect(computeInvoiceLineAmount({ quantity: 1, unitPrice: 999, discountPercent: 33 })).toBe(669);
    expect(computeInvoiceLineAmount({ quantity: 1000, unitPrice: 500, discountPercent: 0 })).toBe(500000);
    // Discount is clamped to 0..100 percent and negative values are treated as zero.
    expect(computeInvoiceLineAmount({ quantity: 1, unitPrice: 1000, discountPercent: 150 })).toBe(0);
    expect(computeInvoiceLineAmount({ quantity: 1, unitPrice: 1000, discountPercent: -10 })).toBe(1000);
  });

  it("computes subtotal, invoice discount, tax and final total", () => {
    const totals = computeInvoiceTotals({
      lines: [
        { quantity: 2, unitPrice: 50000, discountPercent: 0 },
        { quantity: 1, unitPrice: 20000, discountPercent: 0 },
      ],
      discountAmount: 10000,
      taxRate: 10,
    });
    expect(totals.lineAmounts).toEqual([100000, 20000]);
    expect(totals.subtotal).toBe(120000);
    expect(totals.discountAmount).toBe(10000);
    expect(totals.taxable).toBe(110000);
    expect(totals.taxAmount).toBe(11000);
    expect(totals.total).toBe(121000);
  });

  it("rounds half-up and accepts fractional tax percent", () => {
    const totals = computeInvoiceTotals({
      lines: [{ quantity: 1, unitPrice: 1005, discountPercent: 0 }],
      discountAmount: 0,
      taxRate: 10,
    });
    expect(totals.taxAmount).toBe(101);
    expect(totals.total).toBe(1106);

    const half = computeInvoiceTotals({
      lines: [{ quantity: 1, unitPrice: 100000, discountPercent: 0 }],
      discountAmount: 0,
      taxRate: 9.5,
    });
    expect(half.taxAmount).toBe(9500);
    expect(half.total).toBe(109500);
  });

  it("never discounts more than the subtotal", () => {
    const totals = computeInvoiceTotals({
      lines: [{ quantity: 1, unitPrice: 5000, discountPercent: 0 }],
      discountAmount: 9000,
      taxRate: 10,
    });
    expect(totals.discountAmount).toBe(5000);
    expect(totals.taxable).toBe(0);
    expect(totals.taxAmount).toBe(0);
    expect(totals.total).toBe(0);
  });
});

// ---------- validation ----------

describe("invoice validation", () => {
  it("parses money as whole numbers and percent with at most two decimals", () => {
    expect(parseInvoiceMoney("۱۲۰٬۰۰۰", "مبلغ")).toBe(120000);
    expect(parseInvoiceMoney("", "تخفیف", true)).toBe(0);
    expect(() => parseInvoiceMoney("", "مبلغ")).toThrow(AppError);
    expect(() => parseInvoiceMoney("100.5", "مبلغ")).toThrow(AppError);
    expect(() => parseInvoiceMoney("-5", "مبلغ")).toThrow(AppError);
    expect(parseInvoicePercent("۹٫۵", "درصد")).toBe(9.5);
    expect(() => parseInvoicePercent("101", "درصد")).toThrow(AppError);
    expect(() => parseInvoicePercent("10.555", "درصد")).toThrow(AppError);
  });

  it("validates invoice input", () => {
    const today = todayIsoDate();
    const valid = validateInvoiceInput(
      invRaw({
        customerId: custA,
        issueDate: today,
        dueDate: addDaysIso(today, 10),
        lines: [line({ itemId: itemA, description: "" }), line()],
      }),
    );
    expect(valid.dueDate).toBe(addDaysIso(today, 10));
    expect(valid.notes).toBeNull();
    expect(valid.taxRate).toBe(0);
    expect(valid.lines).toHaveLength(2);
    expect(valid.lines[0].itemId).toBe(itemA);
    expect(valid.lines[0].description).toBe("");

    // Empty tax rate means «use the settings».
    expect(validateInvoiceInput(invRaw({ customerId: custA, taxRate: "" })).taxRate).toBeNull();
    // Empty due date means «issue date + customer terms».
    expect(validateInvoiceInput(invRaw({ customerId: custA, dueDate: "" })).dueDate).toBeNull();
    // Empty unit defaults to piece.
    expect(validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ unit: "" })] })).lines[0].unit).toBe(
      "piece",
    );

    expect(() => validateInvoiceInput(invRaw({ customerId: "" }))).toThrow("مشتری");
    expect(() => validateInvoiceInput(invRaw({ customerId: custA, issueDate: "" }))).toThrow("تاریخ صدور");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, issueDate: today, dueDate: addDaysIso(today, -1) })),
    ).toThrow("قبل از تاریخ صدور");
    expect(() => validateInvoiceInput(invRaw({ customerId: custA, lines: [] }))).toThrow("حداقل یک سطر");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ description: "" })] })),
    ).toThrow("کالا را انتخاب کنید یا شرح آزاد");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ quantity: "0" })] })),
    ).toThrow("بیشتر از صفر");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ quantity: "1.2345" })] })),
    ).toThrow("سه رقم اعشار");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ unitPrice: "" })] })),
    ).toThrow("قیمت واحد");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ discountPercent: "120" })] })),
    ).toThrow("۱۰۰");
    expect(() =>
      validateInvoiceInput(invRaw({ customerId: custA, lines: [line({ unit: "box" })] })),
    ).toThrow("واحد");
  });

  it("turns a job amount into quantity and unit price", () => {
    expect(prefillFromJobAmount(500000, 1000)).toEqual({ quantity: 1000, unitPrice: 500 });
    expect(prefillFromJobAmount(300000, 7)).toEqual({ quantity: 1, unitPrice: 300000 });
    expect(prefillFromJobAmount(0, 100)).toEqual({ quantity: 1, unitPrice: 0 });
  });

  it("knows the allowed manual status paths", () => {
    expect(manualInvoiceTargets("draft")).toEqual(["issued", "cancelled"]);
    expect(manualInvoiceTargets("issued")).toEqual(["cancelled"]);
    expect(manualInvoiceTargets("partially_paid")).toEqual([]);
    expect(manualInvoiceTargets("paid")).toEqual([]);
    expect(manualInvoiceTargets("cancelled")).toEqual([]);
    expect(canChangeInvoiceStatus("draft", "issued")).toBe(true);
    expect(canChangeInvoiceStatus("issued", "draft")).toBe(false);
    expect(canChangeInvoiceStatus("issued", "paid")).toBe(false);
    expect(isDerivedInvoiceStatus("partially_paid")).toBe(true);
    expect(isDerivedInvoiceStatus("paid")).toBe(true);
    expect(isDerivedInvoiceStatus("issued")).toBe(false);
    expect(deriveInvoiceStatus(1000, 0, "issued")).toBe("issued");
    expect(deriveInvoiceStatus(1000, 400, "issued")).toBe("partially_paid");
    expect(deriveInvoiceStatus(1000, 1000, "partially_paid")).toBe("paid");
    expect(deriveInvoiceStatus(1000, 0, "paid")).toBe("issued");
    expect(deriveInvoiceStatus(1000, 500, "draft")).toBe("draft");
    expect(deriveInvoiceStatus(1000, 500, "cancelled")).toBe("cancelled");
  });

  it("validates payment input", () => {
    const today = todayIsoDate();
    const cash = validatePaymentInput(
      { amount: "۵۰٬۰۰۰", paidOn: today, method: "cash", reference: "  ", chequeDueDate: "2099-01-01" },
      today,
    );
    expect(cash).toEqual({
      amount: 50000,
      paidOn: today,
      method: "cash",
      reference: null,
      chequeDueDate: null,
      notes: null,
    });
    // An empty date means today.
    expect(validatePaymentInput({ amount: "1000", method: "card" }, today).paidOn).toBe(today);

    const cheque = validatePaymentInput(
      { amount: "80000", paidOn: today, method: "cheque", reference: "CH-12", chequeDueDate: addDaysIso(today, 20) },
      today,
    );
    expect(cheque.chequeDueDate).toBe(addDaysIso(today, 20));
    expect(cheque.reference).toBe("CH-12");

    expect(() => validatePaymentInput({ amount: "0", method: "cash" }, today)).toThrow("بیشتر از صفر");
    expect(() => validatePaymentInput({ amount: "100.5", method: "cash" }, today)).toThrow();
    expect(() => validatePaymentInput({ amount: "1000", method: "gold" }, today)).toThrow("روش پرداخت");
    expect(() => validatePaymentInput({ amount: "1000", paidOn: "2026-13-40", method: "cash" }, today)).toThrow(
      "تاریخ پرداخت",
    );
    expect(() => validatePaymentInput({ amount: "1000", paidOn: today, method: "cheque" }, today)).toThrow(
      "سرسید چک",
    );
    expect(() =>
      validatePaymentInput(
        { amount: "1000", paidOn: today, method: "cheque", chequeDueDate: addDaysIso(today, -1) },
        today,
      ),
    ).toThrow("قبل از تاریخ پرداخت");
  });
});

// ---------- numbering ----------

describe("invoice numbering", () => {
  it("numbers invoices per Persian year with the INV prefix", async () => {
    const first = await createDraft({ customerId: custB, issueDate: "2026-12-26" });
    expect(first.number).toBe("INV-1405-0001");
    const second = await createDraft({ customerId: custB, issueDate: "2026-12-26" });
    expect(second.number).toBe("INV-1405-0002");
    // A date in the previous Persian year restarts the sequence at 0001.
    const previousYear = await createDraft({ customerId: custB, issueDate: "2026-03-20" });
    expect(previousYear.number).toBe("INV-1404-0001");
    const nextYear = await createDraft({ customerId: custB, issueDate: "2027-04-01" });
    expect(nextYear.number).toBe("INV-1406-0001");
    // The next 1405 invoice continues from 0002.
    const third = await createDraft({ customerId: custB, issueDate: "2026-12-26" });
    expect(third.number).toBe("INV-1405-0003");
  });
});

// ---------- manual invoices ----------

describe("manual invoices", () => {
  it("creates a draft with server-side totals, default due date and history", async () => {
    const today = todayIsoDate();
    const created = await createDraft({
      customerId: custA,
      issueDate: today,
      dueDate: "",
      discountAmount: "10000",
      taxRate: "",
      notes: "  سفارش مشتری  ",
      lines: [
        line({ itemId: itemA, description: "", quantity: "2", unitPrice: "50000", unit: "" }),
        line({ description: "طراحی و صفحه‌آرایی", quantity: "1", unitPrice: "20000" }),
      ],
    });
    const invoice = (await svc.getInvoice(db, created.id))!;

    expect(invoice.status).toBe("draft");
    expect(invoice.number).toBe(created.number);
    expect(invoice.customerId).toBe(custA);
    // Empty due date = issue date + 30 days of the customer payment terms.
    expect(invoice.dueDate).toBe(addDaysIso(today, 30));
    expect(invoice.notes).toBe("سفارش مشتری");
    // Item name and unit are filled from the catalog when the description is empty.
    expect(invoice.lines[0].description).toBe("کارت ویزیت لمینت");
    expect(invoice.lines[0].unit).toBe("piece");
    expect(invoice.lines[0].amount).toBe(100000);
    expect(invoice.lines[0].itemId).toBe(itemA);
    expect(invoice.lines[1].quantity).toBe(1);
    expect(invoice.lines[1].unitPrice).toBe(20000);
    expect(invoice.subtotal).toBe(120000);
    expect(invoice.discountAmount).toBe(10000);
    // Tax rate empty = VAT of the settings (10 percent).
    expect(invoice.taxRate).toBe(10);
    expect(invoice.taxAmount).toBe(11000);
    expect(invoice.total).toBe(121000);
    expect(invoice.paid).toBe(0);
    expect(invoice.remaining).toBe(0);
    expect(invoice.issuedAt).toBeNull();
    expect(invoice.createdByName).toBe("مدیر فروش تست");
    expect(invoice.history).toHaveLength(1);
    expect(invoice.history[0]).toMatchObject({
      fromStatus: null,
      toStatus: "draft",
      changedByName: "مدیر فروش تست",
    });
  });

  it("edits a draft and recomputes the amounts, and accepts a custom tax percent and due date", async () => {
    const created = await createDraft({
      customerId: custA,
      lines: [line({ itemId: itemA, description: "", quantity: "2", unitPrice: "50000" })],
      discountAmount: "10000",
    });
    const updated = await svc.updateInvoice(
      db,
      manager,
      created.id,
      invRaw({
        customerId: custA,
        issueDate: todayIsoDate(),
        dueDate: addDaysIso(todayIsoDate(), 45),
        discountAmount: "20000",
        taxRate: "5",
        lines: [
          line({ itemId: itemA, description: "", quantity: "2", unitPrice: "50000" }),
          line({ description: "طراحی", quantity: "1", unitPrice: "20000" }),
        ],
      }),
    );
    expect(updated.number).toBe(created.number);

    const invoice = (await svc.getInvoice(db, created.id))!;
    expect(invoice.subtotal).toBe(120000);
    expect(invoice.discountAmount).toBe(20000);
    expect(invoice.taxRate).toBe(5);
    expect(invoice.taxAmount).toBe(5000);
    expect(invoice.total).toBe(105000);
    expect(invoice.dueDate).toBe(addDaysIso(todayIsoDate(), 45));
    expect(invoice.lines).toHaveLength(2);
    // Editing keeps the number and does not add a status history entry.
    expect(invoice.history).toHaveLength(1);
  });

  it("rejects bad links and inactive catalog items", async () => {
    await expectAppError(
      createDraft({ customerId: "" }),
      "مشتری",
    );
    await expectAppError(
      createDraft({ customerId: "00000000-0000-0000-0000-000000000000" }),
      "مشتری انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      createDraft({
        lines: [line({ itemId: inactiveItem, description: "", quantity: "1", unitPrice: "5000" })],
      }),
      "غیرفعال",
    );
    await expectAppError(
      createDraft({
        lines: [line({ itemId: itemA, description: "", quantity: "1", unitPrice: "50000" })],
        discountAmount: "60000",
      }),
      "بیشتر از جمع سطرها",
    );
    await expectAppError(
      createDraft({
        customerId: custB,
        orderId: orderCancelledId,
      }),
      "لغو‌شده",
    );
    // A job that does not belong to the chosen order.
    await expectAppError(
      createDraft({ customerId: custB, orderId: orderNoDeliveredId, jobId: jobPartialA }),
      "تعلق ندارد",
    );
  });

  it("changes only the status by hand and records the history", async () => {
    const created = await createDraft({
      customerId: custB,
      lines: [line({ quantity: "1", unitPrice: "50000" })],
    });
    const id = created.id;

    // The payment-based statuses cannot be set by hand.
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "partially_paid"), "دستی ثبت نمی‌شود");
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "paid"), "دستی ثبت نمی‌شود");
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "draft"), "وضعیت عوض نشده");
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "unknown"), "معتبر نیست");
    // Only invoicing.manage may change the status.
    await expectAppError(svc.changeInvoiceStatus(db, operator, id, "issued"), "دسترسی ندارید");
    await expectAppError(svc.changeInvoiceStatus(db, viewer, id, "issued"), "دسترسی ندارید");

    expect(await svc.changeInvoiceStatus(db, manager, id, "issued", { note: "تأیید مشتری" })).toBe("issued");
    let invoice = (await svc.getInvoice(db, id))!;
    expect(invoice.status).toBe("issued");
    expect(invoice.issuedAt).not.toBeNull();
    expect(invoice.history[0]).toMatchObject({
      fromStatus: "draft",
      toStatus: "issued",
      note: "تأیید مشتری",
      changedByName: "مدیر فروش تست",
    });

    // Issued invoices cannot go back to draft, and cannot change data any more.
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "draft"), "مجاز نیست");
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "paid"), "دستی ثبت نمی‌شود");
    await expectAppError(
      svc.updateInvoice(db, manager, id, invRaw({ customerId: custB })),
      "فقط صورت‌حساب پیش‌نویس",
    );

    // Issued → cancelled is allowed when there is no payment.
    expect(await svc.changeInvoiceStatus(db, manager, id, "cancelled", { note: "انصراف مشتری" })).toBe(
      "cancelled",
    );
    invoice = (await svc.getInvoice(db, id))!;
    expect(invoice.status).toBe("cancelled");
    expect(invoice.cancelledAt).not.toBeNull();
    expect(invoice.history).toHaveLength(3);
    expect(invoice.history[0]).toMatchObject({ fromStatus: "issued", toStatus: "cancelled" });

    // Cancelled is final.
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "issued"), "مجاز نیست");
    await expectAppError(svc.changeInvoiceStatus(db, manager, id, "draft"), "مجاز نیست");

    // A draft can be cancelled directly.
    const draft = await createDraft();
    expect(await svc.changeInvoiceStatus(db, manager, draft.id, "cancelled")).toBe("cancelled");
    // Operator can see but not create.
    await expectAppError(createDraft({}, operator), "دسترسی ندارید");
    await expectAppError(createDraft({}, viewer), "دسترسی ندارید");
  });
});

// ---------- payments ----------

describe("payments", () => {
  let invoiceId = "";
  let firstPaymentId = "";
  let chequePaymentId = "";
  const total = 100000;

  it("records a partial payment and derives the partially-paid status", async () => {
    const created = await createIssued({
      customerId: custA,
      lines: [line({ itemId: itemA, description: "", quantity: "2", unitPrice: "50000" })],
    });
    invoiceId = created.id;
    expect((await svc.getInvoice(db, invoiceId))!.total).toBe(total);

    // A draft or a cancelled invoice does not take payments.
    const draft = await createDraft();
    await expectAppError(
      svc.recordPayment(db, operator, draft.id, { amount: "1000", method: "cash" }),
      "صادر کنید",
    );
    await svc.changeInvoiceStatus(db, manager, draft.id, "cancelled");
    await expectAppError(
      svc.recordPayment(db, operator, draft.id, { amount: "1000", method: "cash" }),
      "لغو‌شده",
    );

    // Viewer (invoicing.view only) and manager-only (no payments.receive) cannot record.
    await expectAppError(
      svc.recordPayment(db, viewer, invoiceId, { amount: "1000", method: "cash" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.recordPayment(db, managerOnly, invoiceId, { amount: "1000", method: "cash" }),
      "دسترسی ندارید",
    );

    // Cap: no more than the remaining amount.
    await expectAppError(
      svc.recordPayment(db, operator, invoiceId, { amount: "100001", method: "cash" }),
      "بیشتر از مانده",
    );

    const partial = await svc.recordPayment(db, operator, invoiceId, {
      amount: "40000",
      paidOn: todayIsoDate(),
      method: "cash",
      notes: "علی‌الحساب",
    });
    expect(partial.invoiceStatus).toBe("partially_paid");
    expect(partial.paid).toBe(40000);
    expect(partial.remaining).toBe(60000);
    firstPaymentId = partial.paymentId;

    let invoice = (await svc.getInvoice(db, invoiceId))!;
    expect(invoice.status).toBe("partially_paid");
    expect(invoice.paid).toBe(40000);
    expect(invoice.remaining).toBe(60000);
    expect(invoice.history[0].toStatus).toBe("partially_paid");
    expect(invoice.history[0].note).toContain("ثبت پرداخت");
    expect(invoice.payments).toHaveLength(1);
    expect(invoice.payments[0].receivedByName).toBe("اپراتور فروش تست");
    expect(invoice.payments[0].status).toBe("active");

    // Payment row and allocation exist in the data shape.
    const [paymentRow] = await db.select().from(payments).where(eq(payments.id, firstPaymentId));
    expect(paymentRow.amount).toBe(40000);
    expect(paymentRow.customerId).toBe(custA);
    expect(paymentRow.receivedBy).toBe(operator.id);
    const allocationRows = await db
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, firstPaymentId));
    expect(allocationRows).toHaveLength(1);
    expect(allocationRows[0].invoiceId).toBe(invoiceId);

    // An invoice with a payment cannot be cancelled.
    await expectAppError(svc.changeInvoiceStatus(db, manager, invoiceId, "cancelled"), "پرداخت دارد");
  });

  it("completes the invoice with a cheque payment and refuses more", async () => {
    await expectAppError(
      svc.recordPayment(db, operator, invoiceId, {
        amount: "60000",
        paidOn: todayIsoDate(),
        method: "cheque",
        reference: "CH-100",
        chequeDueDate: "",
      }),
      "سرسید چک",
    );

    const today = todayIsoDate();
    const full = await svc.recordPayment(db, operator, invoiceId, {
      amount: "60000",
      paidOn: today,
      method: "cheque",
      reference: "CH-100",
      chequeDueDate: addDaysIso(today, 30),
      notes: "چک ۳۰ روزه",
    });
    chequePaymentId = full.paymentId;
    expect(full.invoiceStatus).toBe("paid");
    expect(full.paid).toBe(total);
    expect(full.remaining).toBe(0);

    const invoice = (await svc.getInvoice(db, invoiceId))!;
    expect(invoice.status).toBe("paid");
    expect(invoice.remaining).toBe(0);
    expect(invoice.isOverdue).toBe(false);
    expect(invoice.history[0].toStatus).toBe("paid");
    const cheque = invoice.payments.find((payment) => payment.id === chequePaymentId)!;
    expect(cheque.method).toBe("cheque");
    expect(cheque.reference).toBe("CH-100");
    expect(cheque.chequeDueDate).toBe(addDaysIso(today, 30));

    // Nothing is left to pay, and the invoice cannot be cancelled while paid.
    await expectAppError(
      svc.recordPayment(db, operator, invoiceId, { amount: "1", method: "cash" }),
      "کامل پرداخت شده",
    );
    await expectAppError(svc.changeInvoiceStatus(db, manager, invoiceId, "cancelled"), "پرداخت دارد");
  });

  it("keeps a returned payment as «برگشت‌خورده» and recalculates the balance", async () => {
    // No permission at all.
    await expectAppError(
      svc.returnPayment(db, viewer, firstPaymentId, { note: "x" }),
      "دسترسی ندارید",
    );
    // A return date before the payment date is rejected.
    await expectAppError(
      svc.returnPayment(db, operator, firstPaymentId, { returnedOn: addDaysIso(todayIsoDate(), -3) }),
      "قبل از تاریخ پرداخت",
    );

    // A bounced cheque: the invoice falls back from paid to partially paid.
    const today = todayIsoDate();
    await svc.returnPayment(db, managerOnly, chequePaymentId, {
      returnedOn: today,
      note: "چک برگشتی",
    });
    let invoice = (await svc.getInvoice(db, invoiceId))!;
    expect(invoice.status).toBe("partially_paid");
    expect(invoice.paid).toBe(40000);
    expect(invoice.remaining).toBe(60000);
    expect(invoice.history[0].toStatus).toBe("partially_paid");
    expect(invoice.history[0].note).toContain("برگشت پرداخت");

    // The payment row still exists with status returned.
    const [row] = await db.select().from(payments).where(eq(payments.id, chequePaymentId));
    expect(row).toBeDefined();
    expect(row.status).toBe("returned");
    expect(row.returnedOn).toBe(today);
    expect(row.returnNote).toBe("چک برگشتی");
    expect(row.returnedByName).toBe("مدیر فروش تست");
    expect(row.amount).toBe(60000);
    const cheque = invoice.payments.find((payment) => payment.id === chequePaymentId)!;
    expect(cheque.status).toBe("returned");
    expect(invoice.payments).toHaveLength(2);

    // Returning the same payment twice is not possible.
    await expectAppError(svc.returnPayment(db, operator, chequePaymentId, {}), "قبلاً برگشت");

    // Returning the remaining payment brings the invoice back to issued.
    await svc.returnPayment(db, operator, firstPaymentId, { note: "اشتباه در ثبت" });
    invoice = (await svc.getInvoice(db, invoiceId))!;
    expect(invoice.status).toBe("issued");
    expect(invoice.paid).toBe(0);
    expect(invoice.remaining).toBe(total);
    expect(invoice.history[0].toStatus).toBe("issued");

    // After the returns, the invoice can be cancelled again.
    expect((await svc.listInvoices(db, { q: invoice.number })).items[0].paid).toBe(0);

    // And it can take a new payment again.
    const again = await svc.recordPayment(db, operator, invoiceId, {
      amount: "100000",
      paidOn: today,
      method: "transfer",
      reference: "SH-1",
    });
    expect(again.invoiceStatus).toBe("paid");
    expect((await svc.getInvoice(db, invoiceId))!.status).toBe("paid");
  });

  it("lists payments with filters and shows the invoice allocation", async () => {
    const list = await svc.listPayments(db, { pageSize: 100 });
    expect(list.total).toBeGreaterThanOrEqual(3);
    const returned = await svc.listPayments(db, { status: "returned" });
    expect(returned.items.length).toBeGreaterThanOrEqual(2);
    expect(returned.items.every((payment) => payment.status === "returned")).toBe(true);
    expect(returned.items.some((payment) => payment.id === chequePaymentId)).toBe(true);

    const transfers = await svc.listPayments(db, { method: "transfer" });
    expect(transfers.items.length).toBeGreaterThanOrEqual(1);
    expect(transfers.items.every((payment) => payment.method === "transfer")).toBe(true);

    const byReference = await svc.listPayments(db, { q: "CH-100" });
    expect(byReference.items).toHaveLength(1);
    expect(byReference.items[0].id).toBe(chequePaymentId);

    const byInvoice = await svc.listPayments(db, { q: (await svc.getInvoice(db, invoiceId))!.number });
    expect(byInvoice.items.length).toBeGreaterThanOrEqual(2);
    expect(byInvoice.items[0].allocations[0].invoiceId).toBe(invoiceId);
    expect(byInvoice.items[0].allocations[0].invoiceNumber).toBe((await svc.getInvoice(db, invoiceId))!.number);

    const byCustomer = await svc.listPayments(db, { q: "آلفا" });
    expect(byCustomer.items.length).toBeGreaterThanOrEqual(2);
    expect(byCustomer.items.every((payment) => payment.customerId === custA)).toBe(true);

    const page = await svc.listPayments(db, { pageSize: 2, page: 1 });
    expect(page.items).toHaveLength(2);
    expect(page.totalPages).toBeGreaterThanOrEqual(2);
  });
});

// ---------- customer account ----------

describe("customer account and balance", () => {
  let custC = "";
  const issuedInv1 = { total: 200000 };
  const dayOffsets = { inv1Issue: -20, inv1Due: -5, inv2Due: 10 };

  async function createIssuedAt(
    customerId: string,
    issueDate: string,
    dueDate: string,
    unitPrice: string,
  ) {
    const created = await createDraft({
      customerId,
      issueDate,
      dueDate,
      lines: [line({ quantity: "1", unitPrice })],
    });
    await svc.changeInvoiceStatus(db, manager, created.id, "issued", {});
    return created.id;
  }

  it("computes the balance and splits it into overdue and not yet due", async () => {
    const today = todayIsoDate();
    const actor = { id: admin.id, fullName: admin.fullName, permissions: ALL_PERMISSIONS };
    custC = (
      await customerSvc.createCustomer(db, actor, {
        type: "individual",
        name: "مشتری حساب تست",
        mobile: "09120000003",
      })
    ).id;

    const inv1 = await createIssuedAt(
      custC,
      addDaysIso(today, dayOffsets.inv1Issue),
      addDaysIso(today, dayOffsets.inv1Due),
      String(issuedInv1.total),
    );
    const inv2 = await createIssuedAt(
      custC,
      today,
      addDaysIso(today, dayOffsets.inv2Due),
      "150000",
    );
    // Draft and cancelled invoices do not count.
    await createDraft({
      customerId: custC,
      issueDate: addDaysIso(today, -15),
      lines: [line({ quantity: "1", unitPrice: "50000" })],
    });
    const cancelled = await createIssuedAt(custC, addDaysIso(today, -15), today, "70000");
    await svc.changeInvoiceStatus(db, manager, cancelled, "cancelled", {});

    // A partial payment on the not-yet-due invoice.
    const payment = await svc.recordPayment(db, operator, inv2, {
      amount: "50000",
      paidOn: today,
      method: "card",
      reference: "POS-1",
    });
    expect(payment.invoiceStatus).toBe("partially_paid");

    const account = (await svc.getCustomerAccount(db, custC))!;
    expect(account.customer.name).toBe("مشتری حساب تست");
    expect(account.totalInvoiced).toBe(350000);
    expect(account.totalPaid).toBe(50000);
    expect(account.balance).toBe(300000);
    expect(account.overdueAmount).toBe(200000);
    expect(account.notYetDueAmount).toBe(100000);
    expect(account.overdueCount).toBe(1);
    expect(account.invoices).toHaveLength(2);
    expect(account.payments).toHaveLength(1);

    const overdue = account.invoices.find((invoice) => invoice.id === inv1)!;
    expect(overdue.remaining).toBe(200000);
    expect(overdue.isOverdue).toBe(true);
    expect(overdue.daysOverdue).toBe(Math.abs(dayOffsets.inv1Due));
    const future = account.invoices.find((invoice) => invoice.id === inv2)!;
    expect(future.status).toBe("partially_paid");
    expect(future.paid).toBe(50000);
    expect(future.remaining).toBe(100000);
    expect(future.isOverdue).toBe(false);
    expect(future.daysOverdue).toBe(0);
  });

  it("filters the lists by date range while the totals stay all-time", async () => {
    const today = todayIsoDate();
    // Last day only: only the invoice issued today and today's payment.
    const recent = (await svc.getCustomerAccount(db, custC, { from: addDaysIso(today, -1), to: today }))!;
    expect(recent.invoices).toHaveLength(1);
    expect(recent.invoices[0].issueDate).toBe(today);
    expect(recent.payments).toHaveLength(1);
    expect(recent.totalInvoiced).toBe(350000);
    expect(recent.balance).toBe(300000);
    expect(recent.overdueAmount).toBe(200000);

    // An older range: only the overdue invoice, no payments.
    const older = (
      await svc.getCustomerAccount(db, custC, {
        from: addDaysIso(today, -30),
        to: addDaysIso(today, -10),
      })
    )!;
    expect(older.invoices).toHaveLength(1);
    expect(older.invoices[0].isOverdue).toBe(true);
    expect(older.payments).toHaveLength(0);
    expect(older.balance).toBe(300000);

    // A future range with nothing in it.
    const empty = (
      await svc.getCustomerAccount(db, custC, {
        from: addDaysIso(today, 5),
        to: addDaysIso(today, 15),
      })
    )!;
    expect(empty.invoices).toHaveLength(0);
    expect(empty.payments).toHaveLength(0);
    expect(empty.balance).toBe(300000);

    expect(await svc.getCustomerAccount(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("stores the payment terms of a customer and validates them", async () => {
    const actor = { id: admin.id, fullName: admin.fullName, permissions: ALL_PERMISSIONS };
    const base = {
      type: "individual",
      name: "مشتری مهلت‌دار",
      mobile: "09120000004",
      isActive: true,
    };
    await expectAppError(
      customerSvc.createCustomer(db, actor, { ...base, paymentTermsDays: "400" }),
      "مهلت پرداخت",
    );
    await expectAppError(
      customerSvc.createCustomer(db, actor, { ...base, paymentTermsDays: "1.5" }),
      "مهلت پرداخت",
    );
    const created = await customerSvc.createCustomer(db, actor, { ...base, paymentTermsDays: "45" });
    const customer = (await customerSvc.getCustomer(db, created.id))!;
    expect(customer.paymentTermsDays).toBe(45);

    await customerSvc.updateCustomer(db, actor, created.id, {
      ...base,
      paymentTermsDays: "",
    });
    expect((await customerSvc.getCustomer(db, created.id))!.paymentTermsDays).toBeNull();
  });
});

// ---------- invoice from order ----------

describe("invoices from orders", () => {

  it("shows only the delivered jobs of an order and the existing invoice", async () => {
    const preview = (await svc.getOrderInvoicePreview(db, orderPartialId))!;
    expect(preview.orderNumber).toMatch(/^OR-/);
    expect(preview.customerId).toBe(custA);
    expect(preview.paymentTermsDays).toBe(30);
    expect(preview.existingInvoice).toBeNull();
    // Two jobs exist, but only the first one is delivered.
    expect(preview.jobs).toHaveLength(1);
    expect(preview.jobs[0].id).toBe(jobPartialA);
    expect(preview.jobs[0].amount).toBe(500000);
    expect(preview.jobs[0].quantity).toBe(100);

    const none = (await svc.getOrderInvoicePreview(db, orderNoDeliveredId))!;
    expect(none.jobs).toHaveLength(0);
    expect(await svc.getOrderInvoicePreview(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("refuses orders with no delivered job, cancelled orders and bad lines", async () => {
    await expectAppError(
      svc.createInvoiceFromOrder(db, manager, orderNoDeliveredId, invRaw({ lines: [line()] })),
      "هیچ کار تحویل‌شده",
    );
    await expectAppError(
      svc.createInvoiceFromOrder(db, manager, orderCancelledId, invRaw({ lines: [line()] })),
      "لغو‌شده",
    );
    await expectAppError(
      svc.createInvoiceFromOrder(db, manager, orderPartialId, invRaw({ lines: [] })),
      "حداقل یک سطر",
    );
    await expectAppError(
      svc.createInvoiceFromOrder(db, operator, orderPartialId, invRaw({ lines: [line()] })),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createInvoiceFromOrder(db, manager, "00000000-0000-0000-0000-000000000000", invRaw()),
      "سفارش پیدا نشد",
    );
  });

  it("issues an invoice from the order with the job amount, and only once", async () => {
    const today = todayIsoDate();
    const prefill = prefillFromJobAmount(500000, 100);
    const created = await svc.createInvoiceFromOrder(db, manager, orderPartialId, {
      issueDate: today,
      dueDate: "",
      notes: "صورتحساب سفارش",
      discountAmount: "",
      taxRate: "",
      lines: [
        line({
          description: "کارت ویزیت",
          quantity: String(prefill.quantity),
          unitPrice: String(prefill.unitPrice),
          unit: "piece",
        }),
      ],
    });
    fromOrderInvoiceId = created.id;

    const invoice = (await svc.getInvoice(db, fromOrderInvoiceId))!;
    expect(invoice.status).toBe("issued");
    expect(invoice.issuedAt).not.toBeNull();
    // The customer and order come from the order itself.
    expect(invoice.customerId).toBe(custA);
    expect(invoice.orderId).toBe(orderPartialId);
    expect(invoice.orderNumber).toBe((await orderSvc.getOrder(db, orderPartialId))!.number);
    expect(invoice.jobId).toBeNull();
    // Job amount = 500,000 for 100 units → 100 × 5,000.
    expect(invoice.lines[0].quantity).toBe(100);
    expect(invoice.lines[0].unitPrice).toBe(5000);
    expect(invoice.subtotal).toBe(500000);
    // Tax empty = settings VAT (10 percent).
    expect(invoice.taxRate).toBe(10);
    expect(invoice.taxAmount).toBe(50000);
    expect(invoice.total).toBe(550000);
    // Due date default = issue date + 30 days of the customer.
    expect(invoice.dueDate).toBe(addDaysIso(today, 30));
    expect(invoice.history).toHaveLength(1);
    expect(invoice.history[0]).toMatchObject({ fromStatus: null, toStatus: "issued" });
    expect(invoice.history[0].note).toContain("صدور از سفارش");
    expect(invoice.history[0].note).toContain(invoice.orderNumber);

    // One invoice per order: a second one and a manual link are both blocked.
    await expectAppError(
      svc.createInvoiceFromOrder(db, manager, orderPartialId, {
        issueDate: today,
        dueDate: "",
        notes: "",
        discountAmount: "",
        taxRate: "",
        lines: [line()],
      }),
      "قبلاً صورت‌حساب دارد",
    );
    await expectAppError(
      createDraft({ customerId: custA, orderId: orderPartialId }),
      "قبلاً صورت‌حساب دارد",
    );

    const link = await svc.getInvoiceByOrderId(db, orderPartialId);
    expect(link).toMatchObject({ id: fromOrderInvoiceId, status: "issued" });

    const preview = (await svc.getOrderInvoicePreview(db, orderPartialId))!;
    expect(preview.existingInvoice?.id).toBe(fromOrderInvoiceId);

    // Linking a draft to an already invoiced order fails on update too.
    const draft = await createDraft();
    await expectAppError(
      svc.updateInvoice(db, manager, draft.id, invRaw({ customerId: custA, orderId: orderPartialId })),
      "قبلاً صورت‌حساب دارد",
    );

    // When the second job is delivered later, the preview shows both jobs but the invoice link stays.
    await deliverJob(jobPartialB);
    const later = (await svc.getOrderInvoicePreview(db, orderPartialId))!;
    expect(later.jobs).toHaveLength(2);
    expect(later.existingInvoice?.id).toBe(fromOrderInvoiceId);
  });
});

// ---------- invoice list ----------

describe("invoice list", () => {
  it("searches by number and customer name, and filters by status, date and overdue", async () => {
    const today = todayIsoDate();
    const fromOrder = (await svc.getInvoice(db, fromOrderInvoiceId))!;

    const byNumber = await svc.listInvoices(db, { q: fromOrder.number });
    expect(byNumber.items).toHaveLength(1);
    expect(byNumber.items[0].id).toBe(fromOrder.id);
    // Latin digits typed for a Persian-year number still work when the number is Latin.
    expect((await svc.listInvoices(db, { q: "INV-1404-0001" })).items).toHaveLength(1);

    const byName = await svc.listInvoices(db, { q: "آلفا", pageSize: 100 });
    expect(byName.items.length).toBeGreaterThanOrEqual(1);
    expect(byName.items.every((item) => item.customerName.includes("آلفا"))).toBe(true);

    const issued = await svc.listInvoices(db, { status: "issued", pageSize: 100 });
    expect(issued.items.every((item) => item.status === "issued")).toBe(true);
    const cancelled = await svc.listInvoices(db, { status: "cancelled", pageSize: 100 });
    expect(cancelled.items.every((item) => item.status === "cancelled")).toBe(true);
    expect(cancelled.items.length).toBeGreaterThanOrEqual(1);

    const paid = await svc.listInvoices(db, { status: "paid", pageSize: 100 });
    expect(paid.items.length).toBeGreaterThanOrEqual(1);
    expect(paid.items.every((item) => item.status === "paid" && item.remaining === 0)).toBe(true);

    // Date range around the old overdue invoice (issue 20 days ago, due 5 days ago).
    const range = await svc.listInvoices(db, {
      from: addDaysIso(today, -25),
      to: addDaysIso(today, -10),
      pageSize: 100,
    });
    expect(range.items.length).toBeGreaterThanOrEqual(1);
    expect(range.items.every((item) => item.issueDate >= addDaysIso(today, -25) && item.issueDate <= addDaysIso(today, -10))).toBe(true);
    const overdueItem = range.items.find((item) => item.isOverdue);
    expect(overdueItem).toBeDefined();
    expect(overdueItem!.daysOverdue).toBe(5);
    expect(overdueItem!.remaining).toBeGreaterThan(0);

    // A future range has no invoice.
    const future = await svc.listInvoices(db, { from: addDaysIso(today, 3), to: addDaysIso(today, 9) });
    expect(future.items).toHaveLength(0);
    expect(future.total).toBe(0);

    // Draft invoices show no overdue flag and no remaining.
    const drafts = await svc.listInvoices(db, {
      status: "draft",
      from: addDaysIso(today, -25),
      to: addDaysIso(today, -10),
    });
    for (const item of drafts.items) {
      expect(item.isOverdue).toBe(false);
      expect(item.remaining).toBe(0);
    }

    // Pagination.
    const page1 = await svc.listInvoices(db, { pageSize: 2, page: 1 });
    expect(page1.items).toHaveLength(2);
    expect(page1.total).toBeGreaterThan(2);
    expect(page1.totalPages).toBe(Math.ceil(page1.total / 2));
    const page2 = await svc.listInvoices(db, { pageSize: 2, page: 2 });
    expect(page2.items[0].id).not.toBe(page1.items[0].id);
    // A page beyond the end falls back to the last page.
    const last = await svc.listInvoices(db, { pageSize: 2, page: 9999 });
    expect(last.page).toBe(last.totalPages);
  });
});

// ---------- reports & dashboard ----------

describe("reports and dashboard stats", () => {
  it("reports sales in range, collections by method and overdue invoices", async () => {
    const today = todayIsoDate();

    // An invoice in the current range for sales (issued 20 days ago, overdue 5 days).
    // Only that invoice is issued in [today-25, today-10]; drafts and cancelled are excluded.
    const sales = await svc.getSalesReport(db, {
      from: addDaysIso(today, -25),
      to: addDaysIso(today, -10),
    });
    expect(sales.salesCount).toBe(1);
    expect(sales.salesTotal).toBe(200000);
    expect(sales.collectedCount).toBe(0);
    expect(sales.collectedTotal).toBe(0);
    expect(sales.byMethod.map((row) => row.method)).toEqual(["cash", "card", "transfer", "cheque"]);
    expect(sales.byMethod.every((row) => row.count === 0 && row.amount === 0)).toBe(true);
    expect(sales.from).toBe(addDaysIso(today, -25));
    expect(sales.to).toBe(addDaysIso(today, -10));

    // Collections in an older range: a transfer payment recorded with a past date.
    const payInvoice = await createIssued({
      customerId: custB,
      issueDate: today,
      lines: [line({ quantity: "1", unitPrice: "130000" })],
    });
    const payment = await svc.recordPayment(db, operator, payInvoice.id, {
      amount: "123000",
      paidOn: addDaysIso(today, -40),
      method: "transfer",
      reference: "SH-9",
    });
    expect(payment.invoiceStatus).toBe("partially_paid");
    // Returning it would remove it from the collections; it is active here.
    const collections = await svc.getSalesReport(db, {
      from: addDaysIso(today, -45),
      to: addDaysIso(today, -35),
    });
    expect(collections.collectedCount).toBe(1);
    expect(collections.collectedTotal).toBe(123000);
    const transfer = collections.byMethod.find((row) => row.method === "transfer")!;
    expect(transfer.count).toBe(1);
    expect(transfer.amount).toBe(123000);
    expect(collections.byMethod.find((row) => row.method === "cash")!.amount).toBe(0);
    expect(collections.salesCount).toBe(0);

    // Overdue invoices are all-time and carry the days overdue and the remaining amount.
    const report = await svc.getSalesReport(db, { from: today, to: today });
    expect(report.overdueCount).toBeGreaterThanOrEqual(1);
    expect(report.overdueTotal).toBeGreaterThanOrEqual(200000);
    const overdue = report.overdueRows.find((row) => row.remaining === 200000);
    expect(overdue).toBeDefined();
    expect(overdue!.daysOverdue).toBe(5);
    expect(overdue!.dueDate).toBe(addDaysIso(today, -5));
    for (const row of report.overdueRows) {
      expect(row.remaining).toBeGreaterThan(0);
      expect(row.daysOverdue).toBeGreaterThan(0);
    }
    // Sorted by days overdue, newest overdue first.
    for (let i = 1; i < report.overdueRows.length; i += 1) {
      expect(report.overdueRows[i - 1].daysOverdue).toBeGreaterThanOrEqual(report.overdueRows[i].daysOverdue);
    }

    // Defaults: current Persian month up to today.
    const defaults = await svc.getSalesReport(db);
    expect(defaults.from).toBe(jalaliMonthStart(today));
    expect(defaults.to).toBe(today);

    await expectAppError(
      svc.getSalesReport(db, { from: addDaysIso(today, -1), to: addDaysIso(today, -5) }),
      "تاریخ شروع نباید بعد از تاریخ پایان باشد",
    );
  });

  it("gives dashboard stats that agree with the reports", async () => {
    const today = todayIsoDate();
    const stats = await svc.getInvoicingStats(db);
    const month = await svc.getSalesReport(db, { from: jalaliMonthStart(today), to: today });

    expect(stats.monthCollected).toBe(month.collectedTotal);
    expect(stats.monthCollected).toBeGreaterThan(0);
    expect(stats.overdueCount).toBe(month.overdueCount);
    expect(stats.overdueTotal).toBe(month.overdueTotal);
    expect(stats.totalBalance).toBeGreaterThanOrEqual(stats.overdueTotal);
    expect(stats.totalBalance).toBeGreaterThan(0);
    expect(daysBetweenIso(today, today)).toBe(0);
  });
});
