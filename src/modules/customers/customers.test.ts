import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { AppError } from "@/modules/auth/errors";
import { hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { getRoleByKey, listUsers } from "@/modules/auth/service";
import * as svc from "@/modules/customers/service";
import type { Actor } from "@/modules/customers/service";
import {
  normalizeMobile,
  normalizePhone,
  validateContactInput,
  validateCustomerInput,
  validateTagName,
} from "@/modules/customers/validation";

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

async function tagIdByName(name: string): Promise<string> {
  const tag = (await svc.listTags(db)).find((item) => item.name === name);
  if (!tag) throw new Error(`Tag ${name} not found`);
  return tag.id;
}

async function createTestCustomer(overrides: Record<string, unknown> = {}) {
  const result = await svc.createCustomer(db, admin, {
    type: "individual",
    name: "مشتری آزمایشی",
    ...overrides,
  });
  return result;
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
  it("normalizes Iranian mobile numbers", () => {
    expect(normalizeMobile("۰۹۱۲ ۳۴۵ ۶۷۸۹")).toBe("09123456789");
    expect(normalizeMobile("+98 912 345 6789")).toBe("09123456789");
    expect(normalizeMobile("00989123456789")).toBe("09123456789");
    expect(normalizeMobile("9123456789")).toBe("09123456789");
    expect(normalizeMobile("0912-345-6789")).toBe("09123456789");
  });

  it("normalizes phone numbers and removes separators", () => {
    expect(normalizePhone("۰۲۱-۳۳۴۴۵۵۶۶")).toBe("02133445566");
    expect(normalizePhone("(021) 3344 5566")).toBe("02133445566");
  });

  it("validates a complete individual customer and cleans the values", () => {
    const { data } = validateCustomerInput({
      type: "individual",
      name: "  رضا   محمدی ",
      contactPerson: "خانم رضایی",
      phone: "۰۲۱-۳۳۴۴۵۵۶۶",
      mobile: "+98 912 123 4567",
      email: "  Reza@Example.COM ",
      city: "تهران",
      address: "خیابان آزادی، پلاک ۱۲",
      postalCode: "۱۲۳۴۵-۶۷۸۹۰",
      notes: "مشتری قدیمی",
      economicCode: "12345678901",
      isActive: true,
    });

    expect(data.name).toBe("رضا محمدی");
    expect(data.phone).toBe("02133445566");
    expect(data.mobile).toBe("09121234567");
    expect(data.email).toBe("reza@example.com");
    expect(data.postalCode).toBe("1234567890");
    // Economic code only belongs to companies.
    expect(data.economicCode).toBeNull();
  });

  it("keeps the economic code for companies and converts its digits", () => {
    const { data } = validateCustomerInput({
      type: "company",
      name: "چاپ و نشر آفتاب",
      economicCode: "۴۱۱۲۳۴۵۶۷۸۹",
      isActive: true,
    });
    expect(data.type).toBe("company");
    expect(data.economicCode).toBe("41123456789");
    expect(data.contactPerson).toBeNull();
    expect(data.mobile).toBeNull();
  });

  it("rejects bad input with Persian messages", () => {
    expect(() => validateCustomerInput({ name: "  ", type: "individual" })).toThrow(
      "نام و نام خانوادگی",
    );
    expect(() => validateCustomerInput({ name: "", type: "company" })).toThrow("نام شرکت");
    expect(() => validateCustomerInput({ name: "رضا محمدی", type: "unknown" })).toThrow(
      "نوع مشتری",
    );
    expect(() => validateCustomerInput({ name: "ر", type: "individual" })).toThrow("۲ کاراکتر");
    expect(() =>
      validateCustomerInput({ name: "رضا محمدی", type: "individual", mobile: "12345" }),
    ).toThrow("شماره موبایل");
    expect(() =>
      validateCustomerInput({ name: "رضا محمدی", type: "individual", phone: "12" }),
    ).toThrow("شماره تلفن");
    expect(() =>
      validateCustomerInput({ name: "رضا محمدی", type: "individual", email: "bad-email" }),
    ).toThrow("ایمیل");
    expect(() =>
      validateCustomerInput({ name: "رضا محمدی", type: "individual", postalCode: "123" }),
    ).toThrow("کد پستی");
    expect(() =>
      validateCustomerInput({
        name: "چاپ آفتاب",
        type: "company",
        economicCode: "123",
      }),
    ).toThrow("شناسه ملی");
    expect(() =>
      validateCustomerInput({
        name: "رضا محمدی",
        type: "individual",
        newTagName: "x",
      }),
    ).toThrow("برچسب");
  });

  it("validates contacts and tags", () => {
    const contact = validateContactInput({
      name: "  سارا  کریمی ",
      position: "مدیر خرید",
      phone: "۰۹۱۲۳۳۳۴۴۵۵",
      email: "SARA@Example.com",
    });
    expect(contact).toEqual({
      name: "سارا کریمی",
      position: "مدیر خرید",
      phone: "09123334455",
      email: "sara@example.com",
    });
    expect(() => validateContactInput({ name: "" })).toThrow("نام رابط");
    expect(() => validateContactInput({ name: "سارا", email: "nope" })).toThrow("ایمیل");
    expect(() => validateContactInput({ name: "سارا", phone: "12" })).toThrow("شماره تلفن");
    expect(validateTagName("  مشتری  ویژه ")).toBe("مشتری ویژه");
    expect(() => validateTagName(" ")).toThrow("برچسب");
  });
});

describe("permissions", () => {
  it("gives each default role the right customer permissions", async () => {
    const adminRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin);
    const managerRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager);
    const operatorRole = await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator);

    expect(hasPermission(adminRole!.permissions, "customers.view")).toBe(true);
    expect(hasPermission(adminRole!.permissions, "customers.manage")).toBe(true);

    expect(hasPermission(managerRole!.permissions, "customers.view")).toBe(true);
    expect(hasPermission(managerRole!.permissions, "customers.manage")).toBe(true);

    expect(hasPermission(operatorRole!.permissions, "customers.view")).toBe(true);
    expect(hasPermission(operatorRole!.permissions, "customers.manage")).toBe(false);
  });

  it("seeds the default customer tags once", async () => {
    const tags = await svc.listTags(db);
    const names = tags.map((tag) => tag.name);
    expect(names).toContain("مشتری معمولی");
    expect(names).toContain("مشتری عمده");
    expect(names).toContain("مدیر دفتر");

    // Running the tag seed again does not duplicate anything.
    expect(await svc.ensureDefaultCustomerTags(db)).toEqual([]);
  });
});

describe("customers", () => {
  let firstCustomerId = "";

  it("creates a customer with tags and a history entry", async () => {
    const regular = await tagIdByName("مشتری معمولی");
    const result = await createTestCustomer({
      name: "علی رضایی",
      mobile: "۰۹۱۲۱۱۱۰۰۰۰",
      phone: "02133445566",
      city: "تهران",
      address: "خیابان ولیعصر، پلاک ۵",
      tagIds: [regular],
      newTagName: "مشتری ویژه",
    });
    firstCustomerId = result.id;
    expect(result.warnings).toEqual([]);

    const customer = (await svc.getCustomer(db, result.id))!;
    expect(customer.name).toBe("علی رضایی");
    expect(customer.mobile).toBe("09121110000");
    expect(customer.type).toBe("individual");
    expect(customer.createdByName).toBe("مدیر آزمایشی");
    expect(customer.updatedByName).toBe("مدیر آزمایشی");
    expect(customer.tags.map((tag) => tag.name).sort()).toEqual(["مشتری ویژه", "مشتری معمولی"].sort());
    expect(customer.history).toHaveLength(1);
    expect(customer.history[0].action).toBe("created");
    expect(customer.history[0].summary).toContain("علی رضایی");
    expect(customer.history[0].changedByName).toBe("مدیر آزمایشی");
  });

  it("creates a company with an economic code", async () => {
    const result = await createTestCustomer({
      type: "company",
      name: "چاپ و نشر آفتاب",
      economicCode: "۴۱۱۲۳۴۵۶۷۸۹",
      contactPerson: "خانم نوری",
      city: "اصفهان",
      mobile: "09131112233",
    });
    const customer = (await svc.getCustomer(db, result.id))!;
    expect(customer.type).toBe("company");
    expect(customer.economicCode).toBe("41123456789");
    expect(customer.contactPerson).toBe("خانم نوری");
  });

  it("warns about a duplicate mobile instead of blocking the save", async () => {
    const result = await createTestCustomer({
      name: "علی رضایی (شعبه)",
      mobile: "+98 912 111 0000",
      city: "تهران",
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("علی رضایی");
    expect(result.warnings[0]).toContain("موبایل");

    const saved = await svc.getCustomer(db, result.id);
    expect(saved).not.toBeNull();
    expect(saved!.mobile).toBe("09121110000");

    const duplicates = await svc.findMobileDuplicates(db, "09121110000", result.id);
    expect(duplicates.map((dup) => dup.id)).toEqual([firstCustomerId]);

    // Updating a customer does not warn about itself.
    const update = await svc.updateCustomer(db, admin, result.id, {
      type: "individual",
      name: "علی رضایی (شعبه)",
      mobile: "09121110000",
      isActive: true,
    });
    expect(update.warnings[0]).toContain("علی رضایی");
  });

  it("records who changed what in the history", async () => {
    const regular = await tagIdByName("مشتری معمولی");
    const customer = (await svc.getCustomer(db, firstCustomerId))!;
    const tagIds = customer.tags.filter((tag) => tag.name === "مشتری معمولی").map((tag) => tag.id);

    const result = await svc.updateCustomer(db, admin, firstCustomerId, {
      type: "individual",
      name: "علی رضایی",
      mobile: "09121110000",
      phone: "02133445566",
      city: "شیراز",
      address: "خیابان ولیعصر، پلاک ۵",
      tagIds: [],
      isActive: true,
    });

    // Another customer (the branch) has the same mobile, so a warning is expected.
    expect(result.warnings[0]).toContain("شعبه");
    expect(result.changes).toContain("شهر: از «تهران» به «شیراز»");
    expect(result.changes.join(" ")).toContain("حذف شد");
    expect(result.changes.join(" ")).toContain("مشتری ویژه");

    const updated = (await svc.getCustomer(db, firstCustomerId))!;
    expect(updated.city).toBe("شیراز");
    expect(updated.tags).toHaveLength(0);
    expect(updated.history.length).toBeGreaterThanOrEqual(1);
    const editEntry = updated.history.find((entry) => entry.action === "updated")!;
    expect(editEntry.summary).toContain("شهر: از «تهران» به «شیراز»");
    expect(editEntry.changedByName).toBe("مدیر آزمایشی");

    // Saving without any change writes no new history entry.
    const before = updated.history.length;
    const same = await svc.updateCustomer(db, admin, firstCustomerId, {
      type: "individual",
      name: "علی رضایی",
      mobile: "09121110000",
      phone: "02133445566",
      city: "شیراز",
      address: "خیابان ولیعصر، پلاک ۵",
      tagIds: [],
      isActive: true,
    });
    expect(same.changes).toEqual([]);
    expect((await svc.getCustomer(db, firstCustomerId))!.history).toHaveLength(before);

    // Add the "مشتری معمولی" tag back so later filter tests can use it.
    await svc.updateCustomer(db, admin, firstCustomerId, {
      type: "individual",
      name: "علی رضایی",
      mobile: "09121110000",
      phone: "02133445566",
      city: "شیراز",
      address: "خیابان ولیعصر، پلاک ۵",
      tagIds: [regular],
      isActive: true,
    });
  });

  it("deactivates a customer and records the status change", async () => {
    const created = await createTestCustomer({
      name: "مشتری غیرفعال",
      city: "تهران",
      mobile: "09121119999",
    });
    const result = await svc.updateCustomer(db, admin, created.id, {
      type: "individual",
      name: "مشتری غیرفعال",
      city: "تهران",
      mobile: "09121119999",
      isActive: false,
    });
    expect(result.changes).toContain("وضعیت: از «فعال» به «غیرفعال»");
    const customer = (await svc.getCustomer(db, created.id))!;
    expect(customer.isActive).toBe(false);
  });

  it("reports a missing customer", async () => {
    expect(await svc.getCustomer(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
    await expectAppError(
      svc.updateCustomer(db, admin, "00000000-0000-0000-0000-000000000000", {
        type: "individual",
        name: "کسی",
        isActive: true,
      }),
      "پیدا نشد",
    );
  });
});

describe("contacts", () => {
  let customerId = "";

  it("adds, edits and removes contacts with history", async () => {
    customerId = (await createTestCustomer({ name: "شرکت نمونه", type: "company" })).id;

    const contact = await svc.addContact(db, admin, customerId, {
      name: "سارا کریمی",
      position: "مدیر خرید",
      phone: "۰۹۱۲۳۳۳۴۴۵۵",
      email: "sara@example.com",
    });
    expect(contact.phone).toBe("09123334455");

    let customer = (await svc.getCustomer(db, customerId))!;
    expect(customer.contacts).toHaveLength(1);
    expect(customer.history.some((entry) => entry.action === "contact_added")).toBe(true);
    expect(customer.history.find((entry) => entry.action === "contact_added")!.summary).toContain(
      "سارا کریمی",
    );

    const updated = await svc.updateContact(db, admin, customerId, contact.id, {
      name: "سارا کریمی",
      position: "مدیرعامل",
      phone: "09123334455",
      email: "sara@example.com",
    });
    expect(updated.changes).toEqual(["سمت: از «مدیر خرید» به «مدیرعامل»"]);

    // The same contact cannot be reached through another customer.
    const otherCustomer = await createTestCustomer({ name: "مشتری دیگر" });
    expect(await svc.getContact(db, otherCustomer.id, contact.id)).toBeNull();
    await expectAppError(
      svc.updateContact(db, admin, otherCustomer.id, contact.id, { name: "کسی" }),
      "پیدا نشد",
    );

    await svc.deleteContact(db, admin, customerId, contact.id);
    customer = (await svc.getCustomer(db, customerId))!;
    expect(customer.contacts).toHaveLength(0);
    expect(customer.history.some((entry) => entry.action === "contact_removed")).toBe(true);
    await expectAppError(
      svc.deleteContact(db, admin, customerId, contact.id),
      "پیدا نشد",
    );
  });

  it("rejects an invalid contact", async () => {
    await expectAppError(
      svc.addContact(db, admin, customerId, { name: "", phone: "" }),
      "نام رابط",
    );
  });
});

describe("tags", () => {
  it("creates tags, rejects duplicates and removes a tag from customers", async () => {
    const tag = await svc.createTag(db, "مشتری ارگان");
    await expectAppError(svc.createTag(db, "مشتری ارگان"), "از قبل وجود دارد");
    await expectAppError(svc.createTag(db, "x"), "حداقل");

    const customer = await createTestCustomer({ name: "سازمان نمونه", tagIds: [tag.id] });
    expect((await svc.getCustomer(db, customer.id))!.tags.map((t) => t.name)).toEqual([
      "مشتری ارگان",
    ]);

    const listed = (await svc.listTags(db)).find((item) => item.id === tag.id)!;
    expect(listed.customerCount).toBe(1);

    await svc.deleteTag(db, tag.id);
    expect((await svc.getCustomer(db, customer.id))!.tags).toEqual([]);
    await expectAppError(svc.deleteTag(db, tag.id), "پیدا نشد");
  });
});

describe("search, filters and pagination", () => {
  const MARKER = "زیتون";
  const CITY = "کرج";
  let bulkTagId = "";

  beforeAll(async () => {
    bulkTagId = await tagIdByName("مشتری عمده");
    for (let i = 1; i <= 12; i += 1) {
      const number = String(i).padStart(2, "0");
      await svc.createCustomer(db, admin, {
        type: i % 2 === 0 ? "company" : "individual",
        name: `${MARKER} ${number}`,
        city: CITY,
        mobile: `093500000${number}`,
        isActive: i <= 10,
        tagIds: i <= 5 ? [bulkTagId] : [],
      });
    }
  });

  it("paginates the result list with 10 items per page", async () => {
    const page1 = await svc.listCustomers(db, { q: MARKER, city: CITY, page: 1 });
    expect(page1.total).toBe(12);
    expect(page1.totalPages).toBe(2);
    expect(page1.page).toBe(1);
    expect(page1.items).toHaveLength(10);

    const page2 = await svc.listCustomers(db, { q: MARKER, city: CITY, page: 2 });
    expect(page2.page).toBe(2);
    expect(page2.items).toHaveLength(2);

    const ids = new Set([...page1.items, ...page2.items].map((item) => item.id));
    expect(ids.size).toBe(12);

    // A page number past the end returns the last page.
    const tooFar = await svc.listCustomers(db, { q: MARKER, city: CITY, page: 99 });
    expect(tooFar.page).toBe(2);
  });

  it("searches by name, phone digits (Persian or Latin) and city", async () => {
    const byName = await svc.listCustomers(db, { q: "زیتون ۰۷" });
    expect(byName.total).toBe(1);
    expect(byName.items[0].name).toBe("زیتون 07");

    const byPersianPhone = await svc.listCustomers(db, { q: "۰۹۳۵۰۰۰۰۰۰۵" });
    expect(byPersianPhone.total).toBe(1);
    expect(byPersianPhone.items[0].mobile).toBe("09350000005");
    expect(byPersianPhone.items[0].tags).toEqual(["مشتری عمده"]);

    const byLatinPhone = await svc.listCustomers(db, { q: "09350000005" });
    expect(byLatinPhone.total).toBe(1);

    const byCity = await svc.listCustomers(db, { q: MARKER, city: CITY });
    expect(byCity.total).toBe(12);

    const otherCity = await svc.listCustomers(db, { q: MARKER, city: "تهران" });
    expect(otherCity.total).toBe(0);
    expect(otherCity.items).toEqual([]);
  });

  it("filters by status, type and tag", async () => {
    const active = await svc.listCustomers(db, { q: MARKER, city: CITY, status: "active" });
    expect(active.total).toBe(10);
    expect(active.items.every((item) => item.isActive)).toBe(true);

    const inactive = await svc.listCustomers(db, { q: MARKER, city: CITY, status: "inactive" });
    expect(inactive.total).toBe(2);
    expect(inactive.items.every((item) => !item.isActive)).toBe(true);

    const companies = await svc.listCustomers(db, { q: MARKER, city: CITY, type: "company" });
    expect(companies.total).toBe(6);
    expect(companies.items.every((item) => item.type === "company")).toBe(true);

    const individuals = await svc.listCustomers(db, { q: MARKER, city: CITY, type: "individual" });
    expect(individuals.total).toBe(6);

    const tagged = await svc.listCustomers(db, { q: MARKER, tagId: bulkTagId });
    expect(tagged.total).toBe(5);
    expect(tagged.items.every((item) => item.tags.includes("مشتری عمده"))).toBe(true);

    const combined = await svc.listCustomers(db, {
      q: MARKER,
      city: CITY,
      type: "company",
      status: "active",
      tagId: bulkTagId,
    });
    expect(combined.total).toBe(2);
  });

  it("treats LIKE wildcards in the search text as normal characters", async () => {
    const all = await svc.listCustomers(db, { q: "%" });
    expect(all.total).toBe(0);
    const underscore = await svc.listCustomers(db, { q: "_" });
    expect(underscore.total).toBe(0);
  });

  it("lists cities and counts customer stats", async () => {
    const cities = await svc.getCities(db);
    expect(cities).toContain(CITY);
    expect(cities).not.toContain("");

    const stats = await svc.getCustomerStats(db);
    const all = await svc.listCustomers(db, { pageSize: 100 });
    expect(stats.total).toBe(all.total);
    expect(stats.active).toBe(all.items.filter((item) => item.isActive).length);
    expect(stats.newLast30Days).toBe(all.total);
  });
});
