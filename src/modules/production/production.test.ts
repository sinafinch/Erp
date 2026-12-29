import path from "node:path";
import { gt } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { toPersianDigits } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, hasPermission, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import { customers } from "@/modules/customers/schema";
import * as catalogSvc from "@/modules/catalog/service";
import * as inventorySvc from "@/modules/inventory/service";
import * as orderSvc from "@/modules/orders/service";
import type { OrderActor } from "@/modules/orders/service";
import { formatDuration, formatTimeRange, stageStatusBadgeClass } from "./format";
import {
  addMinutes,
  autoScheduleChain,
  dateToTehranLocal,
  findConflicts,
  formatTehranTime,
  isStageOverdue,
  isUnscheduledStage,
  nextStageSuggestion,
  packUnscheduledStages,
  rangesOverlap,
  roundUpToStep,
  startOfWeekIso,
  tehranDayRange,
  tehranLocalToDate,
  toTehranDate,
  weekdayLabel,
} from "./schedule";
import { jobStages } from "./schema";
import * as svc from "./service";
import type { ProductionActor } from "./service";
import {
  allowedStageTransitions,
  canChangeStageStatus,
  estimateStageDuration,
  isStationKind,
  stageStatusLabel,
  stationKindLabel,
} from "./status";
import {
  parseDurationMinutes,
  parseMinutesPer1000,
  parseOptionalQuantity,
  parseSetupMinutes,
  parseTemplateStagesJson,
  validateStageInput,
  validateStageNote,
  validateStationInput,
  validateTemplateInput,
} from "./validation";

let handle: DbHandle;
let db: Db;

let admin: ProductionActor & OrderActor;
let manager: ProductionActor & OrderActor;
let operator: ProductionActor & OrderActor;
let viewer: ProductionActor;
let ownOnly: ProductionActor;

let customerId = "";
let orderSeq = 0;

const ADMIN_EMAIL = "admin@test.local";
const MANAGER_EMAIL = "manager@test.local";
const OPERATOR_EMAIL = "operator@test.local";
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";

// Tehran is UTC+3:30 all year (no DST since 2022).
const TZ = (iso: string) => new Date(iso);

let jobB = "";

let stationDigital = "";
let stationOffset = "";
let stationLamination = "";
let stationCutting = "";
let stationBinding = "";
let stationDiecut = "";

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

async function createJob(
  description: string,
  assigneeId?: string,
  quantity = "1000",
): Promise<{ orderId: string; jobId: string }> {
  orderSeq += 1;
  const created = await orderSvc.createManualOrder(db, admin, {
    customerId,
    orderDate: "2026-12-25",
    deliveryDate: "2026-12-30",
    notes: `سفارش تست ${orderSeq}`,
    jobs: [
      {
        description,
        quantity,
        runSize: "1000",
        assigneeId: assigneeId ?? admin.id,
        printSize: "A4",
        paperType: "گلاسه",
        grammage: "300",
        colorMode: "one",
        colorCount: "2",
        postPress: "",
      },
    ],
  });
  const order = (await orderSvc.getOrder(db, created.id))!;
  return { orderId: created.id, jobId: order.jobs[0].id };
}

function stageForm(overrides: Partial<Parameters<typeof svc.addStage>[3]> = {}) {
  return {
    name: "چاپ",
    stationId: stationDigital,
    assigneeId: "",
    durationMinutes: "60",
    plannedStart: "",
    plannedEnd: "",
    note: "",
    ...overrides,
  };
}

async function stationIdByName(name: string): Promise<string> {
  const all = await svc.listStations(db, { includeInactive: true });
  return all.find((station) => station.name === name)!.id;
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
    fullName: "مدیر چاپخانه تست",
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
  viewer = { id: operator.id, fullName: operator.fullName, permissions: ["production.view"] };
  ownOnly = { id: operator.id, fullName: operator.fullName, permissions: ["production.view", "production.update_own_stage"] };

  const [customer] = await db
    .insert(customers)
    .values({ name: "مشتری تولید", type: "individual", city: "تهران", mobile: "09120002222" })
    .returning();
  customerId = customer.id;

  stationDigital = await stationIdByName("چاپ دیجیتال");
  stationOffset = await stationIdByName("چاپ افست");
  stationLamination = await stationIdByName("سلفون");
  stationCutting = await stationIdByName("برش");
  stationBinding = await stationIdByName("صحافی");
  stationDiecut = await stationIdByName("دایکات");
});

afterAll(async () => {
  await handle.close();
});

// ---------- pure scheduling rules ----------

describe("scheduling rules (pure)", () => {
  it("detects overlapping planned ranges", () => {
    const t = (minutes: number) => new Date(Date.UTC(2026, 11, 25, 6, minutes));
    expect(rangesOverlap(t(0), t(60), t(30), t(90))).toBe(true);
    expect(rangesOverlap(t(0), t(60), t(60), t(120))).toBe(false); // touching is not a conflict
    expect(rangesOverlap(t(0), t(60), t(61), t(120))).toBe(false);
    expect(rangesOverlap(t(30), t(90), t(0), t(120))).toBe(true); // contained
  });

  it("finds conflicts only on the same station and ignores done stages", () => {
    const t = (minutes: number) => new Date(Date.UTC(2026, 11, 25, 6, minutes));
    const stage = (id: string, stationId: string, start: number, end: number, status = "pending") => ({
      id,
      stationId,
      status,
      plannedStart: t(start),
      plannedEnd: t(end),
    });

    const stages = [
      stage("a", "s1", 0, 60),
      stage("b", "s1", 30, 90), // conflicts with a
      stage("c", "s1", 90, 150), // touches b, no conflict
      stage("d", "s2", 30, 90), // other station, no conflict
      stage("e", "s1", 10, 20, "done"), // done, ignored
      { id: "f", stationId: "s1", status: "pending", plannedStart: null, plannedEnd: null },
    ];
    const pairs = findConflicts(stages).map(([x, y]) => [x.id, y.id].sort().join("-"));
    expect(pairs).toEqual(["a-b"]);
  });

  it("packs the remaining stages back to back from the anchor", () => {
    const anchor = new Date("2026-12-26T06:00:00Z");
    const slots = autoScheduleChain(
      [
        { id: "b", position: 2, status: "pending", durationMinutes: 30 },
        { id: "a", position: 1, status: "done", durationMinutes: 60 },
        { id: "d", position: 4, status: "pending", durationMinutes: 20 },
        { id: "c", position: 3, status: "in_progress", durationMinutes: 45 },
      ],
      anchor,
    );
    expect(slots.map((slot) => slot.id)).toEqual(["b", "c", "d"]);
    expect(slots[0].plannedStart.toISOString()).toBe("2026-12-26T06:00:00.000Z");
    expect(slots[0].plannedEnd.toISOString()).toBe("2026-12-26T06:30:00.000Z");
    expect(slots[1].plannedStart.toISOString()).toBe("2026-12-26T06:30:00.000Z");
    expect(slots[1].plannedEnd.toISOString()).toBe("2026-12-26T07:15:00.000Z");
    expect(slots[2].plannedStart.toISOString()).toBe("2026-12-26T07:15:00.000Z");
    expect(slots[2].plannedEnd.toISOString()).toBe("2026-12-26T07:35:00.000Z");

    expect(autoScheduleChain([{ id: "a", position: 1, status: "done", durationMinutes: 60 }], anchor)).toEqual([]);

    const suggestion = nextStageSuggestion({ durationMinutes: 30 }, anchor);
    expect(suggestion.plannedStart.toISOString()).toBe("2026-12-26T06:00:00.000Z");
    expect(suggestion.plannedEnd.toISOString()).toBe("2026-12-26T06:30:00.000Z");
  });

  it("packs unscheduled stages on their stations back to back without overlap", () => {
    const anchor = new Date("2026-12-26T06:00:00Z");
    const stage = (
      id: string,
      jobId: string,
      position: number,
      stationId: string,
      durationMinutes: number,
      extra: Partial<{ status: string; plannedStart: Date | null; plannedEnd: Date | null }> = {},
    ) => ({
      id,
      jobId,
      position,
      stationId,
      durationMinutes,
      status: "pending",
      plannedStart: null,
      plannedEnd: null,
      actualStart: null,
      ...extra,
    });

    // Two jobs; job A comes first. Both use station s1, job A also uses s2.
    const slots = packUnscheduledStages(
      [
        {
          jobId: "ja",
          stages: [
            stage("a1", "ja", 1, "s1", 60),
            stage("a2", "ja", 2, "s2", 30),
          ],
        },
        {
          jobId: "jb",
          stages: [
            stage("b2", "jb", 2, "s1", 30),
            stage("b1", "jb", 1, "s1", 45),
          ],
        },
      ],
      anchor,
    );
    const byId = new Map(slots.map((slot) => [slot.id, slot]));
    const iso = (id: string) => [byId.get(id)!.plannedStart.toISOString(), byId.get(id)!.plannedEnd.toISOString()];
    expect(iso("a1")).toEqual(["2026-12-26T06:00:00.000Z", "2026-12-26T07:00:00.000Z"]);
    expect(iso("a2")).toEqual(["2026-12-26T07:00:00.000Z", "2026-12-26T07:30:00.000Z"]); // after a1
    expect(iso("b1")).toEqual(["2026-12-26T07:00:00.000Z", "2026-12-26T07:45:00.000Z"]); // first free time of s1
    expect(iso("b2")).toEqual(["2026-12-26T07:45:00.000Z", "2026-12-26T08:15:00.000Z"]); // after b1
    expect(slots).toHaveLength(4);

    // A planned stage keeps its time and blocks its station; new work goes after it.
    const withPlan = packUnscheduledStages(
      [
        {
          jobId: "jx",
          stages: [
            stage("x1", "jx", 1, "s1", 30, {
              plannedStart: new Date("2026-12-26T06:30:00Z"),
              plannedEnd: new Date("2026-12-26T07:00:00Z"),
            }),
            stage("x2", "jx", 2, "s2", 15),
          ],
        },
      ],
      anchor,
    );
    expect(withPlan.map((slot) => slot.id)).toEqual(["x2"]);
    expect(withPlan[0].plannedStart.toISOString()).toBe("2026-12-26T07:00:00.000Z"); // after x1 ends
    const busy = packUnscheduledStages(
      [
        { jobId: "jy", stages: [stage("y1", "jy", 1, "s1", 60)] },
        {
          jobId: "jz",
          stages: [
            stage("z1", "jz", 1, "s1", 30, {
              plannedStart: new Date("2026-12-26T06:30:00Z"),
              plannedEnd: new Date("2026-12-26T07:00:00Z"),
            }),
            stage("d1", "jz", 2, "s1", 30, {
              status: "done",
              plannedStart: new Date("2026-12-26T06:00:00Z"),
              plannedEnd: new Date("2026-12-26T06:30:00Z"),
            }),
          ],
        },
      ],
      anchor,
    );
    expect(busy[0].plannedStart.toISOString()).toBe("2026-12-26T07:00:00.000Z");
    expect(busy[0].plannedEnd.toISOString()).toBe("2026-12-26T08:00:00.000Z");

    expect(isUnscheduledStage({ status: "pending", plannedStart: null, plannedEnd: null })).toBe(true);
    expect(isUnscheduledStage({ status: "in_progress", plannedStart: null, plannedEnd: null })).toBe(false);
    expect(isUnscheduledStage({ status: "done", plannedStart: null, plannedEnd: null })).toBe(false);
    expect(
      isUnscheduledStage({
        status: "pending",
        plannedStart: new Date("2026-12-26T06:00:00Z"),
        plannedEnd: new Date("2026-12-26T06:30:00Z"),
      }),
    ).toBe(false);
  });

  it("marks a stage late only when it is not done and its planned end has passed", () => {
    const now = new Date("2026-12-25T10:00:00Z");
    const past = addMinutes(now, -5);
    const future = addMinutes(now, 5);
    expect(isStageOverdue({ status: "pending", plannedEnd: past }, now)).toBe(true);
    expect(isStageOverdue({ status: "in_progress", plannedEnd: past }, now)).toBe(true);
    expect(isStageOverdue({ status: "paused", plannedEnd: past }, now)).toBe(true);
    expect(isStageOverdue({ status: "done", plannedEnd: past }, now)).toBe(false);
    expect(isStageOverdue({ status: "pending", plannedEnd: future }, now)).toBe(false);
    expect(isStageOverdue({ status: "pending", plannedEnd: null }, now)).toBe(false);
  });

  it("converts between Tehran local time and UTC", () => {
    // 2026-12-25 00:00 Tehran = 2026-12-24 20:30 UTC
    const range = tehranDayRange("2026-12-25");
    expect(range.start.toISOString()).toBe("2026-12-24T20:30:00.000Z");
    expect(range.end.toISOString()).toBe("2026-12-25T20:30:00.000Z");

    const local = tehranLocalToDate("2026-12-25T14:30");
    expect(local?.toISOString()).toBe("2026-12-25T11:00:00.000Z");
    expect(dateToTehranLocal(local)).toBe("2026-12-25T14:30");
    expect(toTehranDate(TZ("2026-12-25T20:29:00Z"))).toBe("2026-12-25");
    expect(toTehranDate(TZ("2026-12-25T20:31:00Z"))).toBe("2026-12-26");
    expect(tehranLocalToDate("2026-13-40T10:00")).toBeNull();
    expect(tehranLocalToDate("فردا")).toBeNull();

    expect(formatTehranTime(TZ("2026-12-25T08:30:00Z"))).toBe(toPersianDigits("12:00"));
    expect(roundUpToStep(TZ("2026-12-25T06:02:10Z"), 5).toISOString()).toBe("2026-12-25T06:05:00.000Z");
    expect(weekdayLabel("2026-12-25")).toBeTruthy();
  });

  it("formats durations, time ranges and stage status rules", () => {
    expect(formatDuration(45)).toBe("۴۵ دقیقه");
    expect(formatDuration(60)).toBe("۱ ساعت");
    expect(formatDuration(90)).toBe("۱ ساعت و ۳۰ دقیقه");
    expect(formatDuration(1500)).toBe("۱ روز و ۱ ساعت");
    expect(formatTimeRange(TZ("2026-12-25T06:30:00Z"), TZ("2026-12-25T08:00:00Z"))).toBe(
      `${toPersianDigits("10:00")} تا ${toPersianDigits("11:30")}`,
    );
    expect(formatTimeRange(null, null)).toBe("—");
    expect(stageStatusBadgeClass("done")).toContain("green");
    expect(stageStatusBadgeClass("in_progress")).toContain("blue");
    expect(stageStatusBadgeClass("pending")).toContain("gray");

    expect(isStationKind("digital")).toBe(true);
    expect(isStationKind("printer")).toBe(false);
    expect(stationKindLabel("lamination")).toBe("سلفون");
    expect(stageStatusLabel("paused")).toBe("متوقف");

    expect(canChangeStageStatus("pending", "in_progress")).toBe(true);
    expect(canChangeStageStatus("pending", "done")).toBe(false);
    expect(canChangeStageStatus("pending", "paused")).toBe(false);
    expect(canChangeStageStatus("in_progress", "done")).toBe(true);
    expect(canChangeStageStatus("in_progress", "paused")).toBe(true);
    expect(canChangeStageStatus("paused", "in_progress")).toBe(true);
    expect(canChangeStageStatus("paused", "done")).toBe(false);
    expect(canChangeStageStatus("done", "in_progress")).toBe(true);
    expect(canChangeStageStatus("done", "pending")).toBe(false);
    expect(allowedStageTransitions("in_progress")).toEqual(["done", "paused"]);
  });
});

// ---------- validation (pure) ----------

describe("validation (pure)", () => {
  it("validates a station", () => {
    expect(validateStationInput({ name: "  چاپ دیجیتال ۲ ", kind: "digital" })).toEqual({
      name: "چاپ دیجیتال ۲",
      kind: "digital",
      hourlyRate: 0,
      serviceIntervalDays: null,
      lastServiceOn: null,
    });
    expect(() => validateStationInput({ name: " ", kind: "digital" })).toThrow("نام ایستگاه");
    expect(() => validateStationInput({ name: "x", kind: "printer" })).toThrow("نوع ایستگاه");
  });

  it("validates a route template and its stages", () => {
    const stage = (
      overrides: Partial<{ name: string; stationId: string; setupMinutes: string; minutesPer1000: string }> = {},
    ) => ({
      name: "چاپ",
      stationId: "s1",
      setupMinutes: "20",
      minutesPer1000: "40",
      ...overrides,
    });
    const ok = validateTemplateInput({
      name: " الگو ",
      description: " ",
      stages: [
        stage({ setupMinutes: "۳۰", minutesPer1000: "۹۰" }),
        stage({ name: "برش", stationId: "s2", setupMinutes: "10", minutesPer1000: "0" }),
      ],
    });
    expect(ok).toEqual({
      name: "الگو",
      description: null,
      stages: [
        { name: "چاپ", stationId: "s1", setupMinutes: 30, minutesPer1000: 90 },
        { name: "برش", stationId: "s2", setupMinutes: 10, minutesPer1000: 0 },
      ],
    });
    expect(() => validateTemplateInput({ name: "", description: "", stages: [stage()] })).toThrow("نام الگو");
    expect(() => validateTemplateInput({ name: "x", description: "", stages: [] })).toThrow("حداقل یک مرحله");
    expect(() => validateTemplateInput({ name: "x", description: "", stages: [stage({ name: "" })] })).toThrow(
      "نام مرحله",
    );
    expect(() => validateTemplateInput({ name: "x", description: "", stages: [stage({ stationId: "" })] })).toThrow(
      "ایستگاه",
    );
    expect(() => validateTemplateInput({ name: "x", description: "", stages: [stage({ setupMinutes: "abc" })] })).toThrow(
      "زمان آماده‌سازی",
    );
    expect(() => validateTemplateInput({ name: "x", description: "", stages: [stage({ setupMinutes: "-5" })] })).toThrow(
      "زمان آماده‌سازی",
    );
    expect(() =>
      validateTemplateInput({ name: "x", description: "", stages: [stage({ minutesPer1000: "20000" })] }),
    ).toThrow("هر ۱۰۰۰ واحد");

    expect(parseSetupMinutes(" ۱۵ ")).toBe(15);
    expect(parseSetupMinutes("0")).toBe(0);
    expect(() => parseSetupMinutes("")).toThrow("زمان آماده‌سازی");
    expect(parseMinutesPer1000("۴۰")).toBe(40);
    expect(() => parseMinutesPer1000("-1")).toThrow("هر ۱۰۰۰ واحد");

    expect(() => parseDurationMinutes("abc")).toThrow("عدد صحیح");
    expect(() => parseDurationMinutes("4")).toThrow("بین ۵ دقیقه");
    expect(() => parseDurationMinutes("20000")).toThrow("بین ۵ دقیقه");
    expect(parseDurationMinutes("۶۰")).toBe(60);

    const many = Array.from({ length: 31 }, (_, i) => stage({ name: `م${i}` }));
    expect(() => validateTemplateInput({ name: "x", description: "", stages: many })).toThrow("حداکثر ۳۰");

    expect(
      parseTemplateStagesJson('[{"name":"چاپ","stationId":"s1","setupMinutes":"15","minutesPer1000":"30"}]'),
    ).toEqual([{ name: "چاپ", stationId: "s1", setupMinutes: "15", minutesPer1000: "30" }]);
    expect(() => parseTemplateStagesJson("not json")).toThrow("معتبر نیست");
    expect(() => parseTemplateStagesJson('{"a":1}')).toThrow("معتبر نیست");
  });

  it("validates a job stage and its planned times", () => {
    const base = {
      name: "چاپ",
      stationId: "s1",
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "",
      plannedEnd: "",
      note: "",
    };
    const empty = validateStageInput(base);
    expect(empty).toMatchObject({ assigneeId: null, durationMinutes: 60, plannedStart: null, plannedEnd: null, note: null });

    // end is calculated from the start and the duration
    const startOnly = validateStageInput({ ...base, plannedStart: "2026-12-25T14:00" });
    expect(startOnly.plannedStart?.toISOString()).toBe("2026-12-25T10:30:00.000Z");
    expect(startOnly.plannedEnd?.toISOString()).toBe("2026-12-25T11:30:00.000Z");

    const both = validateStageInput({ ...base, plannedStart: "2026-12-25T14:00", plannedEnd: "2026-12-25T15:30" });
    expect(both.plannedEnd?.toISOString()).toBe("2026-12-25T12:00:00.000Z");

    expect(() => validateStageInput({ ...base, name: " " })).toThrow("نام مرحله");
    expect(() => validateStageInput({ ...base, stationId: "" })).toThrow("ایستگاه");
    expect(() => validateStageInput({ ...base, plannedEnd: "2026-12-25T15:00" })).toThrow("زمان شروع");
    expect(() =>
      validateStageInput({ ...base, plannedStart: "2026-12-25T15:00", plannedEnd: "2026-12-25T14:00" }),
    ).toThrow("بعد از زمان شروع");
    expect(() =>
      validateStageInput({ ...base, plannedStart: "2026-12-25T15:00", plannedEnd: "2026-12-25T15:00" }),
    ).toThrow("بعد از زمان شروع");
    expect(() => validateStageInput({ ...base, plannedStart: "2026-12-25 99:00" })).toThrow("زمان شروع");
    expect(() => validateStageInput({ ...base, note: "x".repeat(501) })).toThrow("حداکثر");

    expect(validateStageNote("  ")).toBeNull();
    expect(validateStageNote(" متن ")).toBe("متن");
    expect(() => validateStageNote("x".repeat(501))).toThrow("حداکثر");
  });

  it("validates the duration basis and the work log of a stage", () => {
    const base = {
      name: "چاپ",
      stationId: "s1",
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "",
      plannedEnd: "",
      note: "",
    };
    const plain = validateStageInput(base);
    expect(plain).toMatchObject({ setupMinutes: 60, minutesPer1000: 0, printedQuantity: null, wasteQuantity: null });
    expect(plain.paper).toBeNull();
    expect(plain.inkCode).toBeNull();

    const full = validateStageInput({
      ...base,
      setupMinutes: "20",
      minutesPer1000: "۴۰",
      paper: " گلاسه ۳۰۰ ",
      inkCode: " CMYK ",
      printedQuantity: "۲٬۵۰۰",
      wasteQuantity: "12.5",
      actualStart: "2026-12-20T08:00",
      actualEnd: "2026-12-20T10:15",
    });
    expect(full).toMatchObject({
      setupMinutes: 20,
      minutesPer1000: 40,
      paper: "گلاسه ۳۰۰",
      inkCode: "CMYK",
      printedQuantity: 2500,
      wasteQuantity: 12.5,
    });
    expect(full.actualStart?.toISOString()).toBe("2026-12-20T04:30:00.000Z");
    expect(full.actualEnd?.toISOString()).toBe("2026-12-20T06:45:00.000Z");

    expect(() => validateStageInput({ ...base, setupMinutes: "x" })).toThrow("زمان آماده‌سازی");
    expect(() => validateStageInput({ ...base, minutesPer1000: "x" })).toThrow("هر ۱۰۰۰ واحد");
    expect(() => validateStageInput({ ...base, printedQuantity: "-1" })).toThrow("تعداد تولید");
    expect(() => validateStageInput({ ...base, wasteQuantity: "1.2345" })).toThrow("تعداد ضایعات");
    expect(() => validateStageInput({ ...base, paper: "x".repeat(201) })).toThrow("کاغذ");
    expect(() => validateStageInput({ ...base, inkCode: "x".repeat(101) })).toThrow("کد مرکب");
    expect(() => validateStageInput({ ...base, actualEnd: "2026-12-20T10:00" })).toThrow("زمان شروع واقعی");
    expect(() =>
      validateStageInput({ ...base, actualStart: "2026-12-20T10:00", actualEnd: "2026-12-20T09:00" }),
    ).toThrow("بعد از زمان شروع واقعی");

    expect(parseOptionalQuantity("", "تعداد تولید")).toBeNull();
    expect(parseOptionalQuantity("0", "تعداد تولید")).toBe(0);
  });
});

// ---------- permissions ----------

describe("permissions", () => {
  it("gives each default role the right production permissions", async () => {
    const adminRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.admin))!;
    const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
    const operatorRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.operator))!;

    for (const role of [adminRole, managerRole]) {
      expect(hasPermission(role.permissions, "production.view")).toBe(true);
      expect(hasPermission(role.permissions, "production.manage")).toBe(true);
      expect(hasPermission(role.permissions, "production.update_own_stage")).toBe(true);
    }
    // The operator sees the schedule and moves only the stages assigned to them.
    expect(hasPermission(operatorRole.permissions, "production.view")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "production.update_own_stage")).toBe(true);
    expect(hasPermission(operatorRole.permissions, "production.manage")).toBe(false);
  });
});

// ---------- stations and templates ----------

describe("stations and route templates", () => {
  it("ships default stations and default templates", async () => {
    const stations = await svc.listStations(db);
    expect(stations.map((station) => station.name)).toEqual(
      expect.arrayContaining(["چاپ دیجیتال", "چاپ افست", "سلفون", "برش", "صحافی", "دایکات"]),
    );
    expect(stations.find((station) => station.name === "چاپ دیجیتال")).toMatchObject({
      kind: "digital",
      isActive: true,
      usageCount: 0,
    });

    const templates = await svc.listTemplates(db);
    const digital = templates.find((template) => template.name === "چاپ دیجیتال + سلفون + برش")!;
    expect(
      digital.stages.map((stage) => [
        stage.position,
        stage.name,
        stage.stationName,
        stage.setupMinutes,
        stage.minutesPer1000,
      ]),
    ).toEqual([
      [1, "چاپ دیجیتال", "چاپ دیجیتال", 20, 40],
      [2, "سلفون", "سلفون", 10, 20],
      [3, "برش", "برش", 10, 20],
    ]);
    // sample values: for 1000 units the sample route adds up to 60 + 30 + 30 minutes
    expect(digital.totalMinutes).toBe(120);
    expect(digital.description).toBeTruthy();

    const offset = templates.find((template) => template.name === "افست + صحافی")!;
    expect(offset.stages.map((stage) => [stage.name, stage.setupMinutes, stage.minutesPer1000])).toEqual([
      ["چاپ افست", 30, 90],
      ["صحافی", 30, 60],
    ]);
    expect(offset.totalMinutes).toBe(210);
  });

  it("creates, edits and deactivates stations", async () => {
    await expectAppError(
      svc.createStation(db, operator, { name: "ایستگاه اپراتور", kind: "digital" }),
      "دسترسی ندارید",
    );
    await expectAppError(svc.createStation(db, admin, { name: "", kind: "digital" }), "نام ایستگاه");
    await expectAppError(svc.createStation(db, admin, { name: "x", kind: "bogus" }), "نوع ایستگاه");

    const created = await svc.createStation(db, admin, { name: "چاپ دیجیتال سالن ۲", kind: "digital" });
    let stations = await svc.listStations(db);
    expect(stations.some((station) => station.id === created.id)).toBe(true);

    await expectAppError(
      svc.createStation(db, admin, { name: "چاپ دیجیتال سالن ۲", kind: "offset" }),
      "از قبل وجود دارد",
    );
    await expectAppError(svc.createStation(db, admin, { name: "سلفون", kind: "lamination" }), "از قبل وجود دارد");

    await svc.updateStation(db, admin, created.id, { name: "چاپ دیجیتال سالن شرق", kind: "digital" });
    expect((await svc.getStation(db, created.id))?.name).toBe("چاپ دیجیتال سالن شرق");

    await svc.setStationActive(db, admin, created.id, false);
    expect((await svc.listStations(db)).some((station) => station.id === created.id)).toBe(false);
    expect((await svc.listStations(db, { includeInactive: true })).some((station) => station.id === created.id)).toBe(true);
    await expectAppError(svc.setStationActive(db, admin, created.id, false), "از قبل غیرفعال");
    await svc.setStationActive(db, admin, created.id, true);
    stations = await svc.listStations(db);
    expect(stations.some((station) => station.id === created.id)).toBe(true);
  });

  it("creates, edits and deletes a route template", async () => {
    const oneStage = [{ name: "چاپ", stationId: stationDigital, setupMinutes: "10", minutesPer1000: "20" }];
    await expectAppError(svc.createTemplate(db, operator, { name: "x", description: "", stages: oneStage }), "دسترسی ندارید");
    await expectAppError(
      svc.createTemplate(db, admin, { name: "بدون ایستگاه", description: "", stages: [{ ...oneStage[0], stationId: EMPTY_ID }] }),
      "ایستگاه انتخاب‌شده پیدا نشد",
    );
    await expectAppError(svc.createTemplate(db, admin, { name: "افست + صحافی", description: "", stages: oneStage }), "از قبل وجود دارد");

    const created = await svc.createTemplate(db, admin, {
      name: "سلفون + دایکات",
      description: "برای جلد",
      stages: [
        { name: "سلفون", stationId: stationLamination, setupMinutes: "۱۵", minutesPer1000: "30" },
        { name: "دایکات", stationId: stationDiecut, setupMinutes: "10", minutesPer1000: "20" },
      ],
    });
    let template = (await svc.getTemplate(db, created.id))!;
    expect(template).toMatchObject({ name: "سلفون + دایکات", description: "برای جلد", totalMinutes: 75 });
    expect(
      template.stages.map((stage) => [
        stage.position,
        stage.name,
        stage.stationName,
        stage.setupMinutes,
        stage.minutesPer1000,
      ]),
    ).toEqual([
      [1, "سلفون", "سلفون", 15, 30],
      [2, "دایکات", "دایکات", 10, 20],
    ]);

    await svc.updateTemplate(db, admin, created.id, {
      name: "دایکات + سلفون",
      description: "",
      stages: [
        { name: "دایکات", stationId: stationDiecut, setupMinutes: "10", minutesPer1000: "10" },
        { name: "سلفون", stationId: stationLamination, setupMinutes: "10", minutesPer1000: "30" },
        { name: "برش", stationId: stationCutting, setupMinutes: "5", minutesPer1000: "10" },
      ],
    });
    template = (await svc.getTemplate(db, created.id))!;
    expect(template.name).toBe("دایکات + سلفون");
    expect(template.description).toBeNull();
    expect(
      template.stages.map((stage) => [stage.position, stage.name, stage.setupMinutes, stage.minutesPer1000]),
    ).toEqual([
      [1, "دایکات", 10, 10],
      [2, "سلفون", 10, 30],
      [3, "برش", 5, 10],
    ]);

    await expectAppError(svc.updateTemplate(db, admin, EMPTY_ID, { name: "x", description: "", stages: [] }), "پیدا نشد");
    await svc.deleteTemplate(db, admin, created.id);
    expect(await svc.getTemplate(db, created.id)).toBeNull();
  });
});

// ---------- route from template, editing, conflicts ----------

describe("job route: build from template, edit, reorder and conflicts", () => {
  let jobA: string;
  let orderA: string;

  it("builds the route of a job from a template", async () => {
    const created = await createJob("کارت ویزیت لمینت", operator.id);
    orderA = created.orderId;
    jobA = created.jobId;
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;

    expect(await svc.getJobProduction(db, EMPTY_ID)).toBeNull();
    await expectAppError(svc.applyTemplateToJob(db, operator, jobA, { templateId: template.id }), "دسترسی ندارید");
    await expectAppError(svc.applyTemplateToJob(db, admin, jobA, { templateId: "" }), "الگوی مسیر را انتخاب کنید");
    await expectAppError(svc.applyTemplateToJob(db, admin, jobA, { templateId: EMPTY_ID }), "الگوی مسیر پیدا نشد");
    await expectAppError(svc.applyTemplateToJob(db, admin, EMPTY_ID, { templateId: template.id }), "کار پیدا نشد");

    const applied = await svc.applyTemplateToJob(db, admin, jobA, { templateId: template.id });
    expect(applied.stagesAdded).toBe(3);

    const detail = (await svc.getJobProduction(db, jobA))!;
    expect(detail).toMatchObject({
      jobId: jobA,
      orderId: orderA,
      jobDescription: "کارت ویزیت لمینت",
      customerName: "مشتری تولید",
      jobStatus: "pending",
      isClosed: false,
      conflicts: [],
    });
    expect(detail.orderNumber).toMatch(/^OR-/);
    expect(
      detail.stages.map((stage) => [stage.position, stage.name, stage.stationName, stage.durationMinutes, stage.status]),
    ).toEqual([
      [1, "چاپ دیجیتال", "چاپ دیجیتال", 60, "pending"],
      [2, "سلفون", "سلفون", 30, "pending"],
      [3, "برش", "برش", 30, "pending"],
    ]);
    for (const stage of detail.stages) {
      expect(stage.assigneeId).toBeNull();
      expect(stage.plannedStart).toBeNull();
      expect(stage.actualStart).toBeNull();
      expect(stage.isOverdue).toBe(false);
      expect(stage.history[0].summary).toContain("از الگوی «چاپ دیجیتال + سلفون + برش»");
      expect(stage.history[0].changedByName).toBe("مدیر آزمایشی");
    }

    // a second template needs explicit replace; replacing pending stages is allowed
    await expectAppError(svc.applyTemplateToJob(db, admin, jobA, { templateId: template.id }), "از قبل مسیر تولید دارد");
    const offset = (await svc.listTemplates(db)).find((item) => item.name === "افست + صحافی")!;
    await svc.applyTemplateToJob(db, admin, jobA, { templateId: offset.id, replace: true });
    await svc.applyTemplateToJob(db, admin, jobA, { templateId: template.id, replace: true });
    const replaced = (await svc.getJobProduction(db, jobA))!;
    expect(replaced.stages.map((stage) => stage.name)).toEqual(["چاپ دیجیتال", "سلفون", "برش"]);
    expect(replaced.stages[0].history).toHaveLength(1);
  });

  it("adds, edits, reorders and removes stages", async () => {
    const added = await svc.addStage(
      db,
      admin,
      jobA,
      stageForm({ name: "دایکات", stationId: stationDiecut, assigneeId: operator.id, durationMinutes: "۴۵", plannedStart: "2026-12-25T16:00", note: "بعد از برش" }),
    );
    expect(added.conflicts).toEqual([]);
    let detail = (await svc.getJobProduction(db, jobA))!;
    const diecut = detail.stages.find((stage) => stage.id === added.stageId)!;
    expect(diecut).toMatchObject({
      position: 4,
      name: "دایکات",
      stationName: "دایکات",
      assigneeId: operator.id,
      assigneeName: "اپراتور تست",
      durationMinutes: 45,
      note: "بعد از برش",
      status: "pending",
    });
    expect(diecut.plannedStart?.toISOString()).toBe("2026-12-25T12:30:00.000Z"); // 16:00 Tehran
    expect(diecut.plannedEnd?.toISOString()).toBe("2026-12-25T13:15:00.000Z"); // +45 minutes

    // validation and permissions
    await expectAppError(svc.addStage(db, operator, jobA, stageForm()), "دسترسی ندارید");
    await expectAppError(svc.addStage(db, admin, jobA, stageForm({ name: "" })), "نام مرحله");
    await expectAppError(svc.addStage(db, admin, jobA, stageForm({ stationId: EMPTY_ID })), "ایستگاه انتخاب‌شده پیدا نشد");
    await expectAppError(svc.addStage(db, admin, jobA, stageForm({ assigneeId: EMPTY_ID })), "مسئول انتخاب‌شده پیدا نشد");

    // deactivated station cannot be used for a new stage
    await svc.setStationActive(db, admin, stationDiecut, false);
    await expectAppError(svc.addStage(db, admin, jobA, stageForm({ stationId: stationDiecut })), "غیرفعال است");
    // a stage that already sits on that station can still be edited while it is inactive
    const keptInactive = await svc.updateStage(db, admin, added.stageId, {
      name: "دایکات",
      stationId: stationDiecut,
      assigneeId: operator.id,
      durationMinutes: "45",
      plannedStart: "2026-12-25T16:00",
      plannedEnd: "",
      note: "بعد از برش",
    });
    expect(keptInactive.conflicts).toEqual([]);
    await svc.setStationActive(db, admin, stationDiecut, true);

    // plan the first stage of job A: 14:00–15:00 Tehran on 2026-12-25
    const first = detail.stages[0];
    const firstUpdated = await svc.updateStage(db, admin, first.id, {
      name: first.name,
      stationId: first.stationId,
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "2026-12-25T14:00",
      plannedEnd: "",
      note: "",
    });
    expect(firstUpdated.conflicts).toEqual([]);
    detail = (await svc.getJobProduction(db, jobA))!;
    expect(detail.stages[0].plannedStart?.toISOString()).toBe("2026-12-25T10:30:00.000Z");
    expect(detail.stages[0].plannedEnd?.toISOString()).toBe("2026-12-25T11:30:00.000Z");
    expect(detail.stages[0].history[0].summary).toContain("ویرایش شد");
    expect(detail.stages[0].history[0].summary).toContain("۱۴:۰۰");

    // a stage of another job on the same station at the same time → conflict warning (not blocked)
    const second = await createJob("تراکت A5");
    jobB = second.jobId;
    const conflicting = await svc.addStage(
      db,
      admin,
      jobB,
      stageForm({ name: "چاپ تراکت", stationId: stationDigital, plannedStart: "2026-12-25T14:30", durationMinutes: "60" }),
    );
    expect(conflicting.conflicts).toHaveLength(1);
    expect(conflicting.conflicts[0]).toMatchObject({
      stageId: first.id,
      stageName: "چاپ دیجیتال",
      jobId: jobA,
      jobDescription: "کارت ویزیت لمینت",
      stationName: "چاپ دیجیتال",
    });
    expect(conflicting.conflicts[0].orderNumber).toBe(detail.orderNumber);

    const warning = svc.buildConflictWarning(conflicting.conflicts);
    expect(warning).toContain("هشدار تضاد");
    expect(warning).toContain(detail.orderNumber);
    expect(svc.buildConflictWarning([])).toBeNull();

    // the warning shows on both sides
    let detailB = (await svc.getJobProduction(db, jobB))!;
    expect(detailB.stages[0].conflictIds).toEqual([first.id]);
    expect(detailB.conflicts).toHaveLength(1);
    expect(detailB.conflicts[0]).toMatchObject({
      stageId: detailB.stages[0].id,
      otherStageName: "چاپ دیجیتال",
      otherOrderNumber: detail.orderNumber,
    });
    detail = (await svc.getJobProduction(db, jobA))!;
    expect(detail.stages[0].conflictIds).toEqual([detailB.stages[0].id]);
    expect(detail.conflicts).toHaveLength(1);

    // a stage on another station at the same time has no conflict
    const otherStation = await svc.addStage(
      db,
      admin,
      jobB,
      stageForm({ name: "سلفون تراکت", stationId: stationLamination, plannedStart: "2026-12-25T14:30", durationMinutes: "30" }),
    );
    expect(otherStation.conflicts).toEqual([]);

    // moving job A's stage away removes the conflict; saving over itself is not a conflict
    const moved = await svc.updateStage(db, admin, first.id, {
      name: first.name,
      stationId: first.stationId,
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "2026-12-25T16:30",
      plannedEnd: "",
      note: "",
    });
    expect(moved.conflicts).toEqual([]);
    detailB = (await svc.getJobProduction(db, jobB))!;
    expect(detailB.stages[0].conflictIds).toEqual([]);
    expect(detailB.conflicts).toEqual([]);
    const again = await svc.updateStage(db, admin, first.id, {
      name: first.name,
      stationId: first.stationId,
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "2026-12-25T16:30",
      plannedEnd: "",
      note: "",
    });
    expect(again.conflicts).toEqual([]);

    // reorder: move «برش» up, then back down
    detail = (await svc.getJobProduction(db, jobA))!;
    const cutting = detail.stages.find((stage) => stage.name === "برش")!;
    await expectAppError(svc.moveStage(db, operator, cutting.id, "up"), "دسترسی ندارید");
    await expectAppError(svc.moveStage(db, admin, detail.stages[0].id, "up"), "ممکن نیست");
    await expectAppError(svc.moveStage(db, admin, added.stageId, "down"), "ممکن نیست");
    await svc.moveStage(db, admin, cutting.id, "up");
    detail = (await svc.getJobProduction(db, jobA))!;
    expect(detail.stages.map((stage) => [stage.position, stage.name])).toEqual([
      [1, "چاپ دیجیتال"],
      [2, "برش"],
      [3, "سلفون"],
      [4, "دایکات"],
    ]);
    await svc.moveStage(db, admin, cutting.id, "down");
    detail = (await svc.getJobProduction(db, jobA))!;
    expect(detail.stages.map((stage) => stage.name)).toEqual(["چاپ دیجیتال", "سلفون", "برش", "دایکات"]);

    // remove one pending stage → remaining positions stay 1..3
    const lamination = detail.stages.find((stage) => stage.name === "سلفون")!;
    await expectAppError(svc.removeStage(db, operator, lamination.id), "دسترسی ندارید");
    await svc.removeStage(db, admin, lamination.id);
    detail = (await svc.getJobProduction(db, jobA))!;
    expect(detail.stages.map((stage) => [stage.position, stage.name])).toEqual([
      [1, "چاپ دیجیتال"],
      [2, "برش"],
      [3, "دایکات"],
    ]);
    await expectAppError(svc.removeStage(db, admin, EMPTY_ID), "پیدا نشد");

    const stations = await svc.listStations(db);
    expect(stations.find((station) => station.id === stationDigital)?.usageCount).toBeGreaterThan(0);
  });
});

// ---------- stage status and the scheduling chain ----------

describe("stage status and the scheduling chain", () => {
  let jobC: string;
  let stage1 = "";
  let stage2 = "";
  let stage3 = "";

  it("lets only the assignee (or a manager) change the stage status", async () => {
    const created = await createJob("بروشور سه لت", operator.id);
    jobC = created.jobId;
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, jobC, { templateId: template.id });
    let detail = (await svc.getJobProduction(db, jobC))!;
    stage1 = detail.stages[0].id;
    stage2 = detail.stages[1].id;
    stage3 = detail.stages[2].id;

    // stage 1 belongs to the operator
    await svc.updateStage(db, admin, stage1, {
      name: "چاپ دیجیتال",
      stationId: stationDigital,
      assigneeId: operator.id,
      durationMinutes: "60",
      plannedStart: "2026-12-25T09:00",
      plannedEnd: "",
      note: "",
    });

    await expectAppError(svc.changeStageStatus(db, viewer, stage1, { status: "in_progress", note: "" }), "دسترسی ندارید");
    await expectAppError(
      svc.changeStageStatus(db, operator, stage2, { status: "in_progress", note: "" }),
      "مرحله‌هایی را که مسئولشان هستید",
    );
    await expectAppError(
      svc.changeStageStatus(db, ownOnly, stage2, { status: "in_progress", note: "" }),
      "مرحله‌هایی را که مسئولشان هستید",
    );
    await expectAppError(svc.changeStageStatus(db, admin, stage1, { status: "done", note: "" }), "مجاز نیست");
    await expectAppError(svc.changeStageStatus(db, admin, stage3, { status: "done", note: "" }), "مجاز نیست");
    await expectAppError(svc.changeStageStatus(db, admin, stage1, { status: "bogus", note: "" }), "معتبر نیست");
    await expectAppError(svc.changeStageStatus(db, admin, EMPTY_ID, { status: "in_progress", note: "" }), "پیدا نشد");

    // the manager follows the same order: stage 2 and stage 3 wait for stage 1
    await expectAppError(
      svc.changeStageStatus(db, admin, stage2, { status: "in_progress", note: "" }),
      "اول مرحله‌ی «چاپ دیجیتال»",
    );
    await expectAppError(
      svc.changeStageStatus(db, admin, stage3, { status: "in_progress", note: "" }),
      "اول مرحله‌ی «چاپ دیجیتال»",
    );

    // an in-progress stage cannot be removed or replaced by a template
    const started = await createJob("کار شروع‌شده", operator.id);
    await svc.applyTemplateToJob(db, admin, started.jobId, { templateId: template.id });
    const startedDetail = (await svc.getJobProduction(db, started.jobId))!;
    const startedStage = startedDetail.stages[0].id;
    await svc.changeStageStatus(db, admin, startedStage, { status: "in_progress", note: "" });
    await expectAppError(svc.removeStage(db, admin, startedStage), "شروع‌شده یا تمام‌شده");
    await expectAppError(
      svc.applyTemplateToJob(db, admin, started.jobId, { templateId: template.id, replace: true }),
      "شروع یا تمام شده",
    );
    await expectAppError(
      svc.changeStageStatus(db, admin, startedStage, { status: "in_progress", note: "" }),
      "عوض نشده",
    );
    await svc.changeStageStatus(db, admin, startedStage, { status: "done", note: "" });
  });

  it("fills real times and suggests the next stage start from the real end", async () => {
    // stage 1: start → pause with a note → resume → done (all as the assignee operator)
    await svc.changeStageStatus(db, operator, stage1, { status: "in_progress", note: "" });
    let detail = (await svc.getJobProduction(db, jobC))!;
    let s1 = detail.stages.find((stage) => stage.id === stage1)!;
    expect(s1.status).toBe("in_progress");
    expect(s1.actualStart).toBeInstanceOf(Date);
    expect(s1.actualEnd).toBeNull();
    expect(s1.history[0]).toMatchObject({ fromStatus: "pending", toStatus: "in_progress", changedByName: "اپراتور تست" });
    const firstActualStart = s1.actualStart!.getTime();

    await svc.changeStageStatus(db, operator, stage1, { status: "paused", note: "منتظر کاغذ" });
    detail = (await svc.getJobProduction(db, jobC))!;
    s1 = detail.stages.find((stage) => stage.id === stage1)!;
    expect(s1.status).toBe("paused");
    expect(s1.note).toBe("منتظر کاغذ");
    expect(s1.history[0].summary).toContain("متوقف");
    expect(s1.history[0].summary).toContain("منتظر کاغذ");

    await svc.changeStageStatus(db, operator, stage1, { status: "in_progress", note: "" });
    detail = (await svc.getJobProduction(db, jobC))!;
    s1 = detail.stages.find((stage) => stage.id === stage1)!;
    expect(s1.actualStart!.getTime()).toBe(firstActualStart); // keeps the first real start

    const finished = await svc.changeStageStatus(db, operator, stage1, { status: "done", note: "" });
    expect(finished.stageStatus).toBe("done");
    expect(finished.nextSuggestion).not.toBeNull();
    detail = (await svc.getJobProduction(db, jobC))!;
    s1 = detail.stages.find((stage) => stage.id === stage1)!;
    const s2 = detail.stages.find((stage) => stage.id === stage2)!;
    const s3 = detail.stages.find((stage) => stage.id === stage3)!;

    expect(s1.actualEnd).toBeInstanceOf(Date);
    expect(s1.actualEnd!.getTime()).toBeGreaterThanOrEqual(s1.actualStart!.getTime());
    // the next stage starts at the real end of the finished stage and lasts its own estimate
    expect(finished.nextSuggestion).toMatchObject({ stageId: stage2, name: "سلفون" });
    expect(s2.plannedStart!.getTime()).toBe(s1.actualEnd!.getTime());
    expect(s2.plannedEnd!.getTime()).toBe(s1.actualEnd!.getTime() + 30 * 60_000);
    expect(s2.history[0].summary).toContain("پایان واقعی مرحله «چاپ دیجیتال»");
    // only the next stage is suggested; the one after it stays unplanned
    expect(s3.plannedStart).toBeNull();

    // reopening keeps the route editable and finishing again updates the suggestion
    await svc.changeStageStatus(db, operator, stage1, { status: "in_progress", note: "" });
    detail = (await svc.getJobProduction(db, jobC))!;
    s1 = detail.stages.find((stage) => stage.id === stage1)!;
    expect(s1.status).toBe("in_progress");
    expect(s1.actualEnd).toBeNull();
    const finishedAgain = await svc.changeStageStatus(db, operator, stage1, { status: "done", note: "انجام شد" });
    detail = (await svc.getJobProduction(db, jobC))!;
    s1 = detail.stages.find((stage) => stage.id === stage1)!;
    const s2b = detail.stages.find((stage) => stage.id === stage2)!;
    expect(finishedAgain.nextSuggestion?.plannedStart.getTime()).toBe(s1.actualEnd!.getTime());
    expect(s2b.plannedStart!.getTime()).toBe(s1.actualEnd!.getTime());

    // stage 2 (no assignee) is still waiting; the manager starts it now that stage 1 is done,
    // then finishes it → stage 3 gets planned
    await svc.changeStageStatus(db, admin, stage2, { status: "in_progress", note: "" });
    const finish2 = await svc.changeStageStatus(db, admin, stage2, { status: "done", note: "" });
    detail = (await svc.getJobProduction(db, jobC))!;
    const s2c = detail.stages.find((stage) => stage.id === stage2)!;
    const s3b = detail.stages.find((stage) => stage.id === stage3)!;
    expect(s2c.status).toBe("done");
    expect(finish2.nextSuggestion).toMatchObject({ stageId: stage3, name: "برش" });
    expect(s3b.plannedStart!.getTime()).toBe(s2c.actualEnd!.getTime());
    expect(s3b.plannedEnd!.getTime()).toBe(s2c.actualEnd!.getTime() + 30 * 60_000);

    // a late stage: put a pending stage of job B in the past and check the overdue flag
    const detailB = (await svc.getJobProduction(db, jobB))!;
    const pendingStage = detailB.stages.find((stage) => stage.status === "pending")!;
    expect(pendingStage.isOverdue).toBe(true); // planned 2026-12-25, "now" is later
  });
});

// ---------- duration from quantity and station work log ----------

describe("duration from quantity and station work log", () => {
  it("calculates the estimate from the setup time and the speed per 1000 units", () => {
    expect(estimateStageDuration(20, 40, 1000)).toBe(60);
    expect(estimateStageDuration(20, 40, 2500)).toBe(120); // 20 + ceil(2.5 × 40)
    expect(estimateStageDuration(20, 40, 500)).toBe(40); // 20 + 20
    expect(estimateStageDuration(10, 20, 0)).toBe(10);
    expect(estimateStageDuration(0, 1, 100)).toBe(5); // minimum 5 minutes
    expect(estimateStageDuration(0, 100, 1_000_000)).toBe(7 * 24 * 60); // clamped to 7 days
  });

  it("sizes job stages from the job quantity when a template is applied", async () => {
    const created = await createJob("کارت تیراژ ۲۵۰۰", operator.id, "2500");
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, created.jobId, { templateId: template.id });
    let detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.jobQuantity).toBe(2500);
    expect(
      detail.stages.map((stage) => [stage.name, stage.setupMinutes, stage.minutesPer1000, stage.durationMinutes]),
    ).toEqual([
      ["چاپ دیجیتال", 20, 40, 120],
      ["سلفون", 10, 20, 60],
      ["برش", 10, 20, 60],
    ]);
    expect(detail.stages[0].history[0].summary).toContain("از روی تیراژ ۲۵۰۰");
    expect(detail.stages[0].history[0].summary).toContain("۱۲۰ دقیقه");

    // the manager can overwrite the estimated duration by hand and fill paper and ink code
    await svc.updateStage(db, admin, detail.stages[0].id, {
      name: "چاپ دیجیتال",
      stationId: stationDigital,
      assigneeId: operator.id,
      durationMinutes: "۹۰",
      setupMinutes: "20",
      minutesPer1000: "40",
      plannedStart: "",
      plannedEnd: "",
      note: "",
      paper: "گلاسه ۳۰۰",
      inkCode: "CMYK",
    });
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages[0]).toMatchObject({
      durationMinutes: 90,
      setupMinutes: 20,
      minutesPer1000: 40,
      paper: "گلاسه ۳۰۰",
      inkCode: "CMYK",
    });
  });

  it("records printed quantity, waste and real hours by the station for the job", async () => {
    const created = await createJob("بروشور ایستگاه", operator.id, "2000");
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, created.jobId, { templateId: template.id });
    let detail = (await svc.getJobProduction(db, created.jobId))!;
    const s1 = detail.stages[0];
    const s2 = detail.stages[1];
    const s3 = detail.stages[2];
    expect(detail.stages.map((stage) => stage.durationMinutes)).toEqual([100, 50, 50]); // 2000 units
    await svc.updateStage(db, admin, s1.id, {
      name: s1.name,
      stationId: stationDigital,
      assigneeId: operator.id,
      durationMinutes: String(s1.durationMinutes),
      setupMinutes: "20",
      minutesPer1000: "40",
      plannedStart: "",
      plannedEnd: "",
      note: "",
    });

    // start with a given real start and printed quantity (Persian digits)
    await svc.changeStageStatus(db, operator, s1.id, {
      status: "in_progress",
      note: "",
      actualStart: "2026-12-20T08:00",
      actualEnd: "",
      printedQuantity: "۲۰۰۰",
      wasteQuantity: "",
    });
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages[0]).toMatchObject({
      status: "in_progress",
      printedQuantity: 2000,
      wasteQuantity: null,
      actualMinutes: null,
    });
    expect(detail.stages[0].actualStart?.toISOString()).toBe("2026-12-20T04:30:00.000Z");

    // finishing: real end, work minutes, waste and the next stage start from the real end
    const finished = await svc.changeStageStatus(db, operator, s1.id, {
      status: "done",
      note: "انجام شد",
      actualStart: "",
      actualEnd: "2026-12-20T10:15",
      printedQuantity: "۱۹۵۰",
      wasteQuantity: "۵۰",
    });
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages[0]).toMatchObject({
      status: "done",
      printedQuantity: 1950,
      wasteQuantity: 50,
      actualMinutes: 135,
    });
    expect(detail.stages[0].actualEnd?.toISOString()).toBe("2026-12-20T06:45:00.000Z");
    expect(detail.stages[0].history[0].summary).toContain("تعداد ضایعات: ۵۰");
    expect(finished.nextSuggestion?.plannedStart.getTime()).toBe(detail.stages[0].actualEnd!.getTime());
    expect(detail.stages[1].plannedStart!.getTime()).toBe(detail.stages[0].actualEnd!.getTime());

    // saving only the work log (same status) does not change the status
    await svc.changeStageStatus(db, operator, s1.id, {
      status: "done",
      note: "",
      printedQuantity: "۱۹۸۰",
      wasteQuantity: "50",
    });
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages[0]).toMatchObject({ status: "done", printedQuantity: 1980, wasteQuantity: 50 });
    expect(detail.stages[0].history[0].summary).toContain("اطلاعات کار ثبت شد");
    await expectAppError(
      svc.changeStageStatus(db, operator, s1.id, {
        status: "done",
        note: "",
        printedQuantity: "1980",
        wasteQuantity: "50",
      }),
      "عوض نشده",
    );

    // the next stage belongs to the operator: work-log validation and real-time order
    await svc.updateStage(db, admin, s2.id, {
      name: s2.name,
      stationId: s2.stationId,
      assigneeId: operator.id,
      durationMinutes: String(s2.durationMinutes),
      setupMinutes: "10",
      minutesPer1000: "20",
      plannedStart: "",
      plannedEnd: "",
      note: "",
    });
    await expectAppError(
      svc.changeStageStatus(db, operator, s2.id, { status: "in_progress", note: "", printedQuantity: "-5" }),
      "تعداد تولید",
    );
    await expectAppError(
      svc.changeStageStatus(db, operator, s2.id, { status: "in_progress", note: "", wasteQuantity: "abc" }),
      "تعداد ضایعات",
    );
    await svc.changeStageStatus(db, operator, s2.id, {
      status: "in_progress",
      note: "",
      actualStart: "2026-12-20T12:00",
      actualEnd: "",
      printedQuantity: "",
      wasteQuantity: "",
    });
    await expectAppError(
      svc.changeStageStatus(db, operator, s2.id, {
        status: "done",
        note: "",
        actualStart: "",
        actualEnd: "2026-12-20T11:00",
        printedQuantity: "",
        wasteQuantity: "",
      }),
      "بعد از زمان شروع واقعی",
    );

    // clean up: finish the second stage and remove the pending third one
    await svc.changeStageStatus(db, operator, s2.id, {
      status: "done",
      note: "",
      actualStart: "",
      actualEnd: "2026-12-20T13:00",
      printedQuantity: "2000",
      wasteQuantity: "0",
    });
    await svc.removeStage(db, admin, s3.id);
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages.map((stage) => stage.status)).toEqual(["done", "done"]);
  });

  it("keeps the stage order of the manager-defined route for everyone", async () => {
    const created = await createJob("ترتیب مراحل کار", operator.id, "1000");
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, created.jobId, { templateId: template.id });
    let detail = (await svc.getJobProduction(db, created.jobId))!;
    const [s1, s2, s3] = detail.stages;
    // the manager assigns every stage of the route to the operator
    for (const stage of detail.stages) {
      await svc.updateStage(db, admin, stage.id, {
        name: stage.name,
        stationId: stage.stationId,
        assigneeId: operator.id,
        durationMinutes: String(stage.durationMinutes),
        setupMinutes: String(stage.setupMinutes),
        minutesPer1000: String(stage.minutesPer1000),
        plannedStart: "",
        plannedEnd: "",
        note: "",
      });
    }

    // the operator cannot skip ahead: the later stage waits for the earlier ones
    await expectAppError(
      svc.changeStageStatus(db, operator, s2.id, { status: "in_progress", note: "" }),
      "اول مرحله‌ی «چاپ دیجیتال»",
    );
    await expectAppError(
      svc.changeStageStatus(db, operator, s3.id, { status: "in_progress", note: "" }),
      "اول مرحله‌ی «چاپ دیجیتال»",
    );
    // a pending stage of the operator takes no work log before it starts
    await expectAppError(
      svc.changeStageStatus(db, operator, s1.id, {
        status: "pending",
        note: "",
        printedQuantity: "100",
      }),
      "هنوز شروع نشده",
    );

    // stage 1 in progress: stage 2 is still blocked until stage 1 is done
    await svc.changeStageStatus(db, operator, s1.id, { status: "in_progress", note: "" });
    await expectAppError(
      svc.changeStageStatus(db, operator, s2.id, { status: "in_progress", note: "" }),
      "اول مرحله‌ی «چاپ دیجیتال»",
    );
    await svc.changeStageStatus(db, operator, s1.id, { status: "done", note: "" });
    await svc.changeStageStatus(db, operator, s2.id, { status: "in_progress", note: "" });

    // the manager follows the same order too: stage 3 cannot start while stage 2 is running
    await expectAppError(
      svc.changeStageStatus(db, admin, s3.id, { status: "in_progress", note: "" }),
      "اول مرحله‌ی «سلفون»",
    );

    // the operator records the work log of the own stage while it is in progress
    await svc.changeStageStatus(db, operator, s2.id, {
      status: "in_progress",
      note: "",
      printedQuantity: "۹۸۰",
      wasteQuantity: "20",
    });
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages.map((stage) => stage.status)).toEqual(["done", "in_progress", "pending"]);
    expect(detail.stages[1]).toMatchObject({ printedQuantity: 980, wasteQuantity: 20 });

    // close the work so no running stage is left for the day-view tests
    await svc.changeStageStatus(db, admin, s2.id, { status: "done", note: "" });
    await svc.changeStageStatus(db, admin, s3.id, { status: "in_progress", note: "" });
    await svc.changeStageStatus(db, admin, s3.id, { status: "done", note: "" });
    detail = (await svc.getJobProduction(db, created.jobId))!;
    expect(detail.stages.map((stage) => stage.status)).toEqual(["done", "done", "done"]);
  });
});

// ---------- auto-scheduling ----------

describe("auto-scheduling", () => {
  let jobDOrder: string;
  let jobIdD = "";
  let stageIds: string[] = [];

  it("packs remaining stages back to back and warns about other jobs", async () => {
    const created = await createJob("کاتالوگ ۸ صفحه");
    jobIdD = created.jobId;
    jobDOrder = created.orderId;
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;

    await expectAppError(svc.autoScheduleJob(db, admin, jobIdD), "هنوز مرحله‌ای ندارد");
    await svc.applyTemplateToJob(db, admin, jobIdD, { templateId: template.id });
    const detail = (await svc.getJobProduction(db, jobIdD))!;
    stageIds = detail.stages.map((stage) => stage.id);

    const startAt = new Date("2026-12-26T06:00:00Z"); // 09:30 Tehran
    await expectAppError(svc.autoScheduleJob(db, operator, jobIdD, { startAt }), "دسترسی ندارید");

    const first = await svc.autoScheduleJob(db, admin, jobIdD, { startAt });
    expect(first).toMatchObject({ scheduledCount: 3, changedCount: 3 });
    expect(first.firstStart.toISOString()).toBe("2026-12-26T06:00:00.000Z");
    expect(first.lastEnd.toISOString()).toBe("2026-12-26T08:00:00.000Z");
    expect(first.conflicts).toEqual([]);

    let after = (await svc.getJobProduction(db, jobIdD))!;
    expect(after.stages.map((stage) => [stage.plannedStart!.toISOString(), stage.plannedEnd!.toISOString()])).toEqual([
      ["2026-12-26T06:00:00.000Z", "2026-12-26T07:00:00.000Z"],
      ["2026-12-26T07:00:00.000Z", "2026-12-26T07:30:00.000Z"],
      ["2026-12-26T07:30:00.000Z", "2026-12-26T08:00:00.000Z"],
    ]);
    expect(after.stages[0].history[0].summary).toContain("زمان‌بندی خودکار");
    expect(after.stages[0].history[0].summary).toContain("۰۹:۳۰");

    // running it again with the same start changes nothing
    const second = await svc.autoScheduleJob(db, admin, jobIdD, { startAt });
    expect(second).toMatchObject({ scheduledCount: 3, changedCount: 0 });

    // finish the first stage: the remaining stages are packed from the real end (rounded to 5 minutes)
    await svc.changeStageStatus(db, admin, stageIds[0], { status: "in_progress", note: "" });
    await svc.changeStageStatus(db, admin, stageIds[0], { status: "done", note: "" });
    after = (await svc.getJobProduction(db, jobIdD))!;
    const doneStage = after.stages[0];
    expect(doneStage.actualEnd).toBeInstanceOf(Date);

    const third = await svc.autoScheduleJob(db, admin, jobIdD);
    expect(third.scheduledCount).toBe(2);
    after = (await svc.getJobProduction(db, jobIdD))!;
    const expectedStart = roundUpToStep(doneStage.actualEnd!, 5);
    expect(after.stages[0].plannedStart!.toISOString()).toBe("2026-12-26T06:00:00.000Z"); // done stage untouched
    expect(after.stages[1].plannedStart!.getTime()).toBe(expectedStart.getTime());
    expect(after.stages[2].plannedStart!.getTime()).toBe(after.stages[1].plannedEnd!.getTime());
    expect(after.stages[1].plannedEnd!.getTime()).toBe(expectedStart.getTime() + 30 * 60_000);

    // another job on the same station at the same time → conflict in the auto-schedule result
    const other = await createJob("پوستر A2");
    await svc.applyTemplateToJob(db, admin, other.jobId, { templateId: template.id });
    const otherDetail = (await svc.getJobProduction(db, other.jobId))!;
    await svc.updateStage(db, admin, otherDetail.stages[1].id, {
      name: "سلفون",
      stationId: stationLamination,
      assigneeId: "",
      durationMinutes: "30",
      plannedStart: "2026-12-26T09:30", // 06:00Z–06:30Z
      plannedEnd: "",
      note: "",
    });
    const earlierStart = new Date("2026-12-26T06:00:00Z");
    const conflicting = await svc.autoScheduleJob(db, admin, jobIdD, { startAt: earlierStart });
    expect(conflicting.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(conflicting.conflicts[0]).toMatchObject({ stageName: "سلفون", orderNumber: otherDetail.orderNumber });
    expect(svc.buildConflictWarning(conflicting.conflicts)).toContain("هشدار تضاد");
    // other job has no planned conflict: it was never on 06:00–06:30 before
    expect(otherDetail.orderNumber).not.toBe(after.orderNumber);
    expect(jobDOrder).toBe(after.orderId);

    // finish everything → nothing left to schedule
    await svc.changeStageStatus(db, admin, stageIds[1], { status: "in_progress", note: "" });
    await svc.changeStageStatus(db, admin, stageIds[1], { status: "done", note: "" });
    await svc.changeStageStatus(db, admin, stageIds[2], { status: "in_progress", note: "" });
    await svc.changeStageStatus(db, admin, stageIds[2], { status: "done", note: "" });
    await expectAppError(svc.autoScheduleJob(db, admin, jobIdD), "تمام شده‌اند");
  });
});

// ---------- daily view, weekly view, my stages, stats ----------

describe("daily schedule, weekly view, my stages and dashboard stats", () => {
  const NOW = new Date("2026-12-30T12:00:00Z"); // 2026-12-30 15:30 Tehran
  let jobF: string;
  let jobFOrder: string;
  let jobFStageA = "";
  let jobFStageB = "";
  let jobG: string;
  let jobGOrder = "";
  let jobH: string;
  let jobHStage1 = "";
  let jobHStage2 = "";

  it("prepares stages on 2026-12-29, 30 and 31", async () => {
    // earlier tests schedule some stages from the real clock ("now"); move those
    // stages to a fixed day so the daily and weekly views stay deterministic.
    await db
      .update(jobStages)
      .set({
        plannedStart: new Date("2026-12-24T08:00:00Z"),
        plannedEnd: new Date("2026-12-24T08:30:00Z"),
      })
      .where(gt(jobStages.plannedStart, new Date("2026-12-26T12:00:00Z")));
    const f = await createJob("سربرگ رنگی");
    jobF = f.jobId;
    jobFOrder = f.orderId;
    await svc.applyTemplateToJob(db, admin, jobF, {
      templateId: (await svc.listTemplates(db)).find((item) => item.name === "افست + صحافی")!.id,
    });
    const fDetail = (await svc.getJobProduction(db, jobF))!;
    jobFStageA = fDetail.stages[0].id;
    jobFStageB = fDetail.stages[1].id;
    await svc.updateStage(db, admin, jobFStageA, {
      name: "صحافی",
      stationId: stationBinding,
      assigneeId: operator.id,
      durationMinutes: "60",
      plannedStart: "2026-12-29T10:00", // 06:30Z–07:30Z
      plannedEnd: "",
      note: "",
    });
    await svc.updateStage(db, admin, jobFStageB, {
      name: "دایکات",
      stationId: stationDiecut,
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "2026-12-29T11:00", // 07:30Z–08:30Z
      plannedEnd: "",
      note: "",
    });

    const g = await createJob("جعبه هدیه");
    jobG = g.jobId;
    jobGOrder = g.orderId;
    await svc.applyTemplateToJob(db, admin, jobG, {
      templateId: (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!.id,
    });
    const gDetail = (await svc.getJobProduction(db, jobG))!;
    // overlaps job F's die-cut stage on the same station at 11:30–12:00 Tehran
    await svc.updateStage(db, admin, gDetail.stages[0].id, {
      name: "دایکات جعبه",
      stationId: stationDiecut,
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "2026-12-29T11:30", // 08:00Z–09:00Z
      plannedEnd: "",
      note: "",
    });
    await svc.updateStage(db, admin, gDetail.stages[1].id, {
      name: "سلفون جعبه",
      stationId: stationLamination,
      assigneeId: "",
      durationMinutes: "60",
      plannedStart: "2026-12-29T13:00", // 09:30Z–10:30Z
      plannedEnd: "",
      note: "",
    });
    await svc.removeStage(db, admin, gDetail.stages[2].id);

    const h = await createJob("کارت تبریک");
    jobH = h.jobId;
    await svc.applyTemplateToJob(db, admin, jobH, {
      templateId: (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!.id,
    });
    const hDetail = (await svc.getJobProduction(db, jobH))!;
    jobHStage1 = hDetail.stages[0].id;
    jobHStage2 = hDetail.stages[1].id;
    await svc.updateStage(db, admin, jobHStage1, {
      name: "چاپ کارت",
      stationId: stationDigital,
      assigneeId: operator.id,
      durationMinutes: "60",
      plannedStart: "2026-12-30T17:00", // 13:30Z–14:30Z, still in the future at NOW
      plannedEnd: "",
      note: "",
    });
    await svc.updateStage(db, admin, jobHStage2, {
      name: "سلفون کارت",
      stationId: stationLamination,
      assigneeId: operator.id,
      durationMinutes: "60",
      plannedStart: "2026-12-31T09:00", // 05:30Z–06:30Z tomorrow
      plannedEnd: "",
      note: "",
    });
    await svc.removeStage(db, admin, hDetail.stages[2].id);
  });

  it("shows the daily schedule per station with overdue and conflict marks", async () => {
    const day = await svc.getDailySchedule(db, "2026-12-29", NOW);
    expect(day.date).toBe("2026-12-29");
    expect(day.totalStages).toBe(4);
    expect(day.overdueCount).toBe(4);

    const binding = day.groups.find((group) => group.stationName === "صحافی")!;
    expect(binding.isActive).toBe(true);
    expect(binding.stages).toHaveLength(1);
    expect(binding.stages[0]).toMatchObject({
      name: "صحافی",
      jobId: jobF,
      orderId: jobFOrder,
      jobDescription: "سربرگ رنگی",
      customerName: "مشتری تولید",
      assigneeName: "اپراتور تست",
      status: "pending",
      isOverdue: true,
      conflictIds: [],
    });
    expect(binding.stages[0].orderNumber).toMatch(/^OR-/);
    expect(binding.stages[0].plannedStart?.toISOString()).toBe("2026-12-29T06:30:00.000Z");

    const diecut = day.groups.find((group) => group.stationName === "دایکات")!;
    expect(diecut.stages.map((stage) => stage.name)).toEqual(["دایکات", "دایکات جعبه"]); // ordered by planned start
    expect(diecut.stages[0].conflictIds).toEqual([diecut.stages[1].id]);
    expect(diecut.stages[1].conflictIds).toEqual([diecut.stages[0].id]);
    expect(diecut.conflictPairs).toEqual([{ aId: diecut.stages[0].id, bId: diecut.stages[1].id }]);

    const lamination = day.groups.find((group) => group.stationName === "سلفون")!;
    expect(lamination.stages).toHaveLength(1);
    expect(lamination.stages[0]).toMatchObject({ name: "سلفون جعبه", jobId: jobG, isOverdue: true });
    expect(lamination.conflictPairs).toEqual([]);

    // stations without work on that day show an empty list
    const cutting = day.groups.find((group) => group.stationName === "برش")!;
    expect(cutting.stages).toEqual([]);

    // other days have no stages (a day before anything is planned)
    const empty = await svc.getDailySchedule(db, "2026-12-28", NOW);
    expect(empty.totalStages).toBe(0);
    expect(empty.overdueCount).toBe(0);
    // an invalid date falls back to today (Tehran)
    const fallback = await svc.getDailySchedule(db, "not-a-date", NOW);
    expect(fallback.date).toBe("2026-12-30");
    // the day view of the 30th has only the future card stage
    const today = await svc.getDailySchedule(db, "2026-12-30", NOW);
    expect(today.totalStages).toBe(1);
    expect(today.overdueCount).toBe(0);
    expect(today.groups.find((group) => group.stationId === stationDigital)!.stages[0]).toMatchObject({
      jobId: jobH,
      name: "چاپ کارت",
      isOverdue: false,
    });
  });

  it("summarises a week day by day", async () => {
    const week = await svc.getWeekSchedule(db, "2026-12-28", NOW);
    expect(week.startDate).toBe("2026-12-28");
    expect(week.days).toHaveLength(7);
    expect(week.days.map((day) => day.date)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
    expect(week.days[0]).toMatchObject({ stageCount: 0, overdueCount: 0, stations: [] });
    expect(week.days[0].weekday).toBeTruthy();
    expect(week.days[1]).toMatchObject({ stageCount: 4, overdueCount: 4 });
    expect(week.days[1].stations).toHaveLength(3);
    expect(week.days[1].stations).toEqual(
      expect.arrayContaining([
        { stationName: "دایکات", count: 2 },
        { stationName: "سلفون", count: 1 },
        { stationName: "صحافی", count: 1 },
      ]),
    );
    expect(week.days[2]).toMatchObject({ stageCount: 1, overdueCount: 0 });
    expect(week.days[3]).toMatchObject({ stageCount: 1, overdueCount: 0 });
    expect(week.days[4].stageCount).toBe(0);

    const fallback = await svc.getWeekSchedule(db, "", NOW);
    expect(fallback.startDate).toBe("2026-12-30");
  });

  it("lists my stages for overdue, today and tomorrow", async () => {
    const mine = await svc.listMyStages(db, operator.id, NOW);
    expect(mine.overdue.map((stage) => stage.jobId)).toContain(jobF);
    expect(mine.overdue.find((stage) => stage.jobId === jobF)).toMatchObject({
      name: "صحافی",
      stationName: "صحافی",
      isOverdue: true,
      assigneeName: "اپراتور تست",
      jobDescription: "سربرگ رنگی",
    });
    expect(mine.overdue.every((stage) => stage.isOverdue)).toBe(true);

    expect(mine.today.map((stage) => stage.id)).toEqual([jobHStage1]);
    expect(mine.today[0]).toMatchObject({
      jobId: jobH,
      name: "چاپ کارت",
      stationName: "چاپ دیجیتال",
      isOverdue: false,
      status: "pending",
    });
    expect(mine.today[0].plannedStart?.toISOString()).toBe("2026-12-30T13:30:00.000Z");

    expect(mine.tomorrow.map((stage) => stage.id)).toEqual([jobHStage2]);
    expect(mine.tomorrow[0]).toMatchObject({ name: "سلفون کارت", stationName: "سلفون", isOverdue: false });

    // a user without assigned stages sees empty lists
    const none = await svc.listMyStages(db, manager.id, NOW);
    expect(none).toEqual({ today: [], tomorrow: [], overdue: [] });
  });

  it("counts today's stages, overdue stages and running jobs for the dashboard", async () => {
    // the first stage of job F (planned on the 29th) is running → one job "in progress"
    await svc.changeStageStatus(db, admin, jobFStageA, { status: "in_progress", note: "" });

    const stats = await svc.getProductionStats(db, new Date("2026-12-29T10:00:00Z")); // 13:30 Tehran
    expect(stats.todayStages).toBe(4);
    expect(stats.overdueStages).toBeGreaterThanOrEqual(4); // F (2 stages), G (2 stages) and older unplanned work
    expect(stats.overdueStages).toBeLessThan(20);
    expect(stats.activeJobs).toBe(1);

    // job G's stage at 13:00–14:00 is not overdue at 13:30, the die-cut stage at 11:30–12:30 is
    const day = await svc.getDailySchedule(db, "2026-12-29", new Date("2026-12-29T10:00:00Z"));
    expect(day.overdueCount).toBe(3);
    expect(day.groups.find((group) => group.stationName === "سلفون")!.stages[0].isOverdue).toBe(false);
    expect(day.groups.find((group) => group.stationId === stationDiecut)!.stages).toHaveLength(2);
    void jobGOrder;

    // close the running stage so later tests do not see it as still running
    await svc.changeStageStatus(db, admin, jobFStageA, { status: "done", note: "" });
    expect((await svc.getProductionStats(db, new Date("2026-12-29T10:00:00Z"))).activeJobs).toBe(0);
  });
});

// ---------- closed jobs and orders ----------

describe("closed jobs and orders", () => {
  it("refuses route changes on cancelled orders and delivered jobs", async () => {
    const template = (await svc.listTemplates(db)).find((item) => item.name === "افست + صحافی")!;

    const cancelled = await createJob("سفارش لغوشده");
    await orderSvc.cancelOrder(db, admin, cancelled.orderId);
    await expectAppError(svc.applyTemplateToJob(db, admin, cancelled.jobId, { templateId: template.id }), "لغو شده است");

    const delivered = await createJob("سفارش تحویل‌شده");
    await svc.applyTemplateToJob(db, admin, delivered.jobId, { templateId: template.id });
    const detail = (await svc.getJobProduction(db, delivered.jobId))!;
    const stageId = detail.stages[0].id;
    await svc.changeStageStatus(db, admin, stageId, { status: "in_progress", note: "" });
    await svc.changeStageStatus(db, admin, stageId, { status: "done", note: "" });
    for (const status of ["ready_print", "printing", "ready_delivery", "delivered"]) {
      await orderSvc.changeJobStatus(db, admin, delivered.jobId, { status, note: "" });
    }
    const after = (await svc.getJobProduction(db, delivered.jobId))!;
    expect(after.isClosed).toBe(true);
    expect(after.jobStatus).toBe("delivered");
    await expectAppError(
      svc.addStage(db, admin, delivered.jobId, stageForm({ name: "مرحله اضافه", stationId: stationOffset })),
      "قابل تغییر نیست",
    );
    await expectAppError(svc.changeStageStatus(db, admin, stageId, { status: "done", note: "" }), "قابل تغییر نیست");
    await expectAppError(svc.autoScheduleJob(db, admin, delivered.jobId), "قابل تغییر نیست");
    await expectAppError(
      svc.updateStage(db, admin, stageId, stageForm({ name: "چاپ افست", stationId: stationOffset, plannedStart: "" })),
      "قابل تغییر نیست",
    );
    await expectAppError(svc.moveStage(db, admin, stageId, "down"), "قابل تغییر نیست");
    await expectAppError(svc.removeStage(db, admin, stageId), "قابل تغییر نیست");
  });
});

// ---------- weekly planning board and station entry page ----------

describe("weekly planning board and station entry page", () => {
  it("finds the Saturday of the Persian week", () => {
    expect(startOfWeekIso("2026-12-26")).toBe("2026-12-26"); // Saturday
    expect(startOfWeekIso("2026-12-27")).toBe("2026-12-26"); // Sunday
    expect(startOfWeekIso("2026-12-25")).toBe("2026-12-19"); // Friday → previous Saturday
    expect(startOfWeekIso("2027-01-01")).toBe("2026-12-26"); // Friday
  });

  it("puts every planned stage of the week on its day and lists unscheduled stages", async () => {
    const created = await createJob("کار برنامه هفته", operator.id, "1000");
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, created.jobId, { templateId: template.id });
    const detail = (await svc.getJobProduction(db, created.jobId))!;
    const [s1, s2, s3] = detail.stages;
    await svc.updateStage(db, admin, s1.id, {
      name: s1.name,
      stationId: stationDigital,
      assigneeId: operator.id,
      durationMinutes: "120",
      setupMinutes: "20",
      minutesPer1000: "40",
      plannedStart: "2027-01-04T09:00", // Monday 09:00–11:00 Tehran
      plannedEnd: "2027-01-04T11:00",
      note: "",
    });
    await svc.updateStage(db, admin, s2.id, {
      name: s2.name,
      stationId: stationLamination,
      assigneeId: operator.id,
      durationMinutes: "30",
      setupMinutes: "10",
      minutesPer1000: "20",
      plannedStart: "2027-01-05T10:00", // Tuesday 10:00–10:30 Tehran
      plannedEnd: "2027-01-05T10:30",
      note: "",
    });

    // 11:30 Tehran on Monday: the print stage is late, the lamination stage is tomorrow
    const week = await svc.getPlannerWeek(db, "2027-01-03", new Date("2027-01-04T08:00:00Z"));
    expect(week.startDate).toBe("2027-01-02"); // Saturday
    expect(week.endDate).toBe("2027-01-08");
    expect(week.days).toHaveLength(7);
    expect(week.days[2].stages.map((stage) => stage.orderNumber)).toEqual([detail.orderNumber]);
    expect(week.days[2].stages[0]).toMatchObject({
      name: "چاپ دیجیتال",
      stationName: "چاپ دیجیتال",
      assigneeName: "اپراتور تست",
      isOverdue: true,
    });
    expect(week.days[3].stages.map((stage) => stage.name)).toEqual(["سلفون"]);
    expect(week.days[0].stages).toEqual([]);
    expect(week.overdueCount).toBe(1);
    expect(week.totalStages).toBe(2);

    // the third stage has no planned time and is listed as unscheduled
    expect(week.unscheduled.find((stage) => stage.id === s3.id)).toMatchObject({
      jobId: created.jobId,
      orderNumber: detail.orderNumber,
      name: "برش",
      stationName: "برش",
    });
  });

  it("lists the open stages of the operator and marks stages waiting for earlier ones", async () => {
    const created = await createJob("کار ثبت تولید", operator.id, "1000");
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, created.jobId, { templateId: template.id });
    const detail = (await svc.getJobProduction(db, created.jobId))!;
    const [s1, s2] = detail.stages;
    for (const stage of detail.stages) {
      await svc.updateStage(db, admin, stage.id, {
        name: stage.name,
        stationId: stage.stationId,
        assigneeId: operator.id,
        durationMinutes: String(stage.durationMinutes),
        setupMinutes: String(stage.setupMinutes),
        minutesPer1000: String(stage.minutesPer1000),
        plannedStart: "2027-02-01T09:00",
        plannedEnd: "",
        note: "",
      });
    }

    const now = new Date("2027-02-01T05:30:00Z"); // 09:00 Tehran
    const before = await svc.listMyWorkStages(db, operator.id, now);
    const allBefore = [...before.overdue, ...before.today, ...before.tomorrow, ...before.later];
    expect(before.today.map((stage) => stage.id)).toContain(s1.id);
    expect(allBefore.find((stage) => stage.id === s1.id)).toMatchObject({
      blockedByPrevious: false,
      jobQuantity: 1000,
      stationName: "چاپ دیجیتال",
    });
    expect(allBefore.find((stage) => stage.id === s2.id)?.blockedByPrevious).toBe(true);

    // after the first stage is done, the second stage is no longer blocked
    await svc.changeStageStatus(db, operator, s1.id, { status: "in_progress", note: "" });
    await svc.changeStageStatus(db, operator, s1.id, { status: "done", note: "" });
    const after = await svc.listMyWorkStages(db, operator.id, new Date("2027-02-01T06:00:00Z"));
    const allAfter = [...after.overdue, ...after.today, ...after.tomorrow, ...after.later];
    expect(allAfter.find((stage) => stage.id === s1.id)).toBeUndefined(); // done stages leave the entry page
    expect(allAfter.find((stage) => stage.id === s2.id)).toMatchObject({
      blockedByPrevious: false,
      stationName: "سلفون",
      status: "pending",
    });
  });

  it("schedules every unscheduled stage on the week planner back to back", async () => {
    const now = new Date("2027-03-01T05:00:00Z"); // Monday 08:30 Tehran
    const first = await createJob("کار زمان‌بندی گروهی یک", operator.id, "1000");
    const second = await createJob("کار زمان‌بندی گروهی دو", operator.id, "1000");
    const template = (await svc.listTemplates(db)).find((item) => item.name === "چاپ دیجیتال + سلفون + برش")!;
    await svc.applyTemplateToJob(db, admin, first.jobId, { templateId: template.id });
    await svc.applyTemplateToJob(db, admin, second.jobId, { templateId: template.id });

    await expectAppError(svc.autoScheduleUnscheduledStages(db, operator, { now }), "دسترسی ندارید");

    const result = await svc.autoScheduleUnscheduledStages(db, admin, { now });
    expect(result.scheduledCount).toBeGreaterThanOrEqual(6);
    expect(result.jobCount).toBeGreaterThanOrEqual(2);
    expect(result.conflicts).toEqual([]);
    expect(result.firstStart).not.toBeNull();
    expect(result.lastEnd).not.toBeNull();
    expect(result.firstStart!.getTime()).toBeLessThan(result.lastEnd!.getTime());
    // nothing starts before the anchor (now rounded up to 5 minutes)
    expect(result.firstStart!.getTime()).toBeGreaterThanOrEqual(now.getTime());

    const jobs = [
      (await svc.getJobProduction(db, first.jobId))!,
      (await svc.getJobProduction(db, second.jobId))!,
    ];
    for (const job of jobs) {
      expect(job.stages).toHaveLength(3);
      for (const stage of job.stages) {
        expect(stage.plannedStart).not.toBeNull();
        expect(stage.plannedEnd).not.toBeNull();
      }
      // the stages of one job stay in route order
      for (let i = 1; i < job.stages.length; i += 1) {
        expect(job.stages[i].plannedStart!.getTime()).toBeGreaterThanOrEqual(
          job.stages[i - 1].plannedEnd!.getTime(),
        );
      }
    }
    // no overlap between the new stages of the two jobs on the same station
    const all = jobs.flatMap((job) => job.stages);
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        if (all[i].stationId !== all[j].stationId) continue;
        expect(
          rangesOverlap(
            all[i].plannedStart!,
            all[i].plannedEnd!,
            all[j].plannedStart!,
            all[j].plannedEnd!,
          ),
        ).toBe(false);
      }
    }

    // the week planner now shows them and the unscheduled list is empty
    const week = await svc.getPlannerWeek(db, "2027-03-01", now);
    expect(week.unscheduled).toEqual([]);
    const stageIds = week.days.flatMap((day) => day.stages.map((stage) => stage.id));
    expect(stageIds).toContain(all[0].id);
    expect(stageIds).toContain(all[all.length - 1].id);

    // a second run finds nothing left to schedule
    await expectAppError(svc.autoScheduleUnscheduledStages(db, admin, { now }), "بدون زمان‌بندی وجود ندارد");
  });
});


// ---------- paper estimate (pure) and automatic paper issue on stage start ----------

describe("paper estimate (pure)", () => {
  it("parses sizes, counts pieces per sheet and adds waste", async () => {
    const schedule = await import("./schedule");
    expect(schedule.parseSizeCm("70x100")).toEqual({ w: 70, h: 100 });
    expect(schedule.parseSizeCm("۷۰ در ۱۰۰")).toEqual({ w: 70, h: 100 });
    expect(schedule.parseSizeCm("A4")).toEqual({ w: 21, h: 29.7 });
    expect(schedule.parseSizeCm("")).toBeNull();
    expect(schedule.parseSizeCm("خیلی بزرگ")).toBeNull();
    expect(schedule.piecesPerSheet("70x100", "A4")).toBe(9);
    expect(schedule.piecesPerSheet("", "A4")).toBe(1);
    // 1000 تیراژ on A4 from 70x100 sheet: ceil(1000 / 9) = 112 sheets, +5% = 118.
    expect(
      schedule.estimatePaperSheets({ quantity: 1000, runSize: 1000, printSize: "A4", paperSize: "70x100" }),
    ).toBe(118);
    expect(schedule.estimatePaperSheets({ quantity: 1000 })).toBe(1050);
    expect(schedule.estimatePaperSheets({ quantity: 0 })).toBe(0);
  });
});

describe("automatic paper issue when a stage starts", () => {
  async function paperItem(name: string, tracked: boolean): Promise<string> {
    const categories = await catalogSvc.listCategories(db);
    const paper = categories.find((category) => category.kind === "paper")!;
    const item = await catalogSvc.createItem(db, { id: admin.id, fullName: admin.fullName }, {
      name,
      categoryId: paper.id,
      unit: "sheet",
      basePrice: "1200",
      trackInventory: tracked,
      minStock: tracked ? "10" : "",
      isActive: true,
    });
    return item.id;
  }

  it("issues the needed sheets once, records the link and stops the start on low stock", async () => {
    const itemId = await paperItem("کاغذ خودکار تولید", true);
    const untrackedId = await paperItem("کاغذ بدون انبار تولید", false);
    const warehouseId = (await inventorySvc.listWarehouses(db)).find((row) => row.name === "انبار اصلی")!.id;
    await inventorySvc.createTransaction(db, admin, {
      itemId,
      warehouseId,
      type: "in",
      quantity: "1500",
      countedQuantity: "",
      occurredOn: "2026-12-20",
      note: "موجودی اولیه تست مصرف کاغذ",
      orderId: "",
      jobId: "",
    });

    const job = await createJob("کار مصرف خودکار کاغذ", undefined, "1000");
    // A service item that is not tracked cannot be chosen as the stage paper.
    await expectAppError(
      svc.addStage(db, admin, job.jobId, stageForm({ name: "مرحله بدون انبار", paperItemId: untrackedId })),
      "انبارداری",
    );
    const created = await svc.addStage(db, admin, job.jobId, stageForm({ name: "چاپ کاغذ", paperItemId: itemId }));
    const stageId = created.stageId;

    const started = await svc.changeStageStatus(db, admin, stageId, { status: "in_progress", note: "" });
    // runSize 1000, no sizes known → 1 piece per sheet → 1000 + 5% = 1050 sheets.
    expect(started.paperConsumption).toMatchObject({ quantity: 1050, warehouseName: "انبار اصلی" });
    expect(await inventorySvc.getTotalStock(db, itemId)).toBe(1500 - 1050);
    const outRows = (await inventorySvc.listTransactions(db, { itemId, pageSize: 100 })).rows.filter(
      (row) => row.type === "out",
    );
    expect(outRows).toHaveLength(1);
    expect(outRows[0].quantity).toBe(-1050);
    expect(outRows[0].note).toContain("مرحله «چاپ کاغذ»");

    // Pause and start again: no second issue.
    await svc.changeStageStatus(db, admin, stageId, { status: "paused", note: "" });
    const restarted = await svc.changeStageStatus(db, admin, stageId, { status: "in_progress", note: "" });
    expect(restarted.paperConsumption).toBeNull();
    expect(await inventorySvc.getTotalStock(db, itemId)).toBe(1500 - 1050);
    await svc.changeStageStatus(db, admin, stageId, { status: "done", note: "" });

    // Too much consumption: the start fails and the stage stays pending.
    const big = await createJob("کار کاغذ کم", undefined, "5000");
    const bigStage = await svc.addStage(db, admin, big.jobId, stageForm({ name: "چاپ کم‌موجودی", paperItemId: itemId }));
    await expectAppError(
      svc.changeStageStatus(db, admin, bigStage.stageId, { status: "in_progress", note: "" }),
      "کافی نیست",
    );
    const production = await svc.getJobProduction(db, big.jobId);
    expect(production!.stages.find((row) => row.id === bigStage.stageId)!.status).toBe("pending");
    expect(await inventorySvc.getTotalStock(db, itemId)).toBe(1500 - 1050);
  });
});
