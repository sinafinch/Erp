import {
  bigint,
  boolean,
  date,
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "../auth/schema";
import { productionStations } from "../production/schema";

/** Single-row counter for employee codes: EMP-0001, EMP-0002, ... (one sequence, no year). */
export const employeeCounters = pgTable("employee_counters", {
  name: varchar("name", { length: 30 }).primaryKey(),
  lastNumber: integer("last_number").notNull().default(0),
});

/**
 * Employees (کارمند). code is «EMP-0001» and unique.
 * employmentType: full_time (تمام‌وقت), part_time (پاره‌وقت), contract (پیمانکاری).
 * userId links the employee to a system user (optional, one-to-one).
 * photoKey/photoMime point to the object in the shared storage driver.
 */
export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 20 }).notNull().unique(),
    firstName: varchar("first_name", { length: 60 }).notNull(),
    lastName: varchar("last_name", { length: 60 }).notNull(),
    nationalId: varchar("national_id", { length: 10 }),
    birthDate: date("birth_date", { mode: "string" }),
    phone: varchar("phone", { length: 30 }),
    mobile: varchar("mobile", { length: 20 }),
    email: varchar("email", { length: 200 }),
    address: varchar("address", { length: 500 }),
    position: varchar("position", { length: 100 }).notNull(),
    department: varchar("department", { length: 100 }),
    stationId: uuid("station_id").references(() => productionStations.id, { onDelete: "set null" }),
    hireDate: date("hire_date", { mode: "string" }).notNull(),
    employmentType: varchar("employment_type", { length: 20 }).notNull().default("full_time"),
    baseSalary: bigint("base_salary", { mode: "number" }),
    bankAccount: varchar("bank_account", { length: 40 }),
    isActive: boolean("is_active").notNull().default(true),
    notes: varchar("notes", { length: 1000 }),
    photoKey: varchar("photo_key", { length: 80 }),
    photoMime: varchar("photo_mime", { length: 40 }),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "set null" })
      .unique(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("employees_name_idx").on(t.lastName, t.firstName),
    index("employees_department_idx").on(t.department),
    index("employees_active_idx").on(t.isActive),
    index("employees_station_idx").on(t.stationId),
  ],
);

/**
 * Shift patterns (الگوی شیفت), for example صبح 08:00–16:00.
 * A night shift has endTime <= startTime, for example 24:00–08:00.
 */
export const shiftPatterns = pgTable(
  "shift_patterns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 60 }).notNull().unique(),
    startTime: varchar("start_time", { length: 5 }).notNull(),
    endTime: varchar("end_time", { length: 5 }).notNull(),
    breakMinutes: integer("break_minutes").notNull().default(0),
    color: varchar("color", { length: 7 }).notNull().default("#3b82f6"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

/**
 * Weekly shift assignment: for one employee, one day of one week (weekStart is the
 * Saturday that starts the week, weekday 0 = شنبه ... 6 = جمعه). No row means «تعطیل».
 */
export const shiftAssignments = pgTable(
  "shift_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    weekday: integer("weekday").notNull(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shiftPatterns.id, { onDelete: "restrict" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("shift_assignments_unique_idx").on(t.employeeId, t.weekStart, t.weekday),
    index("shift_assignments_week_idx").on(t.weekStart),
  ],
);

/**
 * Attendance of one employee on one day. status: present (حاضر), leave (مرخصی),
 * absent (غایب), off (تعطیل), mission (مأموریت). lateMinutes and overtimeMinutes
 * are always computed on the server from the shift of that day.
 */
export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    workDate: date("work_date", { mode: "string" }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("present"),
    checkIn: varchar("check_in", { length: 5 }),
    checkOut: varchar("check_out", { length: 5 }),
    shiftId: uuid("shift_id").references(() => shiftPatterns.id, { onDelete: "set null" }),
    lateMinutes: integer("late_minutes").notNull().default(0),
    overtimeMinutes: integer("overtime_minutes").notNull().default(0),
    workedMinutes: integer("worked_minutes").notNull().default(0),
    note: varchar("note", { length: 300 }),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    recordedByName: varchar("recorded_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("attendance_records_day_idx").on(t.employeeId, t.workDate),
    index("attendance_records_date_idx").on(t.workDate),
    index("attendance_records_status_idx").on(t.status),
  ],
);

/**
 * Leave requests (مرخصی). type: entitlement (استحقاقی), sick (استعلاجی), unpaid (بدون حقوق).
 * status: pending (در انتظار), approved (تأییدشده), rejected (ردشده).
 */
export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 20 }).notNull(),
    fromDate: date("from_date", { mode: "string" }).notNull(),
    toDate: date("to_date", { mode: "string" }).notNull(),
    days: integer("days").notNull(),
    reason: varchar("reason", { length: 300 }),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedByName: varchar("decided_by_name", { length: 120 }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("leave_requests_employee_idx").on(t.employeeId),
    index("leave_requests_status_idx").on(t.status),
    index("leave_requests_range_idx").on(t.fromDate, t.toDate),
  ],
);

export type EmployeeRow = typeof employees.$inferSelect;
export type ShiftPatternRow = typeof shiftPatterns.$inferSelect;
export type AttendanceRecordRow = typeof attendanceRecords.$inferSelect;
export type LeaveRequestRow = typeof leaveRequests.$inferSelect;
