import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { ALL_PERMISSIONS } from "@/modules/auth/permissions";
import { listUsers } from "@/modules/auth/service";
import * as catalogSvc from "@/modules/catalog/service";
import { getInbox, getInboxCount } from "./service";

let handle: DbHandle;
let db: Db;
let adminId = "";
const ADMIN_EMAIL = "admin@test.local";

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, { adminName: "مدیر آزمایشی", adminEmail: ADMIN_EMAIL, adminPassword: "Admin@12345" });
  adminId = (await listUsers(db)).find((user) => user.email === ADMIN_EMAIL)!.id;

  const categories = await catalogSvc.listCategories(db);
  const general = categories.find((category) => category.kind === "general")!;
  await catalogSvc.createItem(db, { id: adminId, fullName: "مدیر آزمایشی" }, {
    name: "مرکب زیر حداقل",
    categoryId: general.id,
    unit: "kg",
    basePrice: "50000",
    trackInventory: true,
    minStock: "10",
    isActive: true,
  });
});

afterAll(async () => {
  await handle.close();
});

describe("notification inbox", () => {
  it("shows the low-stock warning only to users who can see inventory", async () => {
    const inbox = await getInbox(db, { id: adminId, fullName: "مدیر", permissions: ALL_PERMISSIONS });
    const low = inbox.find((item) => item.key === "inventory-low");
    expect(low).toBeTruthy();
    expect(low!.count).toBe(1);
    expect(low!.href).toBe("/inventory?low=1");
    expect(low!.severity).toBe("warning");
    expect(await getInboxCount(db, { id: adminId, fullName: "مدیر", permissions: ALL_PERMISSIONS })).toBe(inbox.length);

    const noInventory = await getInbox(db, {
      id: adminId,
      fullName: "کاربر",
      permissions: ["catalog.view"],
    });
    expect(noInventory.some((item) => item.key === "inventory-low")).toBe(false);
  });

  it("returns an empty inbox for a user without permissions", async () => {
    const inbox = await getInbox(db, { id: adminId, fullName: "بی‌دسترسی", permissions: [] });
    expect(inbox).toEqual([]);
    expect(await getInboxCount(db, { id: adminId, fullName: "بی‌دسترسی", permissions: [] })).toBe(0);
  });
});
