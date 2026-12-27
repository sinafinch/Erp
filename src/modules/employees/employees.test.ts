import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type DbHandle } from "@/db/client";
import { seed } from "@/db/seed";
import { addDaysIso, formatJalaliDate, jalaliMonthStart, todayIsoDate } from "@/lib/format";
import { AppError } from "@/modules/auth/errors";
import { ALL_PERMISSIONS, SYSTEM_ROLE_KEYS } from "@/modules/auth/permissions";
import { createUser, getRoleByKey, listUsers } from "@/modules/auth/service";
import {
  computeAttendanceMetrics,
  eachDate,
  formatMinutes,
  formatTimeDisplay,
  inclusiveDays,
  isNightShift,
  minutesToClock,
  normalizeTime,
  parseTimeToMinutes,
  shiftLengthMinutes,
  weekDates,
  weekStartOf,
  weekdayLabel,
  weekdayOf,
  type ShiftLike,
} from "./attendance";
import { attendanceSummaryCsv } from "./service";
import * as svc from "./service";
import type { EmployeeActor } from "./service";
import {
  detectPhotoType,
  leaveStatusLabel,
  leaveTypeLabel,
  parseWeekShiftEntries,
  validateAttendanceInput,
  validateEmployeeInput,
  validateLeaveDecision,
  validateLeaveInput,
  validatePhotoContent,
  validateShiftPatternInput,
  type EmployeeFormRaw,
} from "./validation";

let handle: DbHandle;
let db: Db;

let admin: EmployeeActor;
let manager: EmployeeActor;
let operator: EmployeeActor;
let viewer: EmployeeActor;
let recorder: EmployeeActor;
let noneActor: EmployeeActor;

const ADMIN_EMAIL = "admin@emp.test";
const MANAGER_EMAIL = "manager@emp.test";
const OPERATOR_EMAIL = "operator@emp.test";

let empA = ""; // مریم احمدی — linked to operator
let empB = ""; // رضا کریمی — linked to admin
let empC = ""; // inactive employee
let operatorUserId = "";
let adminUserId = "";
let stationId = "";

let shiftMorning = ""; // 08:00-16:00 break 30
let shiftEvening = ""; // 16:00-24:00 break 30
let shiftNight = ""; // 24:00-08:00 break 0

const WEEK1 = "2026-12-12"; // Saturday
const WEEK2 = "2026-12-19"; // next Saturday

async function expectAppError(promise: Promise<unknown>, messagePart?: string) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    if (messagePart) {
      const normalize = (text: string) => text.replace(/\u200c/g, "").replace(/\s+/g, " ").trim();
      expect(normalize((error as Error).message)).toContain(normalize(messagePart));
    }
    return;
  }
  throw new Error("Expected an AppError, but the call succeeded.");
}

function empRaw(overrides: Partial<EmployeeFormRaw> = {}): EmployeeFormRaw {
  return {
    firstName: "مریم",
    lastName: "احمدی",
    nationalId: "0012345678",
    birthDate: "1990-05-10",
    phone: "02133445566",
    mobile: "09121112233",
    email: "Maryam@Example.com",
    address: "تهران، خیابان آزادی",
    position: "اپراتور چاپ",
    department: "چاپ",
    stationId: "",
    hireDate: "2024-03-01",
    employmentType: "full_time",
    baseSalary: "15000000",
    bankAccount: "IR120170000000123456789012",
    isActive: true,
    notes: "کارمند نمونه",
    userId: "",
    ...overrides,
  };
}

beforeAll(async () => {
  handle = await createDb({ url: "", dataDir: "memory://" });
  db = handle.db;
  await handle.migrate(path.join(process.cwd(), "drizzle"));
  await seed(db, { adminName: "مدیر آزمایشی", adminEmail: ADMIN_EMAIL, adminPassword: "Admin@12345" });

  const adminUser = (await listUsers(db)).find((user) => user.email === ADMIN_EMAIL)!;
  adminUserId = adminUser.id;
  admin = { id: adminUser.id, fullName: adminUser.fullName, permissions: ALL_PERMISSIONS };

  const managerRole = (await getRoleByKey(db, SYSTEM_ROLE_KEYS.manager))!;
  const managerUser = await createUser(db, {
    fullName: "مدیر کارمندان تست",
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
  operatorUserId = operatorUser.id;
  operator = { id: operatorUser.id, fullName: operatorUser.fullName, permissions: operatorRole.permissions };

  viewer = { id: operator.id, fullName: operator.fullName, permissions: ["employees.view"] };
  recorder = {
    id: operator.id,
    fullName: "ثبت‌کننده حضور",
    permissions: ["employees.view", "attendance.record"],
  };
  noneActor = { id: operator.id, fullName: operator.fullName, permissions: ["dashboard.view"] };
});

afterAll(async () => {
  await handle.close();
});

// ---------- pure attendance helpers ----------

describe("attendance helpers", () => {
  it("knows the Persian week (Saturday first) and week start", () => {
    // 2026-12-12 is a Saturday.
    expect(weekdayOf("2026-12-12")).toBe(0);
    expect(weekdayLabel(0)).toBe("شنبه");
    expect(weekdayOf("2026-12-13")).toBe(1);
    expect(weekdayOf("2026-12-17")).toBe(5);
    expect(weekdayOf("2026-12-18")).toBe(6);
    expect(weekdayLabel(6)).toBe("جمعه");
    expect(weekStartOf("2026-12-12")).toBe("2026-12-12");
    expect(weekStartOf("2026-12-16")).toBe("2026-12-12");
    expect(weekStartOf("2026-12-18")).toBe("2026-12-12");
    expect(weekStartOf("2026-12-19")).toBe("2026-12-19");
    // 2026-01-02 is a Friday; its week starts on Saturday 2025-12-27.
    expect(weekdayOf("2026-01-02")).toBe(6);
    expect(weekStartOf("2026-01-02")).toBe("2025-12-27");

    const days = weekDates("2026-12-12");
    expect(days.map((day) => day.date)).toEqual([
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
    ]);
    expect(days.map((day) => day.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("handles dates, ranges and times", () => {
    expect(inclusiveDays("2026-12-15", "2026-12-16")).toBe(2);
    expect(inclusiveDays("2026-12-15", "2026-12-15")).toBe(1);
    expect(eachDate("2026-12-16", "2026-12-18")).toEqual(["2026-12-16", "2026-12-17", "2026-12-18"]);
    expect(eachDate("2026-12-16", "2026-12-16")).toHaveLength(1);

    expect(parseTimeToMinutes("08:00")).toBe(480);
    expect(parseTimeToMinutes("8:05")).toBe(485);
    expect(parseTimeToMinutes("24:00")).toBe(1440);
    expect(parseTimeToMinutes("24:01")).toBeNull();
    expect(parseTimeToMinutes("25:00")).toBeNull();
    expect(parseTimeToMinutes("08:60")).toBeNull();
    expect(parseTimeToMinutes("abc")).toBeNull();
    expect(parseTimeToMinutes("")).toBeNull();
    expect(normalizeTime("8:05")).toBe("08:05");
    expect(normalizeTime("24:00")).toBe("24:00");
    expect(normalizeTime("7:5")).toBeNull();

    expect(formatTimeDisplay("8:05")).toBe("۰۸:۰۵");
    expect(formatTimeDisplay(null)).toBe("—");
    expect(formatMinutes(0)).toBe("۰ دقیقه");
    expect(formatMinutes(45)).toBe("۴۵ دقیقه");
    expect(formatMinutes(120)).toBe("۲ ساعت");
    expect(formatMinutes(135)).toBe("۲ ساعت و ۱۵ دقیقه");
    expect(minutesToClock(480)).toBe("08:00");
    expect(minutesToClock(1420)).toBe("23:40");
  });

  it("measures shift length and finds night shifts", () => {
    expect(shiftLengthMinutes({ startTime: "08:00", endTime: "16:00" })).toBe(480);
    expect(shiftLengthMinutes({ startTime: "16:00", endTime: "24:00" })).toBe(480);
    expect(shiftLengthMinutes({ startTime: "24:00", endTime: "08:00" })).toBe(480);
    expect(shiftLengthMinutes({ startTime: "22:00", endTime: "06:00" })).toBe(480);
    expect(isNightShift({ startTime: "08:00", endTime: "16:00" })).toBe(false);
    expect(isNightShift({ startTime: "16:00", endTime: "24:00" })).toBe(false);
    expect(isNightShift({ startTime: "24:00", endTime: "08:00" })).toBe(true);
    expect(isNightShift({ startTime: "22:00", endTime: "06:00" })).toBe(true);
  });

  it("computes late and overtime minutes from the shift", () => {
    const day: ShiftLike = { startTime: "08:00", endTime: "16:00", breakMinutes: 30 };

    // Arrives 10 minutes late, leaves 20 minutes late.
    expect(computeAttendanceMetrics(day, { status: "present", checkIn: "08:10", checkOut: "16:20" })).toEqual({
      lateMinutes: 10,
      overtimeMinutes: 20,
      workedMinutes: 460,
    });
    // Arrives early: no late; leaves early: no overtime.
    expect(computeAttendanceMetrics(day, { status: "present", checkIn: "07:50", checkOut: "15:50" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 450,
    });
    // On time and full day: break is taken out of the worked minutes.
    expect(computeAttendanceMetrics(day, { status: "present", checkIn: "08:00", checkOut: "16:00" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 450,
    });
    // Present without times: zero.
    expect(computeAttendanceMetrics(day, { status: "present", checkIn: null, checkOut: null })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 0,
    });
    // Only check-in: late is counted, overtime and work are zero.
    expect(computeAttendanceMetrics(day, { status: "present", checkIn: "08:25", checkOut: null })).toEqual({
      lateMinutes: 25,
      overtimeMinutes: 0,
      workedMinutes: 0,
    });
  });

  it("handles night shifts that cross midnight", () => {
    const night: ShiftLike = { startTime: "24:00", endTime: "08:00", breakMinutes: 0 };
    // Check-in at 00:05 (next calendar day) = 5 minutes late; check-out at 08:15 = 15 minutes overtime.
    expect(computeAttendanceMetrics(night, { status: "present", checkIn: "00:05", checkOut: "08:15" })).toEqual({
      lateMinutes: 5,
      overtimeMinutes: 15,
      workedMinutes: 490,
    });
    // Check-in at 23:55 (before the shift) is on time; check-out at 08:00 is not overtime.
    expect(computeAttendanceMetrics(night, { status: "present", checkIn: "23:55", checkOut: "08:00" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 485,
    });
    // Check-out at 07:50 is still after midnight and before the shift end: no overtime.
    expect(computeAttendanceMetrics(night, { status: "present", checkIn: "00:00", checkOut: "07:50" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 470,
    });

    // 22:00-06:00 night shift with a 20 minute break.
    const night2: ShiftLike = { startTime: "22:00", endTime: "06:00", breakMinutes: 20 };
    expect(computeAttendanceMetrics(night2, { status: "present", checkIn: "22:10", checkOut: "06:30" })).toEqual({
      lateMinutes: 10,
      overtimeMinutes: 30,
      workedMinutes: 480,
    });
    expect(computeAttendanceMetrics(night2, { status: "present", checkIn: "21:55", checkOut: "05:50" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 455,
    });
  });

  it("gives zero late and overtime without a shift or with a non-present status", () => {
    // Without a shift only the worked minutes are counted from the times.
    expect(computeAttendanceMetrics(null, { status: "present", checkIn: "09:00", checkOut: "17:00" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 480,
    });
    expect(computeAttendanceMetrics(null, { status: "present", checkIn: "08:10", checkOut: "16:20" })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 490,
    });
    expect(computeAttendanceMetrics(null, { status: "present", checkIn: null, checkOut: null })).toEqual({
      lateMinutes: 0,
      overtimeMinutes: 0,
      workedMinutes: 0,
    });

    const day: ShiftLike = { startTime: "08:00", endTime: "16:00", breakMinutes: 0 };
    for (const status of ["leave", "absent", "off", "mission"]) {
      expect(computeAttendanceMetrics(day, { status, checkIn: "09:00", checkOut: "18:00" })).toEqual({
        lateMinutes: 0,
        overtimeMinutes: 0,
        workedMinutes: 0,
      });
    }
  });
});

// ---------- validation ----------

describe("validation", () => {
  const TODAY = "2026-12-12";

  it("validates employee input", () => {
    const data = validateEmployeeInput(empRaw(), TODAY);
    expect(data).toMatchObject({
      firstName: "مریم",
      lastName: "احمدی",
      nationalId: "0012345678",
      mobile: "09121112233",
      email: "maryam@example.com",
      position: "اپراتور چاپ",
      department: "چاپ",
      hireDate: "2024-03-01",
      employmentType: "full_time",
      baseSalary: 15000000,
      bankAccount: "IR120170000000123456789012",
      isActive: true,
      userId: null,
      stationId: null,
    });
    // Empty optional fields become null; empty hire date is today.
    const minimal = validateEmployeeInput(
      { firstName: "علی", lastName: "رضایی", position: "کارگر", employmentType: "contract", hireDate: "" },
      TODAY,
    );
    expect(minimal.baseSalary).toBeNull();
    expect(minimal.bankAccount).toBeNull();
    expect(minimal.birthDate).toBeNull();
    expect(minimal.hireDate).toBe(TODAY);
    expect(minimal.isActive).toBe(true);
    // Bank account with digits only is allowed.
    expect(validateEmployeeInput(empRaw({ bankAccount: "1234567890" }), TODAY).bankAccount).toBe("1234567890");

    expect(() => validateEmployeeInput(empRaw({ firstName: "" }), TODAY)).toThrow("نام را وارد کنید");
    expect(() => validateEmployeeInput(empRaw({ lastName: "  " }), TODAY)).toThrow("نام خانوادگی");
    expect(() => validateEmployeeInput(empRaw({ nationalId: "12345" }), TODAY)).toThrow("کد ملی");
    expect(() => validateEmployeeInput(empRaw({ mobile: "0912" }), TODAY)).toThrow("موبایل");
    expect(() => validateEmployeeInput(empRaw({ email: "bad" }), TODAY)).toThrow("ایمیل");
    expect(() => validateEmployeeInput(empRaw({ position: "" }), TODAY)).toThrow("سمت");
    expect(() => validateEmployeeInput(empRaw({ employmentType: "intern" }), TODAY)).toThrow("نوع همکاری");
    expect(() => validateEmployeeInput(empRaw({ baseSalary: "12.5" }), TODAY)).toThrow("مبلغ پایه");
    expect(() => validateEmployeeInput(empRaw({ bankAccount: "IR12" }), TODAY)).toThrow("شماره حساب");
    expect(() => validateEmployeeInput(empRaw({ birthDate: "2026-12-18" }), TODAY)).toThrow("بعد از امروز");
    expect(() => validateEmployeeInput(empRaw({ birthDate: "not-a-date" }), TODAY)).toThrow("تاریخ تولد");
    expect(() => validateEmployeeInput(empRaw({ hireDate: "2026-13-40" }), TODAY)).toThrow("تاریخ استخدام");
  });

  it("validates shift patterns", () => {
    expect(validateShiftPatternInput({ name: " صبح ", startTime: "8:00", endTime: "16:00", breakMinutes: "45", color: "#3B82F6" })).toEqual({
      name: "صبح",
      startTime: "08:00",
      endTime: "16:00",
      breakMinutes: 45,
      color: "#3b82f6",
    });
    expect(validateShiftPatternInput({ name: "شب", startTime: "24:00", endTime: "08:00" })).toEqual({
      name: "شب",
      startTime: "24:00",
      endTime: "08:00",
      breakMinutes: 0,
      color: "#3b82f6",
    });

    expect(() => validateShiftPatternInput({ name: "", startTime: "08:00", endTime: "16:00" })).toThrow("نام الگو");
    expect(() => validateShiftPatternInput({ name: "الف", startTime: "", endTime: "16:00" })).toThrow("ساعت شروع");
    expect(() => validateShiftPatternInput({ name: "الف", startTime: "08:00", endTime: "25:00" })).toThrow("ساعت پایان");
    expect(() => validateShiftPatternInput({ name: "الف", startTime: "08:00", endTime: "08:00" })).toThrow("یکی باشند");
    expect(() => validateShiftPatternInput({ name: "الف", startTime: "08:00", endTime: "16:00", breakMinutes: "300" })).toThrow("استراحت");
    expect(() => validateShiftPatternInput({ name: "الف", startTime: "08:00", endTime: "16:00", breakMinutes: "x" })).toThrow("استراحت");
    expect(() => validateShiftPatternInput({ name: "الف", startTime: "08:00", endTime: "16:00", color: "blue" })).toThrow("رنگ");
  });

  it("validates attendance and leave input", () => {
    const att = validateAttendanceInput({
      employeeId: "e1",
      workDate: "2026-12-12",
      status: "present",
      checkIn: "8:05",
      checkOut: "16:10",
      note: "  ",
    });
    expect(att).toEqual({
      employeeId: "e1",
      workDate: "2026-12-12",
      status: "present",
      checkIn: "08:05",
      checkOut: "16:10",
      note: null,
    });
    // Leave and absent days have no times.
    expect(
      validateAttendanceInput({ employeeId: "e1", workDate: "2026-12-12", status: "leave" }),
    ).toMatchObject({ status: "leave", checkIn: null, checkOut: null });

    expect(() => validateAttendanceInput({ employeeId: "", workDate: "2026-12-12", status: "present" })).toThrow("کارمند");
    expect(() => validateAttendanceInput({ employeeId: "e1", workDate: "bad", status: "present" })).toThrow("تاریخ");
    expect(() => validateAttendanceInput({ employeeId: "e1", workDate: "2026-12-12", status: "sick" })).toThrow("وضعیت");
    expect(() =>
      validateAttendanceInput({ employeeId: "e1", workDate: "2026-12-12", status: "present", checkIn: "08:99" }),
    ).toThrow("ساعت ورود");
    expect(() =>
      validateAttendanceInput({ employeeId: "e1", workDate: "2026-12-12", status: "present", checkOut: "16:00" }),
    ).toThrow("اول ساعت ورود");
    expect(() =>
      validateAttendanceInput({ employeeId: "e1", workDate: "2026-12-12", status: "absent", checkIn: "08:00" }),
    ).toThrow("فقط برای وضعیت");

    const leave = validateLeaveInput({
      employeeId: "e1",
      type: "sick",
      fromDate: "2026-12-15",
      toDate: "2026-12-17",
      reason: "  تب  ",
    });
    expect(leave).toEqual({
      employeeId: "e1",
      type: "sick",
      fromDate: "2026-12-15",
      toDate: "2026-12-17",
      days: 3,
      reason: "تب",
    });
    // Empty end date means one day.
    expect(validateLeaveInput({ employeeId: "e1", type: "unpaid", fromDate: "2026-12-15", toDate: "" }).days).toBe(1);

    expect(() => validateLeaveInput({ employeeId: "e1", type: "holiday", fromDate: "2026-12-15" })).toThrow("نوع مرخصی");
    expect(() => validateLeaveInput({ employeeId: "e1", type: "sick", fromDate: "" })).toThrow("شروع");
    expect(() =>
      validateLeaveInput({ employeeId: "e1", type: "sick", fromDate: "2026-12-16", toDate: "2026-12-15" }),
    ).toThrow("نباید قبل");
    expect(() => validateLeaveInput({ employeeId: "e1", type: "sick", fromDate: "2025-01-01", toDate: "2026-12-17" })).toThrow("۳۶۵");
    expect(validateLeaveDecision("approved")).toBe("approved");
    expect(validateLeaveDecision("rejected")).toBe("rejected");
    expect(() => validateLeaveDecision("pending")).toThrow("معتبر نیست");
    expect(leaveTypeLabel("entitlement")).toBe("استحقاقی");
    expect(leaveStatusLabel("pending")).toBe("در انتظار");
  });

  it("validates weekly shift entries and photos", () => {
    expect(parseWeekShiftEntries("")).toEqual([]);
    expect(
      parseWeekShiftEntries(
        JSON.stringify([
          { employeeId: "e1", weekday: 0, shiftId: "s1" },
          { employeeId: "e1", weekday: 1, shiftId: "" },
          { employeeId: " e2 ", weekday: "2", shiftId: null },
        ]),
      ),
    ).toEqual([
      { employeeId: "e1", weekday: 0, shiftId: "s1" },
      { employeeId: "e1", weekday: 1, shiftId: null },
      { employeeId: "e2", weekday: 2, shiftId: null },
    ]);
    expect(() => parseWeekShiftEntries("not json")).toThrow("خوانده نشد");
    expect(() => parseWeekShiftEntries(JSON.stringify({}))).toThrow("خوانده نشد");
    expect(() => parseWeekShiftEntries(JSON.stringify([{ employeeId: "e1", weekday: 7 }]))).toThrow("روز هفته");

    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(detectPhotoType(jpeg)?.mime).toBe("image/jpeg");
    expect(detectPhotoType(png)?.mime).toBe("image/png");
    expect(detectPhotoType(webp)?.mime).toBe("image/webp");
    expect(detectPhotoType(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(validatePhotoContent({ size: jpeg.length, buffer: jpeg })).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(() => validatePhotoContent({ size: 0, buffer: new Uint8Array() })).toThrow("عکس انتخاب نشده");
    expect(() => validatePhotoContent({ size: 3 * 1024 * 1024, buffer: jpeg })).toThrow("۲ مگابایت");
    expect(() =>
      validatePhotoContent({ size: 10, buffer: new TextEncoder().encode("hello text") }),
    ).toThrow("JPG");
  });
});

// ---------- database ----------

describe("employees", () => {
  it("numbers employee codes and validates links", async () => {
    const stations = await svc.listStationOptions(db);
    stationId = stations[0]?.id ?? "";

    const first = await svc.createEmployee(db, manager, empRaw({ stationId, userId: operatorUserId }));
    expect(first.code).toBe("EMP-0001");
    empA = first.id;

    const second = await svc.createEmployee(
      db,
      manager,
      empRaw({
        firstName: "رضا",
        lastName: "کریمی",
        nationalId: "0098765432",
        mobile: "09129998877",
        email: "reza@example.com",
        position: "کارشناس فروش",
        department: "فروش",
        stationId: "",
        employmentType: "part_time",
        baseSalary: "",
        bankAccount: "",
        userId: adminUserId,
      }),
    );
    expect(second.code).toBe("EMP-0002");
    empB = second.id;

    const third = await svc.createEmployee(
      db,
      manager,
      empRaw({
        firstName: "کارمند",
        lastName: "غیرفعال",
        nationalId: "",
        mobile: "",
        email: "",
        position: "کارگر",
        department: "چاپ",
        employmentType: "contract",
        baseSalary: "9000000",
        bankAccount: "1234567890",
        isActive: false,
        userId: "",
      }),
    );
    expect(third.code).toBe("EMP-0003");
    empC = third.id;

    // Only employees.manage may create; the operator role has no manage permission.
    await expectAppError(svc.createEmployee(db, operator, empRaw()), "دسترسی ندارید");
    await expectAppError(svc.createEmployee(db, viewer, empRaw()), "دسترسی ندارید");
    await expectAppError(svc.createEmployee(db, noneActor, empRaw()), "دسترسی ندارید");

    // A user can be linked to one employee only.
    await expectAppError(
      svc.createEmployee(db, manager, empRaw({ userId: operatorUserId })),
      "کارمند دیگری",
    );
    await expectAppError(
      svc.createEmployee(db, manager, empRaw({ userId: "00000000-0000-0000-0000-000000000000" })),
      "کاربر انتخاب‌شده پیدا نشد",
    );
    await expectAppError(
      svc.createEmployee(db, manager, empRaw({ stationId: "00000000-0000-0000-0000-000000000000" })),
      "ایستگاه کاری",
    );

    const detail = (await svc.getEmployee(db, empA))!;
    expect(detail).toMatchObject({
      code: "EMP-0001",
      fullName: "مریم احمدی",
      firstName: "مریم",
      lastName: "احمدی",
      position: "اپراتور چاپ",
      department: "چاپ",
      employmentType: "full_time",
      baseSalary: 15000000,
      bankAccount: "IR120170000000123456789012",
      isActive: true,
      stationName: stations[0]?.name ?? null,
      userName: "اپراتور تست",
      userEmail: OPERATOR_EMAIL,
      hasPhoto: false,
    });
    expect(detail.userId).toBe(operatorUserId);

    // The link works from both sides.
    expect(await svc.getEmployeeByUserId(db, operatorUserId)).toMatchObject({
      id: empA,
      code: "EMP-0001",
      fullName: "مریم احمدی",
    });
    expect(await svc.getEmployeeByUserId(db, adminUserId)).toMatchObject({ id: empB, code: "EMP-0002" });
    expect(await svc.getEmployeeByUserId(db, "00000000-0000-0000-0000-000000000000")).toBeNull();

    const inactive = (await svc.getEmployee(db, empC))!;
    expect(inactive.isActive).toBe(false);
    expect(inactive.bankAccount).toBe("1234567890");
    expect(inactive.userId).toBeNull();
    expect(await svc.getEmployee(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("updates an employee and keeps the code", async () => {
    const updated = await svc.updateEmployee(
      db,
      manager,
      empB,
      empRaw({
        firstName: "رضا",
        lastName: "کریمی",
        nationalId: "0098765432",
        mobile: "09129998877",
        email: "reza@example.com",
        position: "سرپرست فروش",
        department: "فروش",
        employmentType: "full_time",
        baseSalary: "22000000",
        bankAccount: "IR990170000000123456789012",
        userId: adminUserId,
      }),
    );
    expect(updated).toEqual({ id: empB, code: "EMP-0002" });
    const detail = (await svc.getEmployee(db, empB))!;
    expect(detail.position).toBe("سرپرست فروش");
    expect(detail.baseSalary).toBe(22000000);
    // Linking to the user of another employee is blocked on update too.
    await expectAppError(
      svc.updateEmployee(db, manager, empB, empRaw({ position: "x", userId: operatorUserId })),
      "کارمند دیگری",
    );
    await expectAppError(
      svc.updateEmployee(db, operator, empB, empRaw({ position: "x" })),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.updateEmployee(db, manager, "00000000-0000-0000-0000-000000000000", empRaw()),
      "کارمند پیدا نشد",
    );
  });

  it("searches and filters employees with pagination", async () => {
    const all = await svc.listEmployees(db);
    expect(all.total).toBe(3);
    expect(all.items.map((item) => item.code)).toEqual(["EMP-0001", "EMP-0002", "EMP-0003"]);

    expect((await svc.listEmployees(db, { q: "مریم" })).items).toHaveLength(1);
    expect((await svc.listEmployees(db, { q: "کریمی" })).items[0].id).toBe(empB);
    expect((await svc.listEmployees(db, { q: "EMP-0002" })).items[0].id).toBe(empB);
    expect((await svc.listEmployees(db, { q: "مریم احمدی" })).items[0].id).toBe(empA);
    // National id with Persian digits and the last digits of the mobile.
    expect((await svc.listEmployees(db, { q: "۰۰۱۲۳۴۵۶۷۸" })).items[0].id).toBe(empA);
    expect((await svc.listEmployees(db, { q: "998877" })).items[0].id).toBe(empB);
    expect((await svc.listEmployees(db, { q: "فروش" })).items[0].id).toBe(empB);

    const paper = await svc.listEmployees(db, { department: "چاپ" });
    expect(paper.total).toBe(2);
    expect(paper.items.every((item) => item.department === "چاپ")).toBe(true);

    expect((await svc.listEmployees(db, { status: "active" })).total).toBe(2);
    const inactive = await svc.listEmployees(db, { status: "inactive" });
    expect(inactive.total).toBe(1);
    expect(inactive.items[0].id).toBe(empC);

    const combined = await svc.listEmployees(db, { department: "چاپ", status: "active" });
    expect(combined.items.map((item) => item.id)).toEqual([empA]);

    const page1 = await svc.listEmployees(db, { pageSize: 2, page: 1 });
    expect(page1.items).toHaveLength(2);
    expect(page1.totalPages).toBe(2);
    const page2 = await svc.listEmployees(db, { pageSize: 2, page: 2 });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].code).toBe("EMP-0003");
    // A page beyond the end falls back to the last page.
    expect((await svc.listEmployees(db, { pageSize: 2, page: 99 })).page).toBe(2);

    expect(await svc.listEmployees(db, { q: "ناموجود" })).toMatchObject({ total: 0, items: [] });
  });

  it("stores, reads and removes the employee photo through the storage driver", async () => {
    const objects = new Map<string, Uint8Array>();
    const storage = {
      name: "fake",
      async put(key: string, data: Uint8Array) {
        objects.set(key, data);
      },
      async get(key: string) {
        const value = objects.get(key);
        if (!value) throw new Error("missing");
        return value;
      },
      async delete(key: string) {
        objects.delete(key);
      },
    };
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

    expect(await svc.getEmployeePhoto(db, viewer, empA, storage)).toBeNull();

    await svc.setEmployeePhoto(db, manager, empA, { size: jpeg.length, buffer: jpeg }, storage);
    expect(objects.size).toBe(1);
    expect((await svc.getEmployee(db, empA))!.hasPhoto).toBe(true);
    const loaded = (await svc.getEmployeePhoto(db, viewer, empA, storage))!;
    expect(loaded.mime).toBe("image/jpeg");
    expect(Array.from(loaded.data)).toEqual(Array.from(jpeg));
    // The photo needs employees.view.
    await expectAppError(svc.getEmployeePhoto(db, noneActor, empA, storage), "دسترسی ندارید");

    // Replacing the photo removes the old object.
    await svc.setEmployeePhoto(db, manager, empA, { size: png.length, buffer: png }, storage);
    expect(objects.size).toBe(1);
    expect((await svc.getEmployeePhoto(db, viewer, empA, storage))!.mime).toBe("image/png");

    await expectAppError(
      svc.setEmployeePhoto(db, manager, empA, { size: 11, buffer: new TextEncoder().encode("hello world") }, storage),
      "JPG",
    );
    await expectAppError(
      svc.setEmployeePhoto(db, operator, empA, { size: jpeg.length, buffer: jpeg }, storage),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.setEmployeePhoto(db, manager, "00000000-0000-0000-0000-000000000000", { size: jpeg.length, buffer: jpeg }, storage),
      "کارمند پیدا نشد",
    );

    await svc.removeEmployeePhoto(db, manager, empA, storage);
    expect(objects.size).toBe(0);
    expect((await svc.getEmployee(db, empA))!.hasPhoto).toBe(false);
    expect(await svc.getEmployeePhoto(db, viewer, empA, storage)).toBeNull();
  });

  it("gives employee stats and department suggestions", async () => {
    expect(await svc.getEmployeeStats(db)).toEqual({ total: 3, active: 2, inactive: 1 });
    const departments = await svc.listDepartmentSuggestions(db);
    expect(departments).toContain("چاپ");
    expect(departments).toContain("فروش");
    expect(departments).toContain("انبار");
    expect(new Set(departments).size).toBe(departments.length);
  });
});

// ---------- shift patterns and weekly assignment ----------

describe("shifts", () => {
  it("creates and edits shift patterns", async () => {
    shiftMorning = (
      await svc.createShiftPattern(db, manager, {
        name: "صبح",
        startTime: "08:00",
        endTime: "16:00",
        breakMinutes: "30",
        color: "#3b82f6",
      })
    ).id;
    shiftEvening = (
      await svc.createShiftPattern(db, manager, {
        name: "عصر",
        startTime: "16:00",
        endTime: "24:00",
        breakMinutes: "30",
        color: "#f59e0b",
      })
    ).id;
    shiftNight = (
      await svc.createShiftPattern(db, manager, {
        name: "شب",
        startTime: "24:00",
        endTime: "08:00",
        breakMinutes: "0",
        color: "#8b5cf6",
      })
    ).id;

    await expectAppError(
      svc.createShiftPattern(db, manager, { name: "صبح", startTime: "09:00", endTime: "17:00" }),
      "تکراری",
    );
    await expectAppError(
      svc.createShiftPattern(db, operator, { name: "دیگر", startTime: "09:00", endTime: "17:00" }),
      "دسترسی ندارید",
    );

    const patterns = await svc.listShiftPatterns(db);
    expect(patterns).toHaveLength(3);
    const morning = patterns.find((item) => item.id === shiftMorning)!;
    expect(morning).toMatchObject({
      name: "صبح",
      startTime: "08:00",
      endTime: "16:00",
      breakMinutes: 30,
      isNight: false,
      lengthMinutes: 480,
      usageCount: 0,
    });
    const night = patterns.find((item) => item.id === shiftNight)!;
    expect(night.isNight).toBe(true);
    expect(night.lengthMinutes).toBe(480);
    const evening = patterns.find((item) => item.id === shiftEvening)!;
    expect(evening.isNight).toBe(false);
    expect(evening.lengthMinutes).toBe(480);

    await svc.updateShiftPattern(db, manager, shiftEvening, {
      name: "عصر",
      startTime: "16:00",
      endTime: "24:00",
      breakMinutes: "20",
      color: "#f59e0b",
    });
    expect((await svc.getShiftPattern(db, shiftEvening))!.breakMinutes).toBe(20);
    await expectAppError(
      svc.updateShiftPattern(db, manager, shiftEvening, { name: "صبح", startTime: "16:00", endTime: "24:00" }),
      "تکراری",
    );
    // Renaming to itself is fine.
    await svc.updateShiftPattern(db, manager, shiftEvening, {
      name: "عصر",
      startTime: "16:00",
      endTime: "24:00",
      breakMinutes: "30",
      color: "#f59e0b",
    });
    await expectAppError(
      svc.updateShiftPattern(db, manager, "00000000-0000-0000-0000-000000000000", { name: "x", startTime: "08:00", endTime: "16:00" }),
      "پیدا نشد",
    );

    // An unused pattern can be deleted; a used one cannot (checked again in the next test).
    const temp = await svc.createShiftPattern(db, manager, { name: "موقت", startTime: "10:00", endTime: "12:00" });
    await svc.deleteShiftPattern(db, manager, temp.id);
    expect(await svc.getShiftPattern(db, temp.id)).toBeNull();
    await expectAppError(svc.deleteShiftPattern(db, operator, shiftMorning), "دسترسی ندارید");
  });

  it("assigns shifts per week, saves the grid and copies the previous week", async () => {
    const saved = await svc.saveWeekShifts(db, manager, WEEK1, [
      { employeeId: empA, weekday: 0, shiftId: shiftMorning },
      { employeeId: empA, weekday: 1, shiftId: shiftMorning },
      { employeeId: empA, weekday: 2, shiftId: shiftNight },
      { employeeId: empB, weekday: 0, shiftId: shiftEvening },
      { employeeId: empB, weekday: 3, shiftId: null },
    ]);
    expect(saved.saved).toBe(4);

    const view = await svc.getWeekShifts(db, { weekStart: WEEK1 });
    expect(view.weekStart).toBe(WEEK1);
    expect(view.weekEnd).toBe("2026-12-18");
    expect(view.days).toHaveLength(7);
    expect(view.days[0].label).toBe("شنبه");
    expect(view.days[6].label).toBe("جمعه");
    expect(view.shifts.map((item) => item.name)).toEqual(["صبح", "عصر", "شب"]);
    expect(view.previousWeekCount).toBe(0);
    const rowA = view.rows.find((row) => row.employeeId === empA)!;
    const rowB = view.rows.find((row) => row.employeeId === empB)!;
    expect(rowA.cells).toEqual([shiftMorning, shiftMorning, shiftNight, null, null, null, null]);
    expect(rowB.cells).toEqual([shiftEvening, null, null, null, null, null, null]);

    // The shift of a day comes from the week of that day.
    expect((await svc.getShiftForDate(db, empA, "2026-12-12"))?.name).toBe("صبح");
    expect((await svc.getShiftForDate(db, empA, "2026-12-13"))?.name).toBe("صبح");
    expect((await svc.getShiftForDate(db, empA, "2026-12-14"))?.name).toBe("شب");
    expect(await svc.getShiftForDate(db, empA, "2026-12-15")).toBeNull();
    expect(await svc.getShiftForDate(db, empA, "2026-12-19")).toBeNull();
    expect((await svc.getShiftForDate(db, empB, "2026-12-12"))?.name).toBe("عصر");

    // Saving replaces the whole week (a removed cell becomes تعطیل again).
    await svc.saveWeekShifts(db, manager, WEEK1, [
      { employeeId: empA, weekday: 0, shiftId: shiftMorning },
      { employeeId: empA, weekday: 1, shiftId: shiftMorning },
      { employeeId: empA, weekday: 2, shiftId: shiftNight },
      { employeeId: empB, weekday: 0, shiftId: shiftEvening },
    ]);

    // The used patterns cannot be deleted.
    await expectAppError(svc.deleteShiftPattern(db, manager, shiftMorning), "استفاده شده");
    expect((await svc.getShiftPattern(db, shiftMorning))!.usageCount).toBe(2);
    expect((await svc.getShiftPattern(db, shiftNight))!.usageCount).toBe(1);
    expect((await svc.getShiftPattern(db, shiftEvening))!.usageCount).toBe(1);

    await expectAppError(
      svc.saveWeekShifts(db, manager, "not-a-week", []),
      "هفته انتخاب‌شده",
    );
    await expectAppError(
      svc.saveWeekShifts(db, manager, WEEK1, [{ employeeId: empA, weekday: 0, shiftId: "00000000-0000-0000-0000-000000000000" }]),
      "شیفت انتخاب‌شده",
    );
    await expectAppError(
      svc.saveWeekShifts(db, manager, WEEK1, [{ employeeId: "00000000-0000-0000-0000-000000000000", weekday: 0, shiftId: shiftMorning }]),
      "کارمند انتخاب‌شده",
    );
    await expectAppError(svc.saveWeekShifts(db, operator, WEEK1, []), "دسترسی ندارید");

    // Copy the previous week into the next week; existing cells of the target week are replaced.
    await svc.saveWeekShifts(db, manager, WEEK2, [
      { employeeId: empB, weekday: 6, shiftId: shiftEvening },
      { employeeId: empC, weekday: 5, shiftId: shiftMorning },
    ]);
    await expectAppError(svc.copyPreviousWeek(db, operator, WEEK2), "دسترسی ندارید");
    const copied = await svc.copyPreviousWeek(db, manager, WEEK2);
    expect(copied.copied).toBe(4);
    const week2 = await svc.getWeekShifts(db, { weekStart: WEEK2 });
    expect(week2.previousWeekCount).toBe(4);
    expect(week2.rows.find((row) => row.employeeId === empA)!.cells).toEqual([
      shiftMorning,
      shiftMorning,
      shiftNight,
      null,
      null,
      null,
      null,
    ]);
    // The Friday shift of E2 and the Thursday shift of E3 were replaced by the copy.
    expect(week2.rows.find((row) => row.employeeId === empB)!.cells).toEqual([
      shiftEvening,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(week2.rows.find((row) => row.employeeId === empC)!.cells).toEqual(Array(7).fill(null));
    expect((await svc.getShiftForDate(db, empB, "2026-12-19"))?.name).toBe("عصر");

    // A week whose previous week is empty cannot be copied.
    await expectAppError(svc.copyPreviousWeek(db, manager, "2028-01-01"), "هفته قبل شیفتی برای کپی ندارد");

    // An invalid date falls back to the current week.
    const fallback = await svc.getWeekShifts(db, { weekStart: "bad" });
    expect(fallback.weekStart).toBe(weekStartOf(todayIsoDate()));

    // Employee week view for the profile page.
    const employeeWeek = await svc.getEmployeeWeekShifts(db, empA, WEEK1);
    expect(employeeWeek.days.map((day) => day.shift?.name ?? null)).toEqual([
      "صبح",
      "صبح",
      "شب",
      null,
      null,
      null,
      null,
    ]);
  });
});

// ---------- attendance ----------

describe("attendance", () => {
  it("records attendance and computes late/overtime from the shift on the server", async () => {
    // E1 on Saturday 2026-12-12 with the morning shift 08:00-16:00 (30 min break).
    const day = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-12",
      status: "present",
      checkIn: "08:10",
      checkOut: "16:20",
      note: "روز اول",
    });
    expect(day).toMatchObject({
      shiftName: "صبح",
      lateMinutes: 10,
      overtimeMinutes: 20,
      workedMinutes: 460,
    });

    // Saving again for the same employee and day corrects the record (one row per day).
    const corrected = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-12",
      status: "present",
      checkIn: "08:10",
      checkOut: "16:20",
      note: "روز اول",
    });
    expect(corrected.lateMinutes).toBe(10);
    const edit = (await svc.getAttendanceForEdit(db, empA, "2026-12-12"))!;
    expect(edit.record).toMatchObject({ checkIn: "08:10", checkOut: "16:20", lateMinutes: 10, overtimeMinutes: 20 });
    expect(edit.record!.recordedByName).toBe(operator.fullName);
    expect(edit.shift?.name).toBe("صبح");

    // E1 on Monday 2026-12-14 has the night shift 24:00-08:00: check-in 00:05 and check-out 08:15.
    const nightFirst = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-14",
      status: "present",
      checkIn: "00:05",
      checkOut: "08:15",
    });
    expect(nightFirst).toMatchObject({ shiftName: "شب", lateMinutes: 5, overtimeMinutes: 15, workedMinutes: 490 });
    // Correct it to on time.
    const nightFixed = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-14",
      status: "present",
      checkIn: "00:00",
      checkOut: "08:00",
    });
    expect(nightFixed).toMatchObject({ lateMinutes: 0, overtimeMinutes: 0, workedMinutes: 480 });

    // E1 on Tuesday 2026-12-15 has no shift: late and overtime are zero even with times.
    const noShift = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-15",
      status: "present",
      checkIn: "09:00",
      checkOut: "17:00",
    });
    expect(noShift).toMatchObject({ shiftName: null, lateMinutes: 0, overtimeMinutes: 0, workedMinutes: 480 });

    // Absent and off days keep zero late/overtime.
    const absent = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-16",
      status: "absent",
      note: "بدون اطلاع",
    });
    expect(absent).toMatchObject({ lateMinutes: 0, overtimeMinutes: 0, workedMinutes: 0 });
    const off = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empA,
      workDate: "2026-12-17",
      status: "off",
    });
    expect(off).toMatchObject({ lateMinutes: 0, overtimeMinutes: 0, workedMinutes: 0 });

    // Permissions.
    await expectAppError(
      svc.saveAttendanceRecord(db, viewer, { employeeId: empA, workDate: "2026-12-12", status: "present" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.saveAttendanceRecord(db, noneActor, { employeeId: empA, workDate: "2026-12-12", status: "present" }),
      "دسترسی ندارید",
    );
    // Recorder (view + record) may record.
    const byRecorder = await svc.saveAttendanceRecord(db, recorder, {
      employeeId: empA,
      workDate: "2026-12-17",
      status: "off",
    });
    expect(byRecorder.workDate).toBe("2026-12-17");

    // Guards: future days, inactive employee, unknown employee, bad dates.
    await expectAppError(
      svc.saveAttendanceRecord(db, operator, {
        employeeId: empA,
        workDate: addDaysIso(todayIsoDate(), 2),
        status: "present",
      }),
      "روزهای آینده",
    );
    await expectAppError(
      svc.saveAttendanceRecord(db, operator, { employeeId: empC, workDate: "2026-12-12", status: "present" }),
      "غیرفعال",
    );
    await expectAppError(
      svc.saveAttendanceRecord(db, operator, {
        employeeId: "00000000-0000-0000-0000-000000000000",
        workDate: "2026-12-12",
        status: "present",
      }),
      "کارمند پیدا نشد",
    );
    await expectAppError(
      svc.saveAttendanceRecord(db, operator, { employeeId: empA, workDate: "bad", status: "present" }),
      "تاریخ",
    );
  });

  it("shows the day board and quick punches", async () => {
    // Rebuild the week 1 assignments (the previous test cleared the week on purpose? no — it saved empty).
    await svc.saveWeekShifts(db, manager, WEEK1, [
      { employeeId: empA, weekday: 0, shiftId: shiftMorning },
      { employeeId: empA, weekday: 1, shiftId: shiftMorning },
      { employeeId: empA, weekday: 2, shiftId: shiftNight },
      { employeeId: empB, weekday: 0, shiftId: shiftEvening },
    ]);

    // Quick punch-in for E2 at 16:05: 5 minutes late on the evening shift.
    const punchIn = await svc.quickPunch(db, operator, {
      employeeId: empB,
      date: "2026-12-12",
      kind: "in",
      time: "16:05",
    });
    expect(punchIn).toMatchObject({ shiftName: "عصر", lateMinutes: 5, overtimeMinutes: 0, workedMinutes: 0 });
    await expectAppError(
      svc.quickPunch(db, operator, { employeeId: empB, date: "2026-12-12", kind: "in", time: "16:10" }),
      "قبلاً ثبت شده",
    );
    // Punch-out at 23:50: no overtime (shift ends 24:00), 465 minutes minus the 30 minute break.
    const punchOut = await svc.quickPunch(db, operator, {
      employeeId: empB,
      date: "2026-12-12",
      kind: "out",
      time: "23:50",
    });
    expect(punchOut).toMatchObject({ lateMinutes: 5, overtimeMinutes: 0, workedMinutes: 435 });
    await expectAppError(
      svc.quickPunch(db, operator, { employeeId: empB, date: "2026-12-12", kind: "out", time: "23:55" }),
      "قبلاً ثبت شده",
    );

    // Quick punch-out needs a check-in first.
    await expectAppError(
      svc.quickPunch(db, operator, { employeeId: empB, date: "2026-12-13", kind: "out", time: "23:55" }),
      "اول ورود",
    );
    // A viewer cannot punch.
    await expectAppError(
      svc.quickPunch(db, viewer, { employeeId: empB, date: "2026-12-13", kind: "in", time: "16:00" }),
      "دسترسی ندارید",
    );

    // The board of 2026-12-12 shows both present employees with their shift and metrics.
    const board = await svc.getDayBoard(db, "2026-12-12");
    expect(board.date).toBe("2026-12-12");
    expect(board.weekdayLabel).toBe("شنبه");
    expect(board.isWeekend).toBe(false);
    // The inactive E3 has no shift and no record, so it is not on the board.
    expect(board.rows.map((row) => row.employeeId)).toEqual([empA, empB]);
    const rowA = board.rows.find((row) => row.employeeId === empA)!;
    expect(rowA.effectiveStatus).toBe("present");
    expect(rowA.shift?.name).toBe("صبح");
    expect(rowA.record).toMatchObject({ checkIn: "08:10", checkOut: "16:20", lateMinutes: 10, overtimeMinutes: 20 });
    const rowB = board.rows.find((row) => row.employeeId === empB)!;
    expect(rowB.effectiveStatus).toBe("present");
    expect(rowB.shift?.name).toBe("عصر");
    expect(rowB.record).toMatchObject({ checkIn: "16:05", checkOut: "23:50", lateMinutes: 5, workedMinutes: 435 });

    // A past day without any record shows «none» and the shift of that day.
    const pastBoard = await svc.getDayBoard(db, "2026-12-13");
    const pastA = pastBoard.rows.find((row) => row.employeeId === empA)!;
    expect(pastA.effectiveStatus).toBe("none");
    expect(pastA.record).toBeNull();
    expect(pastA.shift?.name).toBe("صبح");
    const pastB = pastBoard.rows.find((row) => row.employeeId === empB)!;
    expect(pastB.effectiveStatus).toBe("none");
    expect(pastB.shift).toBeNull();

    // Friday with no shift and no record: no one is missing on the board.
    const fridayBoard = await svc.getDayBoard(db, "2026-12-18");
    expect(fridayBoard.isWeekend).toBe(true);
    expect(fridayBoard.rows.every((row) => row.effectiveStatus === "none" && row.shift === null)).toBe(true);

    // Attendance editor lookup.
    expect(await svc.getAttendanceForEdit(db, empB, "2026-12-12")).toMatchObject({
      employeeId: empB,
      fullName: "رضا کریمی",
      workDate: "2026-12-12",
    });
    expect(await svc.getAttendanceForEdit(db, empB, "bad")).toBeNull();
    expect(await svc.getAttendanceForEdit(db, "00000000-0000-0000-0000-000000000000", "2026-12-12")).toBeNull();
    // An invalid date on the board falls back to today.
    expect((await svc.getDayBoard(db, "bad")).date).toBe(todayIsoDate());
  });
});

// ---------- leaves and their effect on attendance ----------

describe("leaves", () => {
  let leavePendingId = "";
  let leaveRejectedId = "";
  let leavePendingForA = "";

  it("creates leave requests and validates overlap", async () => {
    // A present record on Tuesday 2026-12-15 for E2 exists before the leave is approved.
    const before = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empB,
      workDate: "2026-12-15",
      status: "present",
      checkIn: "09:00",
      checkOut: "17:00",
    });
    expect(before.workedMinutes).toBe(480);

    const created = await svc.createLeave(db, operator, {
      employeeId: empB,
      type: "entitlement",
      fromDate: "2026-12-15",
      toDate: "2026-12-16",
      reason: "سفر",
    });
    expect(created.days).toBe(2);
    leavePendingId = created.id;

    const leave = (await svc.listLeaves(db, { employeeId: empB })).items.find((item) => item.id === leavePendingId)!;
    expect(leave).toMatchObject({
      employeeCode: "EMP-0002",
      employeeName: "رضا کریمی",
      department: "فروش",
      type: "entitlement",
      fromDate: "2026-12-15",
      toDate: "2026-12-16",
      days: 2,
      status: "pending",
      decidedByName: null,
      decidedAt: null,
      createdByName: "اپراتور تست",
    });

    // Overlap with a pending request is blocked (touching the last day counts).
    await expectAppError(
      svc.createLeave(db, operator, {
        employeeId: empB,
        type: "sick",
        fromDate: "2026-12-16",
        toDate: "2026-12-17",
      }),
      "هم‌پوشانی",
    );
    await expectAppError(
      svc.createLeave(db, operator, { employeeId: empB, type: "sick", fromDate: "2026-12-18", toDate: "2026-12-17" }),
      "نباید قبل",
    );
    await expectAppError(
      svc.createLeave(db, viewer, { employeeId: empB, type: "sick", fromDate: "2026-12-21", toDate: "2026-12-21" }),
      "دسترسی ندارید",
    );
    await expectAppError(
      svc.createLeave(db, operator, { employeeId: empC, type: "sick", fromDate: "2026-12-21", toDate: "2026-12-21" }),
      "غیرفعال",
    );
    await expectAppError(
      svc.createLeave(db, operator, { employeeId: "00000000-0000-0000-0000-000000000000", type: "sick", fromDate: "2026-12-21" }),
      "کارمند پیدا نشد",
    );

    // Another pending request for E1 that stays pending.
    leavePendingForA = (
      await svc.createLeave(db, operator, {
        employeeId: empA,
        type: "unpaid",
        fromDate: "2027-02-01",
        toDate: "2027-02-02",
      })
    ).id;
  });

  it("approves and rejects requests with the decider and date", async () => {
    // Only employees.manage may decide.
    await expectAppError(svc.decideLeave(db, operator, leavePendingId, "approved"), "دسترسی ندارید");
    await expectAppError(svc.decideLeave(db, viewer, leavePendingId, "approved"), "دسترسی ندارید");
    await expectAppError(svc.decideLeave(db, manager, leavePendingId, "maybe"), "معتبر نیست");
    await expectAppError(
      svc.decideLeave(db, manager, "00000000-0000-0000-0000-000000000000", "approved"),
      "پیدا نشد",
    );

    expect(await svc.decideLeave(db, manager, leavePendingId, "approved")).toEqual({ status: "approved" });
    const approved = (await svc.listLeaves(db, { status: "approved" })).items.find((item) => item.id === leavePendingId)!;
    expect(approved.status).toBe("approved");
    expect(approved.decidedByName).toBe("مدیر کارمندان تست");
    expect(approved.decidedAt).not.toBeNull();
    await expectAppError(svc.decideLeave(db, manager, leavePendingId, "rejected"), "قبلاً بررسی شده");

    // A rejected request does not block the same dates and does not appear as leave.
    const second = await svc.createLeave(db, operator, {
      employeeId: empB,
      type: "sick",
      fromDate: "2026-12-21",
      toDate: "2026-12-21",
      reason: "مرخصی استعلاجی",
    });
    expect(second.days).toBe(1);
    leaveRejectedId = second.id;
    expect(await svc.decideLeave(db, manager, leaveRejectedId, "rejected")).toEqual({ status: "rejected" });
    const rejected = (await svc.listLeaves(db, { status: "rejected" })).items.find((item) => item.id === leaveRejectedId)!;
    expect(rejected.decidedByName).toBe("مدیر کارمندان تست");
    expect(rejected.decidedAt).not.toBeNull();

    // The same dates can be requested again after a rejection.
    const again = await svc.createLeave(db, operator, {
      employeeId: empB,
      type: "sick",
      fromDate: "2026-12-21",
      toDate: "2026-12-21",
    });
    // Clean it up by rejecting it again so only the E1 request stays pending.
    await svc.decideLeave(db, manager, again.id, "rejected");

    const pending = await svc.listLeaves(db, { status: "pending" });
    expect(pending.items.map((item) => item.id)).toEqual([leavePendingForA]);
    expect(await svc.countPendingLeaves(db)).toBe(1);
    // Filter by employee and paging.
    const forB = await svc.listLeaves(db, { employeeId: empB, pageSize: 2, page: 1 });
    expect(forB.total).toBe(3);
    expect(forB.items).toHaveLength(2);
    expect(forB.totalPages).toBe(2);
  });

  it("shows approved leave days as leave and keeps them out of late/overtime", async () => {
    // The board of Tuesday 2026-12-15: E2 is on approved leave (the earlier present record is overridden).
    const board = await svc.getDayBoard(db, "2026-12-15");
    const rowB = board.rows.find((row) => row.employeeId === empB)!;
    expect(rowB.effectiveStatus).toBe("leave");
    expect(rowB.leave).toMatchObject({ id: leavePendingId, type: "entitlement", fromDate: "2026-12-15" });
    const rowA = board.rows.find((row) => row.employeeId === empA)!;
    expect(rowA.effectiveStatus).toBe("present");

    // A new record or a punch on an approved leave day is blocked.
    await expectAppError(
      svc.saveAttendanceRecord(db, operator, {
        employeeId: empB,
        workDate: "2026-12-15",
        status: "present",
        checkIn: "09:00",
        checkOut: "17:00",
      }),
      "مرخصی تأییدشده",
    );
    await expectAppError(
      svc.quickPunch(db, operator, { employeeId: empB, date: "2026-12-16", kind: "in", time: "16:00" }),
      "مرخصی تأییدشده",
    );
    // A rejected leave day is normal again: an absent record is accepted on 2026-12-21.
    const absentOnRejected = await svc.saveAttendanceRecord(db, operator, {
      employeeId: empB,
      workDate: "2026-12-21",
      status: "absent",
    });
    expect(absentOnRejected.workDate).toBe("2026-12-21");
    const boardRejected = await svc.getDayBoard(db, "2026-12-21");
    expect(boardRejected.rows.find((row) => row.employeeId === empB)!.effectiveStatus).toBe("absent");

    // E2 summary for 2026-12-12..2026-12-17: present on Saturday, leave on Tuesday and Wednesday.
    // The Tuesday record (09:00-17:00) is hidden by the approved leave and adds no worked minutes.
    const summaryB = await svc.getAttendanceSummary(db, {
      from: "2026-12-12",
      to: "2026-12-17",
      employeeId: empB,
    });
    expect(summaryB.rows).toHaveLength(1);
    expect(summaryB.rows[0]).toMatchObject({
      employeeId: empB,
      code: "EMP-0002",
      fullName: "رضا کریمی",
      department: "فروش",
      presentDays: 1,
      missionDays: 0,
      absentDays: 0,
      leaveDays: 2,
      offDays: 0,
      workedMinutes: 435,
      lateMinutes: 5,
      overtimeMinutes: 0,
    });
  });
});

// ---------- summaries, reports and CSV ----------

describe("summaries and reports", () => {
  it("computes the monthly summary of an employee", async () => {
    const monthA = await svc.getEmployeeMonthSummary(db, empA, "2026-12-12");
    expect(jalaliMonthStart("2026-12-12")).toBe(monthA.from);
    expect(monthA.to >= "2026-12-12" && monthA.from <= "2026-12-12").toBe(true);
    expect(formatJalaliDate(monthA.from)).toBeTruthy();
    // E1: present 26th, 28th (night, corrected), 29th (no shift); absent 30th; off 31st.
    expect(monthA.row).toMatchObject({
      employeeId: empA,
      code: "EMP-0001",
      fullName: "مریم احمدی",
      presentDays: 3,
      missionDays: 0,
      absentDays: 1,
      leaveDays: 0,
      offDays: 1,
      workedMinutes: 1420,
      lateMinutes: 10,
      overtimeMinutes: 20,
    });

    // The same month for E2 also includes the absent day of 2026-12-21 if it is in that month.
    const monthB = await svc.getEmployeeMonthSummary(db, empB, "2026-12-12");
    expect(monthB.from).toBe(monthA.from);
    expect(monthB.to).toBe(monthA.to);
    expect(monthB.row.presentDays).toBe(1);
    expect(monthB.row.leaveDays).toBe(2);
    expect(monthB.row.lateMinutes).toBe(5);
    expect(monthB.row.workedMinutes).toBe(435);

    // Unknown employee: an empty row with zeros.
    const empty = await svc.getEmployeeMonthSummary(db, "00000000-0000-0000-0000-000000000000", "2026-12-12");
    expect(empty.row.presentDays).toBe(0);
    expect(empty.row.workedMinutes).toBe(0);
  });

  it("reports attendance in a range with filters and totals", async () => {
    const all = await svc.getAttendanceSummary(db, { from: "2026-12-12", to: "2026-12-17" });
    expect(all.rows.map((row) => row.code)).toEqual(["EMP-0001", "EMP-0002", "EMP-0003"]);
    const rowA = all.rows.find((row) => row.code === "EMP-0001")!;
    const rowB = all.rows.find((row) => row.code === "EMP-0002")!;
    const rowC = all.rows.find((row) => row.code === "EMP-0003")!;
    expect(rowA).toMatchObject({ presentDays: 3, absentDays: 1, offDays: 1, leaveDays: 0, workedMinutes: 1420, lateMinutes: 10, overtimeMinutes: 20 });
    expect(rowB).toMatchObject({ presentDays: 1, leaveDays: 2, absentDays: 0, offDays: 0, workedMinutes: 435, lateMinutes: 5, overtimeMinutes: 0 });
    expect(rowC).toMatchObject({ presentDays: 0, absentDays: 0, leaveDays: 0, offDays: 0, workedMinutes: 0 });
    expect(all.totals).toEqual({
      presentDays: 4,
      missionDays: 0,
      absentDays: 1,
      leaveDays: 2,
      offDays: 1,
      workedMinutes: 1855,
      lateMinutes: 15,
      overtimeMinutes: 20,
    });

    // Filter by department: both «چاپ» employees (E1 active and E3 inactive).
    const paper = await svc.getAttendanceSummary(db, { from: "2026-12-12", to: "2026-12-17", department: "چاپ" });
    expect(paper.rows.map((row) => row.code)).toEqual(["EMP-0001", "EMP-0003"]);
    expect(paper.totals.presentDays).toBe(3);
    expect(paper.totals.workedMinutes).toBe(1420);

    // Filter by sales department.
    const sales = await svc.getAttendanceSummary(db, { from: "2026-12-12", to: "2026-12-17", department: "فروش" });
    expect(sales.rows.map((row) => row.code)).toEqual(["EMP-0002"]);
    expect(sales.totals.leaveDays).toBe(2);

    // Filter by employee and a single day.
    const single = await svc.getAttendanceSummary(db, {
      from: "2026-12-12",
      to: "2026-12-12",
      employeeId: empA,
    });
    expect(single.rows).toHaveLength(1);
    expect(single.totals).toMatchObject({ presentDays: 1, workedMinutes: 460, lateMinutes: 10, overtimeMinutes: 20 });

    // A range with no data gives rows with zeros.
    const empty = await svc.getAttendanceSummary(db, { from: "2026-06-01", to: "2026-06-05", employeeId: empA });
    expect(empty.rows[0].presentDays).toBe(0);
    expect(empty.totals.workedMinutes).toBe(0);

    // Bad ranges.
    await expectAppError(
      svc.getAttendanceSummary(db, { from: "2026-12-17", to: "2026-12-12" }),
      "تاریخ شروع نباید بعد از تاریخ پایان باشد",
    );
    await expectAppError(svc.getAttendanceSummary(db, { from: "bad", to: "2026-12-17" }), "بازه تاریخ");
  });

  it("exports the attendance summary as CSV", async () => {
    const summary = await svc.getAttendanceSummary(db, { from: "2026-12-12", to: "2026-12-17" });
    const csv = await svc.exportAttendanceCsv(db, { from: "2026-12-12", to: "2026-12-17" });
    expect(csv).toBe(attendanceSummaryCsv(summary));
    // UTF-8 BOM for Excel and a CRLF at every line end.
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("کد کارمند");
    expect(lines[0]).toContain("جمع ساعت کار");
    // E1: 1420 minutes = 23:40, late 10, overtime 20.
    expect(lines[1]).toBe("EMP-0001,مریم احمدی,چاپ,2026-12-12,2026-12-17,3,0,1,0,1,23:40,10,20");
    // E2: 435 minutes = 07:15.
    expect(lines[2]).toBe("EMP-0002,رضا کریمی,فروش,2026-12-12,2026-12-17,1,0,0,2,0,07:15,5,0");
    // Filtered CSV has only the matching employee.
    const filtered = await svc.exportAttendanceCsv(db, {
      from: "2026-12-12",
      to: "2026-12-17",
      department: "فروش",
    });
    const filteredLines = filtered.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(filteredLines).toHaveLength(2);
    expect(filteredLines[1]).toContain("EMP-0002");
    // A quoted cell: commas in the department name get quotes.
    expect(attendanceSummaryCsv({
      from: "2026-12-12",
      to: "2026-12-17",
      rows: [
        {
          employeeId: "x",
          code: "EMP-9999",
          fullName: "تست, تست",
          department: "چاپ",
          presentDays: 1,
          missionDays: 0,
          absentDays: 0,
          leaveDays: 0,
          offDays: 0,
          workedMinutes: 60,
          lateMinutes: 0,
          overtimeMinutes: 0,
        },
      ],
      totals: {
        presentDays: 1,
        missionDays: 0,
        absentDays: 0,
        leaveDays: 0,
        offDays: 0,
        workedMinutes: 60,
        lateMinutes: 0,
        overtimeMinutes: 0,
      },
    })).toContain('"تست, تست"');
  });

  it("gives today's attendance stats and pending leave count", async () => {
    const saturday = await svc.getAttendanceTodayStats(db, "2026-12-12");
    expect(saturday).toEqual({
      date: "2026-12-12",
      presentCount: 2,
      absentCount: 0,
      leaveCount: 0,
      offCount: 0,
      pendingLeaves: 1,
    });

    // Tuesday 2026-12-15: E1 present, E2 on approved leave.
    const tuesday = await svc.getAttendanceTodayStats(db, "2026-12-15");
    expect(tuesday).toMatchObject({ presentCount: 1, absentCount: 0, leaveCount: 1, offCount: 0, pendingLeaves: 1 });

    // Thursday 2026-12-17: E1 has an off record, E2 has no shift and no record → both off.
    const thursday = await svc.getAttendanceTodayStats(db, "2026-12-17");
    expect(thursday).toMatchObject({ presentCount: 0, absentCount: 0, leaveCount: 0, offCount: 2, pendingLeaves: 1 });

    // A day with a shift and no record counts as absent.
    const tomorrow = await svc.getAttendanceTodayStats(db, "2026-12-13");
    // E1 has the morning shift and no record on the 27th; E2 has no shift and no record.
    expect(tomorrow).toMatchObject({ presentCount: 0, absentCount: 1, leaveCount: 0, offCount: 1 });

    // Default date is today.
    expect((await svc.getAttendanceTodayStats(db)).date).toBe(todayIsoDate());
  });
});
