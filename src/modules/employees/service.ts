import { and, asc, count, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../../db/client";
import { toCsv } from "../../lib/csv";
import {
  addDaysIso,
  formatJalaliDate,
  isIsoDate,
  jalaliMonthStart,
  jalaliYearMonthKey,
  todayIsoDate,
} from "../../lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { users } from "../auth/schema";
import { toLatinDigits } from "../customers/validation";
import { getStorage, generateStorageKey, type StorageDriver } from "../files/storage";
import { productionStations } from "../production/schema";
import {
  computeAttendanceMetrics,
  eachDate,
  inclusiveDays,
  minutesToClock,
  normalizeTime,
  shiftLengthMinutes,
  weekDates,
  weekStartOf,
  weekdayLabel,
  weekdayOf,
  type ShiftLike,
} from "./attendance";
import {
  attendanceRecords,
  employees,
  employeeCounters,
  leaveRequests,
  shiftAssignments,
  shiftPatterns,
  type AttendanceRecordRow,
  type EmployeeRow,
  type ShiftPatternRow,
} from "./schema";
import {
  DEPARTMENT_SUGGESTIONS,
  attendanceStatusLabel,
  normalizeWeekStart,
  validateAttendanceInput,
  validateEmployeeInput,
  validateLeaveDecision,
  validateLeaveInput,
  validatePhotoContent,
  validateShiftPatternInput,
  type AttendanceFormRaw,
  type EmployeeFormRaw,
  type LeaveFormRaw,
  type LeaveStatus,
  type ShiftPatternFormRaw,
  type WeekShiftEntry,
} from "./validation";

export type EmployeeActor = { id: string; fullName: string; permissions: readonly string[] };
export type EmployeePermission = "employees.view" | "employees.manage" | "attendance.record";

// ---------- types ----------

export type EmployeeListItem = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  fullName: string;
  position: string;
  department: string | null;
  mobile: string | null;
  employmentType: string;
  isActive: boolean;
  stationName: string | null;
  hasPhoto: boolean;
  userName: string | null;
};

export type EmployeeListParams = {
  q?: string;
  department?: string;
  status?: string;
  page?: number;
  pageSize?: number;
};

export type EmployeeListResult = {
  items: EmployeeListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type EmployeeStats = {
  total: number;
  active: number;
  inactive: number;
};

export type EmployeeDetail = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  fullName: string;
  nationalId: string | null;
  birthDate: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  position: string;
  department: string | null;
  stationId: string | null;
  stationName: string | null;
  hireDate: string;
  employmentType: string;
  baseSalary: number | null;
  bankAccount: string | null;
  isActive: boolean;
  notes: string | null;
  hasPhoto: boolean;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type EmployeeOption = {
  id: string;
  code: string;
  fullName: string;
  department: string | null;
  isActive: boolean;
};

export type StationOption = { id: string; name: string; isActive: boolean };
export type UserOption = { id: string; fullName: string; email: string; isActive: boolean };

export type ShiftPatternOption = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  color: string;
  isNight: boolean;
  lengthMinutes: number;
};

export type ShiftPatternItem = ShiftPatternOption & { usageCount: number };

export type WeekShiftRow = {
  employeeId: string;
  code: string;
  fullName: string;
  department: string | null;
  isActive: boolean;
  cells: Array<string | null>;
};

export type WeekShiftsView = {
  weekStart: string;
  weekEnd: string;
  days: Array<{ date: string; weekday: number; label: string }>;
  shifts: ShiftPatternOption[];
  rows: WeekShiftRow[];
  previousWeekCount: number;
};

export type WeekDayShift = {
  date: string;
  weekday: number;
  label: string;
  shift: ShiftPatternOption | null;
};

export type AttendanceRecordItem = {
  id: string;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
  lateMinutes: number;
  overtimeMinutes: number;
  workedMinutes: number;
  note: string | null;
  recordedByName: string | null;
};

export type ApprovedLeaveInfo = {
  id: string;
  type: string;
  fromDate: string;
  toDate: string;
};

export type DayBoardRow = {
  employeeId: string;
  code: string;
  fullName: string;
  position: string;
  department: string | null;
  isActive: boolean;
  shift: ShiftPatternOption | null;
  record: AttendanceRecordItem | null;
  leave: ApprovedLeaveInfo | null;
  /** present / leave / absent / off / mission, or "none" when nothing is recorded. */
  effectiveStatus: string;
};

export type DayBoard = {
  date: string;
  weekdayLabel: string;
  isWeekend: boolean;
  rows: DayBoardRow[];
};

export type AttendanceSaveResult = {
  employeeId: string;
  workDate: string;
  shiftName: string | null;
  lateMinutes: number;
  overtimeMinutes: number;
  workedMinutes: number;
};

export type AttendanceForEdit = {
  employeeId: string;
  fullName: string;
  workDate: string;
  shift: ShiftPatternOption | null;
  record: AttendanceRecordItem | null;
  leave: ApprovedLeaveInfo | null;
};

export type LeaveItem = {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  type: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string | null;
  status: LeaveStatus;
  decidedByName: string | null;
  decidedAt: Date | null;
  createdByName: string | null;
  createdAt: Date;
};

export type LeaveListParams = {
  employeeId?: string;
  status?: string;
  page?: number;
  pageSize?: number;
};

export type LeaveListResult = {
  items: LeaveItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type AttendanceSummaryRow = {
  employeeId: string;
  code: string;
  fullName: string;
  department: string | null;
  presentDays: number;
  missionDays: number;
  absentDays: number;
  leaveDays: number;
  offDays: number;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
};

export type AttendanceSummary = {
  from: string;
  to: string;
  rows: AttendanceSummaryRow[];
  totals: Omit<AttendanceSummaryRow, "employeeId" | "code" | "fullName" | "department">;
};

export type AttendanceSummaryParams = {
  from: string;
  to: string;
  employeeId?: string;
  department?: string;
};

export type AttendanceTodayStats = {
  date: string;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  offCount: number;
  pendingLeaves: number;
};

export type EmployeeMonthSummary = {
  from: string;
  to: string;
  row: AttendanceSummaryRow;
};

// ---------- helpers ----------

function assertCan(actor: EmployeeActor, permission: EmployeePermission): void {
  if (!hasPermission(actor.permissions, permission)) throw new AppError("شما به این کار دسترسی ندارید.");
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Current clock time in Tehran as «HH:MM». */
export function tehranNowTime(now: Date = new Date()): string {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return normalizeTime(formatted) ?? "00:00";
}

function fullNameOf(row: { firstName: string; lastName: string }): string {
  return `${row.firstName} ${row.lastName}`.trim();
}

function toShiftOption(row: ShiftPatternRow): ShiftPatternOption {
  const shift: ShiftLike = {
    startTime: row.startTime,
    endTime: row.endTime,
    breakMinutes: row.breakMinutes,
  };
  const length = shiftLengthMinutes(shift);
  return {
    id: row.id,
    name: row.name,
    startTime: row.startTime,
    endTime: row.endTime,
    breakMinutes: row.breakMinutes,
    color: row.color,
    isNight: length > 0 && row.endTime <= row.startTime,
    lengthMinutes: length,
  };
}

type LoadedEmployee = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  position: string;
  department: string | null;
  isActive: boolean;
};

async function assertEmployeeExists(db: Db, employeeId: string): Promise<LoadedEmployee> {
  const [row] = await db
    .select({
      id: employees.id,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      position: employees.position,
      department: employees.department,
      isActive: employees.isActive,
    })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .limit(1);
  if (!row) throw new AppError("کارمند پیدا نشد.");
  return row;
}

async function assertStationExists(db: Db, stationId: string | null): Promise<void> {
  if (!stationId) return;
  const [row] = await db
    .select({ id: productionStations.id })
    .from(productionStations)
    .where(eq(productionStations.id, stationId))
    .limit(1);
  if (!row) throw new AppError("ایستگاه کاری انتخاب‌شده پیدا نشد.");
}

async function assertUserAvailable(db: Db, userId: string | null, excludeEmployeeId?: string): Promise<void> {
  if (!userId) return;
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new AppError("کاربر انتخاب‌شده پیدا نشد.");
  const conditions: SQL[] = [eq(employees.userId, userId)];
  if (excludeEmployeeId) conditions.push(ne(employees.id, excludeEmployeeId));
  const [existing] = await db
    .select({ code: employees.code })
    .from(employees)
    .where(and(...conditions))
    .limit(1);
  if (existing) throw new AppError(`این کاربر به کارمند دیگری (${existing.code}) وصل است.`);
}

async function nextEmployeeCode(tx: Db): Promise<string> {
  const [row] = await tx
    .insert(employeeCounters)
    .values({ name: "employee", lastNumber: 1 })
    .onConflictDoUpdate({
      target: employeeCounters.name,
      set: { lastNumber: sql`${employeeCounters.lastNumber} + 1` },
    })
    .returning();
  return `EMP-${String(row.lastNumber).padStart(4, "0")}`;
}

async function getShiftPatternRow(db: Db, shiftId: string): Promise<ShiftPatternRow | null> {
  const [row] = await db.select().from(shiftPatterns).where(eq(shiftPatterns.id, shiftId)).limit(1);
  return row ?? null;
}

/** Shift of one employee on one date (assignment of the week of that date, or null = تعطیل). */
export async function getShiftForDate(
  db: Db,
  employeeId: string,
  date: string,
): Promise<ShiftPatternOption | null> {
  const [row] = await db
    .select({ pattern: shiftPatterns })
    .from(shiftAssignments)
    .innerJoin(shiftPatterns, eq(shiftAssignments.shiftId, shiftPatterns.id))
    .where(
      and(
        eq(shiftAssignments.employeeId, employeeId),
        eq(shiftAssignments.weekStart, weekStartOf(date)),
        eq(shiftAssignments.weekday, weekdayOf(date)),
      ),
    )
    .limit(1);
  return row ? toShiftOption(row.pattern) : null;
}

type LeaveSpan = { id: string; employeeId: string; type: string; fromDate: string; toDate: string };

async function loadApprovedLeaves(
  db: Db,
  from: string,
  to: string,
  employeeId?: string,
): Promise<LeaveSpan[]> {
  const conditions: SQL[] = [
    eq(leaveRequests.status, "approved"),
    lte(leaveRequests.fromDate, to),
    gte(leaveRequests.toDate, from),
  ];
  if (employeeId) conditions.push(eq(leaveRequests.employeeId, employeeId));
  return db
    .select({
      id: leaveRequests.id,
      employeeId: leaveRequests.employeeId,
      type: leaveRequests.type,
      fromDate: leaveRequests.fromDate,
      toDate: leaveRequests.toDate,
    })
    .from(leaveRequests)
    .where(and(...conditions));
}

function leaveForDate(leaves: LeaveSpan[], employeeId: string, date: string): LeaveSpan | null {
  return (
    leaves.find(
      (leave) => leave.employeeId === employeeId && leave.fromDate <= date && leave.toDate >= date,
    ) ?? null
  );
}

// ---------- employees ----------

export async function listEmployees(
  db: Db,
  params: EmployeeListParams = {},
): Promise<EmployeeListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];
  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needles = [...new Set([q, toLatinDigits(q)])].map((text) => `%${escapeLike(text)}%`);
    const parts = needles.flatMap((needle) => [
      ilike(employees.code, needle),
      ilike(employees.firstName, needle),
      ilike(employees.lastName, needle),
      ilike(employees.nationalId, needle),
      ilike(employees.mobile, needle),
      ilike(employees.position, needle),
      ilike(employees.department, needle),
      ilike(employees.email, needle),
      sql`(${employees.firstName} || ' ' || ${employees.lastName}) ilike ${needle}`,
    ]);
    conditions.push(or(...parts)!);
  }
  const department = (params.department ?? "").trim();
  if (department !== "") conditions.push(eq(employees.department, department));
  if (params.status === "active") conditions.push(eq(employees.isActive, true));
  if (params.status === "inactive") conditions.push(eq(employees.isActive, false));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db.select({ n: count() }).from(employees).where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: employees.id,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      position: employees.position,
      department: employees.department,
      mobile: employees.mobile,
      employmentType: employees.employmentType,
      isActive: employees.isActive,
      photoKey: employees.photoKey,
      stationName: productionStations.name,
      userName: users.fullName,
    })
    .from(employees)
    .leftJoin(productionStations, eq(employees.stationId, productionStations.id))
    .leftJoin(users, eq(employees.userId, users.id))
    .where(where)
    .orderBy(asc(employees.code))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map((row) => ({
      id: row.id,
      code: row.code,
      firstName: row.firstName,
      lastName: row.lastName,
      fullName: fullNameOf(row),
      position: row.position,
      department: row.department,
      mobile: row.mobile,
      employmentType: row.employmentType,
      isActive: row.isActive,
      stationName: row.stationName ?? null,
      hasPhoto: Boolean(row.photoKey),
      userName: row.userName ?? null,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getEmployeeStats(db: Db): Promise<EmployeeStats> {
  const [row] = await db
    .select({
      total: count(),
      active: sql<string>`count(*) filter (where ${employees.isActive})`,
    })
    .from(employees);
  const total = Number(row?.total ?? 0);
  const active = Number(row?.active ?? 0);
  return { total, active, inactive: total - active };
}

export async function getEmployee(db: Db, employeeId: string): Promise<EmployeeDetail | null> {
  const [row] = await db
    .select({
      employee: employees,
      stationName: productionStations.name,
      userName: users.fullName,
      userEmail: users.email,
    })
    .from(employees)
    .leftJoin(productionStations, eq(employees.stationId, productionStations.id))
    .leftJoin(users, eq(employees.userId, users.id))
    .where(eq(employees.id, employeeId))
    .limit(1);
  if (!row) return null;
  const e = row.employee;
  return {
    id: e.id,
    code: e.code,
    firstName: e.firstName,
    lastName: e.lastName,
    fullName: fullNameOf(e),
    nationalId: e.nationalId,
    birthDate: e.birthDate,
    phone: e.phone,
    mobile: e.mobile,
    email: e.email,
    address: e.address,
    position: e.position,
    department: e.department,
    stationId: e.stationId,
    stationName: row.stationName ?? null,
    hireDate: e.hireDate,
    employmentType: e.employmentType,
    baseSalary: e.baseSalary,
    bankAccount: e.bankAccount,
    isActive: e.isActive,
    notes: e.notes,
    hasPhoto: Boolean(e.photoKey),
    userId: e.userId,
    userName: row.userName ?? null,
    userEmail: row.userEmail ?? null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

/** The employee profile linked to a system user (if any). */
export async function getEmployeeByUserId(
  db: Db,
  userId: string,
): Promise<{ id: string; code: string; fullName: string } | null> {
  const [row] = await db
    .select({ id: employees.id, code: employees.code, firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(eq(employees.userId, userId))
    .limit(1);
  return row ? { id: row.id, code: row.code, fullName: fullNameOf(row) } : null;
}

export async function listEmployeeOptions(db: Db): Promise<EmployeeOption[]> {
  const rows = await db
    .select({
      id: employees.id,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      department: employees.department,
      isActive: employees.isActive,
    })
    .from(employees)
    .orderBy(asc(employees.code));
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    fullName: fullNameOf(row),
    department: row.department,
    isActive: row.isActive,
  }));
}

export async function listStationOptions(db: Db): Promise<StationOption[]> {
  return db
    .select({ id: productionStations.id, name: productionStations.name, isActive: productionStations.isActive })
    .from(productionStations)
    .orderBy(asc(productionStations.name));
}

export async function listUserOptions(db: Db): Promise<UserOption[]> {
  return db
    .select({ id: users.id, fullName: users.fullName, email: users.email, isActive: users.isActive })
    .from(users)
    .orderBy(asc(users.fullName));
}

export async function listDepartmentSuggestions(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ department: employees.department })
    .from(employees)
    .where(sql`${employees.department} is not null`);
  const set = new Set<string>();
  for (const item of DEPARTMENT_SUGGESTIONS) set.add(item);
  for (const row of rows) if (row.department) set.add(row.department);
  return [...set].sort((a, b) => a.localeCompare(b, "fa"));
}

export async function createEmployee(
  db: Db,
  actor: EmployeeActor,
  raw: EmployeeFormRaw,
): Promise<{ id: string; code: string }> {
  assertCan(actor, "employees.manage");
  const today = todayIsoDate();
  const data = validateEmployeeInput(raw, today);
  await assertStationExists(db, data.stationId);
  await assertUserAvailable(db, data.userId);

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const code = await nextEmployeeCode(t);
    const [created] = await tx
      .insert(employees)
      .values({
        code,
        firstName: data.firstName,
        lastName: data.lastName,
        nationalId: data.nationalId,
        birthDate: data.birthDate,
        phone: data.phone,
        mobile: data.mobile,
        email: data.email,
        address: data.address,
        position: data.position,
        department: data.department,
        stationId: data.stationId,
        hireDate: data.hireDate,
        employmentType: data.employmentType,
        baseSalary: data.baseSalary,
        bankAccount: data.bankAccount,
        isActive: data.isActive,
        notes: data.notes,
        userId: data.userId,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();
    return { id: created.id, code: created.code };
  });
}

export async function updateEmployee(
  db: Db,
  actor: EmployeeActor,
  employeeId: string,
  raw: EmployeeFormRaw,
): Promise<{ id: string; code: string }> {
  assertCan(actor, "employees.manage");
  const existing = await assertEmployeeExists(db, employeeId);
  const data = validateEmployeeInput(raw, todayIsoDate());
  await assertStationExists(db, data.stationId);
  await assertUserAvailable(db, data.userId, employeeId);

  await db
    .update(employees)
    .set({
      firstName: data.firstName,
      lastName: data.lastName,
      nationalId: data.nationalId,
      birthDate: data.birthDate,
      phone: data.phone,
      mobile: data.mobile,
      email: data.email,
      address: data.address,
      position: data.position,
      department: data.department,
      stationId: data.stationId,
      hireDate: data.hireDate,
      employmentType: data.employmentType,
      baseSalary: data.baseSalary,
      bankAccount: data.bankAccount,
      isActive: data.isActive,
      notes: data.notes,
      userId: data.userId,
      updatedBy: actor.id,
      updatedAt: new Date(),
    })
    .where(eq(employees.id, employeeId));

  return { id: employeeId, code: existing.code };
}

export type PhotoInput = { size: number; buffer: Uint8Array };

export async function setEmployeePhoto(
  db: Db,
  actor: EmployeeActor,
  employeeId: string,
  input: PhotoInput,
  storage: StorageDriver = getStorage(),
): Promise<void> {
  assertCan(actor, "employees.manage");
  const [row] = await db
    .select({ id: employees.id, photoKey: employees.photoKey })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .limit(1);
  if (!row) throw new AppError("کارمند پیدا نشد.");

  const type = validatePhotoContent({ size: input.size, buffer: input.buffer });
  const key = generateStorageKey();
  await storage.put(key, input.buffer, type.mime);
  await db
    .update(employees)
    .set({ photoKey: key, photoMime: type.mime, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(employees.id, employeeId));
  if (row.photoKey) await storage.delete(row.photoKey).catch(() => undefined);
}

export async function removeEmployeePhoto(
  db: Db,
  actor: EmployeeActor,
  employeeId: string,
  storage: StorageDriver = getStorage(),
): Promise<void> {
  assertCan(actor, "employees.manage");
  const [row] = await db
    .select({ id: employees.id, photoKey: employees.photoKey })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .limit(1);
  if (!row) throw new AppError("کارمند پیدا نشد.");
  await db
    .update(employees)
    .set({ photoKey: null, photoMime: null, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(employees.id, employeeId));
  if (row.photoKey) await storage.delete(row.photoKey).catch(() => undefined);
}

export async function getEmployeePhoto(
  db: Db,
  actor: EmployeeActor,
  employeeId: string,
  storage: StorageDriver = getStorage(),
): Promise<{ data: Uint8Array; mime: string } | null> {
  assertCan(actor, "employees.view");
  const [row] = await db
    .select({ photoKey: employees.photoKey, photoMime: employees.photoMime })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .limit(1);
  if (!row || !row.photoKey) return null;
  try {
    const data = await storage.get(row.photoKey);
    return { data, mime: row.photoMime || "image/jpeg" };
  } catch {
    return null;
  }
}

// ---------- shift patterns ----------

export async function listShiftPatterns(db: Db): Promise<ShiftPatternItem[]> {
  const rows = await db
    .select({ pattern: shiftPatterns, usageCount: count(shiftAssignments.id) })
    .from(shiftPatterns)
    .leftJoin(shiftAssignments, eq(shiftAssignments.shiftId, shiftPatterns.id))
    .groupBy(shiftPatterns.id)
    .orderBy(asc(shiftPatterns.startTime), asc(shiftPatterns.name));
  return rows.map((row) => ({ ...toShiftOption(row.pattern), usageCount: Number(row.usageCount) }));
}

export async function getShiftPattern(db: Db, shiftId: string): Promise<ShiftPatternItem | null> {
  const items = await listShiftPatterns(db);
  return items.find((item) => item.id === shiftId) ?? null;
}

export async function createShiftPattern(
  db: Db,
  actor: EmployeeActor,
  raw: ShiftPatternFormRaw,
): Promise<{ id: string }> {
  assertCan(actor, "employees.manage");
  const data = validateShiftPatternInput(raw);
  const [existing] = await db
    .select({ id: shiftPatterns.id })
    .from(shiftPatterns)
    .where(eq(shiftPatterns.name, data.name))
    .limit(1);
  if (existing) throw new AppError("نام الگوی شیفت تکراری است.");

  const [created] = await db
    .insert(shiftPatterns)
    .values({ ...data, createdBy: actor.id, updatedBy: actor.id })
    .returning();
  return { id: created.id };
}

export async function updateShiftPattern(
  db: Db,
  actor: EmployeeActor,
  shiftId: string,
  raw: ShiftPatternFormRaw,
): Promise<{ id: string }> {
  assertCan(actor, "employees.manage");
  const existing = await getShiftPatternRow(db, shiftId);
  if (!existing) throw new AppError("الگوی شیفت پیدا نشد.");
  const data = validateShiftPatternInput(raw);
  const [duplicate] = await db
    .select({ id: shiftPatterns.id })
    .from(shiftPatterns)
    .where(and(eq(shiftPatterns.name, data.name), ne(shiftPatterns.id, shiftId)))
    .limit(1);
  if (duplicate) throw new AppError("نام الگوی شیفت تکراری است.");

  await db
    .update(shiftPatterns)
    .set({ ...data, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(shiftPatterns.id, shiftId));
  return { id: shiftId };
}

export async function deleteShiftPattern(db: Db, actor: EmployeeActor, shiftId: string): Promise<void> {
  assertCan(actor, "employees.manage");
  const existing = await getShiftPatternRow(db, shiftId);
  if (!existing) throw new AppError("الگوی شیفت پیدا نشد.");
  const [used] = await db
    .select({ n: count() })
    .from(shiftAssignments)
    .where(eq(shiftAssignments.shiftId, shiftId));
  if (Number(used?.n ?? 0) > 0) {
    throw new AppError("این شیفت در تخصیص هفته‌ها استفاده شده و حذف نمی‌شود.");
  }
  await db.delete(shiftPatterns).where(eq(shiftPatterns.id, shiftId));
}

// ---------- weekly shifts ----------

export async function getWeekShifts(
  db: Db,
  options: { weekStart?: string } = {},
): Promise<WeekShiftsView> {
  const weekStart = normalizeWeekStart(options.weekStart) || weekStartOf(todayIsoDate());
  const weekEnd = addDaysIso(weekStart, 6);
  const days = weekDates(weekStart).map((day) => ({
    date: day.date,
    weekday: day.weekday,
    label: weekdayLabel(day.weekday),
  }));

  const patterns = (await listShiftPatterns(db)).map(({ usageCount: _usage, ...pattern }) => pattern);
  const employeeRows = await db
    .select({
      id: employees.id,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      department: employees.department,
      isActive: employees.isActive,
    })
    .from(employees)
    .orderBy(asc(employees.code));

  const assignmentRows = await db
    .select({
      employeeId: shiftAssignments.employeeId,
      weekday: shiftAssignments.weekday,
      shiftId: shiftAssignments.shiftId,
    })
    .from(shiftAssignments)
    .where(eq(shiftAssignments.weekStart, weekStart));

  const cellMap = new Map<string, string>();
  for (const row of assignmentRows) cellMap.set(`${row.employeeId}:${row.weekday}`, row.shiftId);

  const [prev] = await db
    .select({ n: count() })
    .from(shiftAssignments)
    .where(eq(shiftAssignments.weekStart, addDaysIso(weekStart, -7)));

  return {
    weekStart,
    weekEnd,
    days,
    shifts: patterns,
    rows: employeeRows.map((row) => ({
      employeeId: row.id,
      code: row.code,
      fullName: fullNameOf(row),
      department: row.department,
      isActive: row.isActive,
      cells: days.map((day) => cellMap.get(`${row.id}:${day.weekday}`) ?? null),
    })),
    previousWeekCount: Number(prev?.n ?? 0),
  };
}

export async function saveWeekShifts(
  db: Db,
  actor: EmployeeActor,
  weekStartRaw: string,
  entries: WeekShiftEntry[],
): Promise<{ saved: number }> {
  assertCan(actor, "employees.manage");
  const weekStart = normalizeWeekStart(weekStartRaw);
  if (!weekStart) throw new AppError("هفته انتخاب‌شده معتبر نیست.");

  // Keep the last entry of every (employee, weekday) pair.
  const unique = new Map<string, WeekShiftEntry>();
  for (const entry of entries) unique.set(`${entry.employeeId}:${entry.weekday}`, entry);
  const clean = [...unique.values()];
  const withShift = clean.filter((entry): entry is WeekShiftEntry & { shiftId: string } => entry.shiftId !== null);

  const employeeIds = [...new Set(clean.map((entry) => entry.employeeId))];
  if (employeeIds.length > 0) {
    const found = await db
      .select({ id: employees.id })
      .from(employees)
      .where(inArray(employees.id, employeeIds));
    if (found.length !== employeeIds.length) throw new AppError("کارمند انتخاب‌شده پیدا نشد.");
  }
  const shiftIds = [...new Set(withShift.map((entry) => entry.shiftId))];
  if (shiftIds.length > 0) {
    const found = await db
      .select({ id: shiftPatterns.id })
      .from(shiftPatterns)
      .where(inArray(shiftPatterns.id, shiftIds));
    if (found.length !== shiftIds.length) throw new AppError("شیفت انتخاب‌شده پیدا نشد.");
  }

  await db.transaction(async (tx) => {
    await tx.delete(shiftAssignments).where(eq(shiftAssignments.weekStart, weekStart));
    if (withShift.length > 0) {
      await tx.insert(shiftAssignments).values(
        withShift.map((entry) => ({
          employeeId: entry.employeeId,
          weekStart,
          weekday: entry.weekday,
          shiftId: entry.shiftId,
          createdBy: actor.id,
        })),
      );
    }
  });

  return { saved: withShift.length };
}

export async function copyPreviousWeek(
  db: Db,
  actor: EmployeeActor,
  weekStartRaw: string,
): Promise<{ copied: number }> {
  assertCan(actor, "employees.manage");
  const weekStart = normalizeWeekStart(weekStartRaw);
  if (!weekStart) throw new AppError("هفته انتخاب‌شده معتبر نیست.");
  const previous = addDaysIso(weekStart, -7);
  const previousRows = await db
    .select({
      employeeId: shiftAssignments.employeeId,
      weekday: shiftAssignments.weekday,
      shiftId: shiftAssignments.shiftId,
    })
    .from(shiftAssignments)
    .where(eq(shiftAssignments.weekStart, previous));
  if (previousRows.length === 0) throw new AppError("هفته قبل شیفتی برای کپی ندارد.");

  // Ignore employees that no longer exist and shifts that were deleted meanwhile.
  const existingEmployees = new Set(
    (
      await db
        .select({ id: employees.id })
        .from(employees)
        .where(inArray(employees.id, [...new Set(previousRows.map((row) => row.employeeId))]))
    ).map((row) => row.id),
  );
  const existingShifts = new Set(
    (
      await db
        .select({ id: shiftPatterns.id })
        .from(shiftPatterns)
        .where(inArray(shiftPatterns.id, [...new Set(previousRows.map((row) => row.shiftId))]))
    ).map((row) => row.id),
  );
  const copies = previousRows.filter(
    (row) => existingEmployees.has(row.employeeId) && existingShifts.has(row.shiftId),
  );
  if (copies.length === 0) throw new AppError("هفته قبل شیفتی برای کپی ندارد.");

  await db.transaction(async (tx) => {
    await tx.delete(shiftAssignments).where(eq(shiftAssignments.weekStart, weekStart));
    await tx.insert(shiftAssignments).values(
      copies.map((row) => ({
        employeeId: row.employeeId,
        weekStart,
        weekday: row.weekday,
        shiftId: row.shiftId,
        createdBy: actor.id,
      })),
    );
  });

  return { copied: copies.length };
}

export async function getEmployeeWeekShifts(
  db: Db,
  employeeId: string,
  weekStartRaw?: string,
): Promise<{ weekStart: string; weekEnd: string; days: WeekDayShift[] }> {
  const weekStart = normalizeWeekStart(weekStartRaw) || weekStartOf(todayIsoDate());
  const weekEnd = addDaysIso(weekStart, 6);
  const rows = await db
    .select({ weekday: shiftAssignments.weekday, pattern: shiftPatterns })
    .from(shiftAssignments)
    .innerJoin(shiftPatterns, eq(shiftAssignments.shiftId, shiftPatterns.id))
    .where(and(eq(shiftAssignments.employeeId, employeeId), eq(shiftAssignments.weekStart, weekStart)));
  const map = new Map(rows.map((row) => [row.weekday, toShiftOption(row.pattern)]));
  return {
    weekStart,
    weekEnd,
    days: weekDates(weekStart).map((day) => ({
      date: day.date,
      weekday: day.weekday,
      label: weekdayLabel(day.weekday),
      shift: map.get(day.weekday) ?? null,
    })),
  };
}

// ---------- attendance ----------

function recordToItem(row: AttendanceRecordRow): AttendanceRecordItem {
  return {
    id: row.id,
    status: row.status,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    lateMinutes: row.lateMinutes,
    overtimeMinutes: row.overtimeMinutes,
    workedMinutes: row.workedMinutes,
    note: row.note,
    recordedByName: row.recordedByName,
  };
}

export async function getDayBoard(db: Db, dateRaw?: string): Promise<DayBoard> {
  const date = isIsoDate(dateRaw ?? "") ? (dateRaw as string) : todayIsoDate();
  const weekStart = weekStartOf(date);
  const weekday = weekdayOf(date);

  const employeeRows = await db
    .select({
      id: employees.id,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      position: employees.position,
      department: employees.department,
      isActive: employees.isActive,
    })
    .from(employees)
    .orderBy(asc(employees.code));

  const recordRows = await db
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.workDate, date));
  const recordMap = new Map(recordRows.map((row) => [row.employeeId, row]));

  const assignmentRows = await db
    .select({ employeeId: shiftAssignments.employeeId, pattern: shiftPatterns })
    .from(shiftAssignments)
    .innerJoin(shiftPatterns, eq(shiftAssignments.shiftId, shiftPatterns.id))
    .where(and(eq(shiftAssignments.weekStart, weekStart), eq(shiftAssignments.weekday, weekday)));
  const shiftMap = new Map(assignmentRows.map((row) => [row.employeeId, toShiftOption(row.pattern)]));

  const leaves = await loadApprovedLeaves(db, date, date);
  const leaveMap = new Map(leaves.map((leave) => [leave.employeeId, leave]));

  // Active employees, plus inactive ones that have a record or a shift on that day.
  const visible = employeeRows.filter(
    (row) => row.isActive || recordMap.has(row.id) || shiftMap.has(row.id),
  );

  const rows: DayBoardRow[] = visible.map((row) => {
    const record = recordMap.get(row.id);
    const shift = shiftMap.get(row.id) ?? null;
    const leave = leaveMap.get(row.id);
    const effectiveStatus = leave ? "leave" : record ? record.status : "none";
    return {
      employeeId: row.id,
      code: row.code,
      fullName: fullNameOf(row),
      position: row.position,
      department: row.department,
      isActive: row.isActive,
      shift,
      record: record ? recordToItem(record) : null,
      leave: leave ? { id: leave.id, type: leave.type, fromDate: leave.fromDate, toDate: leave.toDate } : null,
      effectiveStatus,
    };
  });

  return {
    date,
    weekdayLabel: weekdayLabel(weekday),
    isWeekend: weekday === 6,
    rows,
  };
}

async function upsertAttendance(
  db: Db,
  actor: EmployeeActor,
  input: {
    employeeId: string;
    workDate: string;
    status: string;
    checkIn: string | null;
    checkOut: string | null;
    note: string | null;
    shift: ShiftPatternOption | null;
    metrics: { lateMinutes: number; overtimeMinutes: number; workedMinutes: number };
  },
): Promise<void> {
  const now = new Date();
  await db
    .insert(attendanceRecords)
    .values({
      employeeId: input.employeeId,
      workDate: input.workDate,
      status: input.status,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      shiftId: input.shift?.id ?? null,
      lateMinutes: input.metrics.lateMinutes,
      overtimeMinutes: input.metrics.overtimeMinutes,
      workedMinutes: input.metrics.workedMinutes,
      note: input.note,
      recordedBy: actor.id,
      recordedByName: actor.fullName,
    })
    .onConflictDoUpdate({
      target: [attendanceRecords.employeeId, attendanceRecords.workDate],
      set: {
        status: input.status,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        shiftId: input.shift?.id ?? null,
        lateMinutes: input.metrics.lateMinutes,
        overtimeMinutes: input.metrics.overtimeMinutes,
        workedMinutes: input.metrics.workedMinutes,
        note: input.note,
        recordedBy: actor.id,
        recordedByName: actor.fullName,
        updatedAt: now,
      },
    });
}

async function assertNoApprovedLeave(db: Db, employeeId: string, date: string): Promise<void> {
  const leaves = await loadApprovedLeaves(db, date, date, employeeId);
  if (leaves.length > 0) {
    throw new AppError("برای این روز مرخصی تأییدشده ثبت شده است؛ اول مرخصی را رد کنید یا روز دیگری انتخاب کنید.");
  }
}

/** Creates or corrects the attendance of one employee on one day. Late/overtime come from the shift. */
export async function saveAttendanceRecord(
  db: Db,
  actor: EmployeeActor,
  raw: AttendanceFormRaw,
): Promise<AttendanceSaveResult> {
  assertCan(actor, "attendance.record");
  const data = validateAttendanceInput(raw);
  const employee = await assertEmployeeExists(db, data.employeeId);
  if (!employee.isActive) throw new AppError("کارمند غیرفعال است و حضور برایش ثبت نمی‌شود.");
  if (data.workDate > todayIsoDate()) throw new AppError("ثبت حضور برای روزهای آینده ممکن نیست.");
  if (data.status !== "leave") await assertNoApprovedLeave(db, data.employeeId, data.workDate);

  const shift = await getShiftForDate(db, data.employeeId, data.workDate);
  const metrics = computeAttendanceMetrics(shift as ShiftLike | null, {
    status: data.status,
    checkIn: data.checkIn,
    checkOut: data.checkOut,
  });
  await upsertAttendance(db, actor, {
    employeeId: data.employeeId,
    workDate: data.workDate,
    status: data.status,
    checkIn: data.checkIn,
    checkOut: data.checkOut,
    note: data.note,
    shift,
    metrics,
  });
  return {
    employeeId: data.employeeId,
    workDate: data.workDate,
    shiftName: shift?.name ?? null,
    ...metrics,
  };
}

export type PunchInput = {
  employeeId: string;
  date?: string;
  kind: "in" | "out";
  /** Test hook; the default is the current Tehran time. */
  time?: string;
};

/** Quick «ثبت ورود» / «ثبت خروج» of the day board. */
export async function quickPunch(
  db: Db,
  actor: EmployeeActor,
  input: PunchInput,
): Promise<AttendanceSaveResult> {
  assertCan(actor, "attendance.record");
  const date = isIsoDate(input.date ?? "") ? (input.date as string) : todayIsoDate();
  const time = normalizeTime(input.time ?? "") ?? normalizeTime(tehranNowTime());
  if (!time) throw new AppError("ساعت معتبر نیست.");
  if (input.kind !== "in" && input.kind !== "out") throw new AppError("نوع ثبت معتبر نیست.");

  const employee = await assertEmployeeExists(db, input.employeeId);
  if (!employee.isActive) throw new AppError("کارمند غیرفعال است و حضور برایش ثبت نمی‌شود.");
  await assertNoApprovedLeave(db, input.employeeId, date);

  const [existing] = await db
    .select()
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.employeeId, input.employeeId), eq(attendanceRecords.workDate, date)))
    .limit(1);

  if (existing && existing.status !== "present") {
    throw new AppError(
      `وضعیت این روز «${attendanceStatusLabel(existing.status)}» است؛ برای تغییر آن از «ثبت دستی» استفاده کنید.`,
    );
  }

  let checkIn = existing?.checkIn ?? null;
  let checkOut = existing?.checkOut ?? null;

  if (input.kind === "in") {
    if (checkIn) throw new AppError("ورود این روز قبلاً ثبت شده است.");
    checkIn = time;
  } else {
    if (!checkIn) throw new AppError("اول ورود را ثبت کنید، بعد خروج.");
    if (checkOut) throw new AppError("خروج این روز قبلاً ثبت شده است.");
    checkOut = time;
  }

  const shift = await getShiftForDate(db, input.employeeId, date);
  const metrics = computeAttendanceMetrics(shift as ShiftLike | null, {
    status: "present",
    checkIn,
    checkOut,
  });
  await upsertAttendance(db, actor, {
    employeeId: input.employeeId,
    workDate: date,
    status: "present",
    checkIn,
    checkOut,
    note: existing?.note ?? null,
    shift,
    metrics,
  });
  return {
    employeeId: input.employeeId,
    workDate: date,
    shiftName: shift?.name ?? null,
    ...metrics,
  };
}

export async function getAttendanceForEdit(
  db: Db,
  employeeId: string,
  dateRaw: string,
): Promise<AttendanceForEdit | null> {
  if (!employeeId || !isIsoDate(dateRaw)) return null;
  const employee = await assertEmployeeExists(db, employeeId).catch(() => null);
  if (!employee) return null;
  const [record] = await db
    .select()
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.employeeId, employeeId), eq(attendanceRecords.workDate, dateRaw)))
    .limit(1);
  const leaves = await loadApprovedLeaves(db, dateRaw, dateRaw, employeeId);
  const leave = leaves[0];
  return {
    employeeId,
    fullName: fullNameOf(employee),
    workDate: dateRaw,
    shift: await getShiftForDate(db, employeeId, dateRaw),
    record: record ? recordToItem(record) : null,
    leave: leave ? { id: leave.id, type: leave.type, fromDate: leave.fromDate, toDate: leave.toDate } : null,
  };
}

// ---------- leaves ----------

export async function createLeave(
  db: Db,
  actor: EmployeeActor,
  raw: LeaveFormRaw,
): Promise<{ id: string; days: number }> {
  assertCan(actor, "attendance.record");
  const data = validateLeaveInput(raw);
  const employee = await assertEmployeeExists(db, data.employeeId);
  if (!employee.isActive) throw new AppError("کارمند غیرفعال است.");

  const [overlap] = await db
    .select({ fromDate: leaveRequests.fromDate, toDate: leaveRequests.toDate })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.employeeId, data.employeeId),
        inArray(leaveRequests.status, ["pending", "approved"]),
        lte(leaveRequests.fromDate, data.toDate),
        gte(leaveRequests.toDate, data.fromDate),
      ),
    )
    .limit(1);
  if (overlap) {
    throw new AppError(
      `با مرخصی ثبت‌شده قبلی (${formatJalaliDate(overlap.fromDate)} تا ${formatJalaliDate(overlap.toDate)}) هم‌پوشانی دارد.`,
    );
  }

  const [created] = await db
    .insert(leaveRequests)
    .values({
      employeeId: data.employeeId,
      type: data.type,
      fromDate: data.fromDate,
      toDate: data.toDate,
      days: data.days,
      reason: data.reason,
      status: "pending",
      createdBy: actor.id,
      createdByName: actor.fullName,
    })
    .returning();
  return { id: created.id, days: created.days };
}

/** Approves or rejects a pending leave request. Needs employees.manage. */
export async function decideLeave(
  db: Db,
  actor: EmployeeActor,
  leaveId: string,
  rawDecision: string,
): Promise<{ status: "approved" | "rejected" }> {
  assertCan(actor, "employees.manage");
  const decision = validateLeaveDecision(rawDecision);
  const [leave] = await db.select().from(leaveRequests).where(eq(leaveRequests.id, leaveId)).limit(1);
  if (!leave) throw new AppError("درخواست مرخصی پیدا نشد.");
  if (leave.status !== "pending") throw new AppError("این درخواست مرخصی قبلاً بررسی شده است.");

  const now = new Date();
  await db
    .update(leaveRequests)
    .set({
      status: decision,
      decidedBy: actor.id,
      decidedByName: actor.fullName,
      decidedAt: now,
      updatedAt: now,
    })
    .where(eq(leaveRequests.id, leaveId));
  return { status: decision };
}

export async function listLeaves(
  db: Db,
  params: LeaveListParams = {},
): Promise<LeaveListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];
  if (params.employeeId) conditions.push(eq(leaveRequests.employeeId, params.employeeId));
  if (params.status === "pending" || params.status === "approved" || params.status === "rejected") {
    conditions.push(eq(leaveRequests.status, params.status));
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db.select({ n: count() }).from(leaveRequests).where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      leave: leaveRequests,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      department: employees.department,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
    .where(where)
    .orderBy(desc(leaveRequests.createdAt), desc(leaveRequests.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map(({ leave, code, firstName, lastName, department }) => ({
      id: leave.id,
      employeeId: leave.employeeId,
      employeeCode: code,
      employeeName: `${firstName} ${lastName}`.trim(),
      department,
      type: leave.type,
      fromDate: leave.fromDate,
      toDate: leave.toDate,
      days: leave.days,
      reason: leave.reason,
      status: leave.status as LeaveStatus,
      decidedByName: leave.decidedByName,
      decidedAt: leave.decidedAt,
      createdByName: leave.createdByName,
      createdAt: leave.createdAt,
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function countPendingLeaves(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(leaveRequests)
    .where(eq(leaveRequests.status, "pending"));
  return Number(row?.n ?? 0);
}

// ---------- summaries & reports ----------

function emptySummaryRow(): Omit<AttendanceSummaryRow, "employeeId" | "code" | "fullName" | "department"> {
  return {
    presentDays: 0,
    missionDays: 0,
    absentDays: 0,
    leaveDays: 0,
    offDays: 0,
    workedMinutes: 0,
    lateMinutes: 0,
    overtimeMinutes: 0,
  };
}

function addToTotals(
  totals: Omit<AttendanceSummaryRow, "employeeId" | "code" | "fullName" | "department">,
  row: Omit<AttendanceSummaryRow, "employeeId" | "code" | "fullName" | "department">,
): void {
  totals.presentDays += row.presentDays;
  totals.missionDays += row.missionDays;
  totals.absentDays += row.absentDays;
  totals.leaveDays += row.leaveDays;
  totals.offDays += row.offDays;
  totals.workedMinutes += row.workedMinutes;
  totals.lateMinutes += row.lateMinutes;
  totals.overtimeMinutes += row.overtimeMinutes;
}

/**
 * Per-employee attendance summary for an inclusive date range.
 * Approved leave days override any record of that day, show up as leave days and
 * do not add late or overtime minutes.
 */
export async function getAttendanceSummary(
  db: Db,
  params: AttendanceSummaryParams,
): Promise<AttendanceSummary> {
  const from = (params.from ?? "").trim();
  const to = (params.to ?? "").trim();
  if (!isIsoDate(from) || !isIsoDate(to)) throw new AppError("بازه تاریخ معتبر نیست.");
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");

  const conditions: SQL[] = [];
  if (params.employeeId) conditions.push(eq(employees.id, params.employeeId));
  const department = (params.department ?? "").trim();
  if (department !== "") conditions.push(eq(employees.department, department));

  const employeeRows = await db
    .select({
      id: employees.id,
      code: employees.code,
      firstName: employees.firstName,
      lastName: employees.lastName,
      department: employees.department,
    })
    .from(employees)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(employees.code));

  const employeeIds = employeeRows.map((row) => row.id);
  const recordRows =
    employeeIds.length === 0
      ? []
      : await db
          .select()
          .from(attendanceRecords)
          .where(
            and(
              inArray(attendanceRecords.employeeId, employeeIds),
              gte(attendanceRecords.workDate, from),
              lte(attendanceRecords.workDate, to),
            ),
          );
  const leaves = employeeIds.length === 0 ? [] : await loadApprovedLeaves(db, from, to);

  const recordMap = new Map<string, AttendanceRecordRow>();
  for (const row of recordRows) recordMap.set(`${row.employeeId}:${row.workDate}`, row);
  const dates = eachDate(from, to);
  const totals = emptySummaryRow();

  const rows: AttendanceSummaryRow[] = employeeRows.map((employee) => {
    const summary = emptySummaryRow();
    for (const date of dates) {
      const key = `${employee.id}:${date}`;
      if (leaveForDate(leaves, employee.id, date)) {
        summary.leaveDays += 1;
        continue;
      }
      const record = recordMap.get(key);
      if (!record) continue;
      switch (record.status) {
        case "present":
          summary.presentDays += 1;
          break;
        case "mission":
          summary.missionDays += 1;
          break;
        case "absent":
          summary.absentDays += 1;
          break;
        case "leave":
          summary.leaveDays += 1;
          break;
        case "off":
          summary.offDays += 1;
          break;
        default:
          break;
      }
      if (record.status === "present") {
        summary.workedMinutes += record.workedMinutes;
        summary.lateMinutes += record.lateMinutes;
        summary.overtimeMinutes += record.overtimeMinutes;
      }
    }
    addToTotals(totals, summary);
    return {
      employeeId: employee.id,
      code: employee.code,
      fullName: fullNameOf(employee),
      department: employee.department,
      ...summary,
    };
  });

  return { from, to, rows, totals };
}

/** Last day of the Persian month that contains the date. */
export function jalaliMonthEnd(iso: string): string {
  const key = jalaliYearMonthKey(iso);
  let current = iso;
  for (let i = 0; i < 40; i += 1) {
    const next = addDaysIso(current, 1);
    if (jalaliYearMonthKey(next) !== key) break;
    current = next;
  }
  return current;
}

export async function getEmployeeMonthSummary(
  db: Db,
  employeeId: string,
  dateInMonth?: string,
): Promise<EmployeeMonthSummary> {
  const anchor = isIsoDate(dateInMonth ?? "") ? (dateInMonth as string) : todayIsoDate();
  const from = jalaliMonthStart(anchor);
  const to = jalaliMonthEnd(anchor);
  const summary = await getAttendanceSummary(db, { from, to, employeeId });
  const row = summary.rows[0] ?? {
    employeeId,
    code: "",
    fullName: "",
    department: null,
    ...emptySummaryRow(),
  };
  return { from, to, row };
}

export function attendanceSummaryCsv(summary: AttendanceSummary): string {
  const header = [
    "کد کارمند",
    "نام و نام خانوادگی",
    "بخش",
    "از تاریخ",
    "تا تاریخ",
    "روزهای حاضر",
    "مأموریت",
    "غایب",
    "مرخصی",
    "تعطیل",
    "جمع ساعت کار",
    "جمع تأخیر (دقیقه)",
    "جمع اضافه‌کاری (دقیقه)",
  ];
  const rows = summary.rows.map((row) => [
    row.code,
    row.fullName,
    row.department ?? "",
    summary.from,
    summary.to,
    row.presentDays,
    row.missionDays,
    row.absentDays,
    row.leaveDays,
    row.offDays,
    minutesToClock(row.workedMinutes),
    row.lateMinutes,
    row.overtimeMinutes,
  ]);
  return toCsv([header, ...rows]);
}

export async function exportAttendanceCsv(db: Db, params: AttendanceSummaryParams): Promise<string> {
  return attendanceSummaryCsv(await getAttendanceSummary(db, params));
}

export async function getAttendanceTodayStats(db: Db, dateRaw?: string): Promise<AttendanceTodayStats> {
  const date = isIsoDate(dateRaw ?? "") ? (dateRaw as string) : todayIsoDate();
  const board = await getDayBoard(db, date);
  let presentCount = 0;
  let absentCount = 0;
  let leaveCount = 0;
  let offCount = 0;
  for (const row of board.rows) {
    if (row.effectiveStatus === "present" || row.effectiveStatus === "mission") presentCount += 1;
    else if (row.effectiveStatus === "leave") leaveCount += 1;
    else if (row.effectiveStatus === "absent") absentCount += 1;
    else if (row.effectiveStatus === "off") offCount += 1;
    else if (row.effectiveStatus === "none") {
      if (row.shift) absentCount += 1;
      else offCount += 1;
    }
  }
  return { date, presentCount, absentCount, leaveCount, offCount, pendingLeaves: await countPendingLeaves(db) };
}

/** Unused export kept for pages that show only counts. */
export function leaveDaysBetween(from: string, to: string): number {
  return inclusiveDays(from, to);
}
