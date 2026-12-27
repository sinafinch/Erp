"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { actorFor, actorForAny } from "../auth/actor";
import { AppError } from "../auth/errors";
import * as service from "./service";
import { normalizeWeekStart, parseWeekShiftEntries, type EmployeeFormRaw } from "./validation";

export type ActionState = { error?: string; success?: string };

const GENERIC_ERROR = "خطای غیرمنتظره رخ داد. دوباره تلاش کنید.";

function fail(error: unknown): ActionState {
  if (error instanceof AppError) return { error: error.message };
  console.error(error);
  return { error: GENERIC_ERROR };
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateEmployees(employeeId?: string): void {
  revalidatePath("/employees");
  revalidatePath("/employees/new");
  revalidatePath("/employees/[id]", "page");
  revalidatePath("/attendance");
  revalidatePath("/attendance/record");
  revalidatePath("/attendance/leaves");
  revalidatePath("/attendance/reports");
  revalidatePath("/shifts");
  revalidatePath("/shifts/patterns");
  revalidatePath("/");
  if (employeeId) revalidatePath(`/employees/${employeeId}`);
}

function attendeeText(formData: FormData): string {
  return text(formData, "employeeName") || text(formData, "employeeId");
}

// ---------- employees ----------

function employeeRaw(formData: FormData): EmployeeFormRaw {
  return {
    firstName: text(formData, "firstName"),
    lastName: text(formData, "lastName"),
    nationalId: text(formData, "nationalId"),
    birthDate: text(formData, "birthDate"),
    phone: text(formData, "phone"),
    mobile: text(formData, "mobile"),
    email: text(formData, "email"),
    address: text(formData, "address"),
    position: text(formData, "position"),
    department: text(formData, "department"),
    stationId: text(formData, "stationId"),
    hireDate: text(formData, "hireDate"),
    employmentType: text(formData, "employmentType"),
    baseSalary: text(formData, "baseSalary"),
    bankAccount: text(formData, "bankAccount"),
    isActive: formData.getAll("isActive").includes("1"),
    notes: text(formData, "notes"),
    userId: text(formData, "userId"),
  };
}

export async function createEmployeeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  let employeeId: string;
  try {
    const db = await getDb();
    const created = await service.createEmployee(db, actor.user, employeeRaw(formData));
    employeeId = created.id;
    revalidateEmployees(employeeId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/employees/${employeeId}?created=1`);
}

export async function updateEmployeeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  const employeeId = text(formData, "employeeId");
  try {
    const db = await getDb();
    await service.updateEmployee(db, actor.user, employeeId, employeeRaw(formData));
    revalidateEmployees(employeeId);
  } catch (error) {
    return fail(error);
  }
  redirect(`/employees/${employeeId}?updated=1`);
}

export async function uploadEmployeePhotoAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  const employeeId = text(formData, "employeeId");
  const file = formData.get("photo");
  try {
    if (!(file instanceof File)) throw new AppError("عکس انتخاب نشده است.");
    const buffer = new Uint8Array(await file.arrayBuffer());
    const db = await getDb();
    await service.setEmployeePhoto(db, actor.user, employeeId, { size: file.size, buffer });
    revalidateEmployees(employeeId);
    return { success: "عکس کارمند ذخیره شد." };
  } catch (error) {
    return fail(error);
  }
}

export async function removeEmployeePhotoAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  const employeeId = text(formData, "employeeId");
  try {
    const db = await getDb();
    await service.removeEmployeePhoto(db, actor.user, employeeId);
    revalidateEmployees(employeeId);
    return { success: "عکس کارمند حذف شد." };
  } catch (error) {
    return fail(error);
  }
}

// ---------- shift patterns ----------

function patternRaw(formData: FormData) {
  return {
    name: text(formData, "name"),
    startTime: text(formData, "startTime"),
    endTime: text(formData, "endTime"),
    breakMinutes: text(formData, "breakMinutes"),
    color: text(formData, "color"),
  };
}

export async function createShiftPatternAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    await service.createShiftPattern(db, actor.user, patternRaw(formData));
    revalidateEmployees();
  } catch (error) {
    return fail(error);
  }
  redirect("/shifts/patterns?created=1");
}

export async function updateShiftPatternAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  const shiftId = text(formData, "shiftId");
  try {
    const db = await getDb();
    await service.updateShiftPattern(db, actor.user, shiftId, patternRaw(formData));
    revalidateEmployees();
  } catch (error) {
    return fail(error);
  }
  redirect("/shifts/patterns?updated=1");
}

export async function deleteShiftPatternAction(formData: FormData): Promise<void> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return;
  const shiftId = text(formData, "shiftId");
  let target = "/shifts/patterns?deleted=1";
  try {
    const db = await getDb();
    await service.deleteShiftPattern(db, actor.user, shiftId);
    revalidateEmployees();
  } catch (error) {
    const message = error instanceof AppError ? error.message : GENERIC_ERROR;
    if (!(error instanceof AppError)) console.error(error);
    target = `/shifts/patterns?error=${encodeURIComponent(message)}`;
  }
  redirect(target);
}

// ---------- weekly shifts ----------

export async function saveWeekShiftsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  const weekStart = normalizeWeekStart(text(formData, "weekStart"));
  try {
    const entries = parseWeekShiftEntries(text(formData, "entries"));
    const db = await getDb();
    const result = await service.saveWeekShifts(db, actor.user, weekStart, entries);
    revalidateEmployees();
    return { success: `برنامه هفته ذخیره شد (${toPersianDigits(result.saved)} شیفت).` };
  } catch (error) {
    return fail(error);
  }
}

export async function copyPreviousWeekAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return actor;

  const weekStart = normalizeWeekStart(text(formData, "weekStart"));
  try {
    const db = await getDb();
    const result = await service.copyPreviousWeek(db, actor.user, weekStart);
    revalidateEmployees();
    return { success: `${toPersianDigits(result.copied)} شیفت از هفته قبل کپی شد.` };
  } catch (error) {
    return fail(error);
  }
}

// ---------- attendance ----------

export async function saveAttendanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("attendance.record");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const result = await service.saveAttendanceRecord(db, actor.user, {
      employeeId: text(formData, "employeeId"),
      workDate: text(formData, "workDate"),
      status: text(formData, "status"),
      checkIn: text(formData, "checkIn"),
      checkOut: text(formData, "checkOut"),
      note: text(formData, "note"),
    });
    revalidateEmployees(result.employeeId);
    const shiftText = result.shiftName ? `شیفت ${result.shiftName}` : "بدون شیفت";
    const late = Math.round(result.lateMinutes);
    const overtime = Math.round(result.overtimeMinutes);
    return {
      success: `حضور ثبت شد (${shiftText}) — تأخیر ${toPersianDigits(late)} دقیقه، اضافه‌کاری ${toPersianDigits(overtime)} دقیقه.`,
    };
  } catch (error) {
    return fail(error);
  }
}

export async function quickPunchAction(formData: FormData): Promise<void> {
  const actor = await actorFor("attendance.record");
  if ("error" in actor) return;
  const employeeId = text(formData, "employeeId");
  const date = text(formData, "date");
  const kind = text(formData, "kind") === "out" ? "out" : "in";
  const base = `/attendance?date=${encodeURIComponent(date)}`;

  try {
    const db = await getDb();
    const result = await service.quickPunch(db, actor.user, { employeeId, date, kind });
    revalidateEmployees(employeeId);
    redirect(`${base}&punched=${kind}`);
  } catch (error) {
    if (error instanceof AppError) {
      redirect(`${base}&error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
}

// ---------- leaves ----------

export async function createLeaveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await actorFor("attendance.record");
  if ("error" in actor) return actor;

  try {
    const db = await getDb();
    const created = await service.createLeave(db, actor.user, {
      employeeId: attendeeText(formData),
      type: text(formData, "type"),
      fromDate: text(formData, "fromDate"),
      toDate: text(formData, "toDate"),
      reason: text(formData, "reason"),
    });
    revalidateEmployees();
    return { success: `درخواست مرخصی ثبت شد (${toPersianDigits(created.days)} روز) و در انتظار تأیید است.` };
  } catch (error) {
    return fail(error);
  }
}

export async function decideLeaveAction(formData: FormData): Promise<void> {
  const actor = await actorFor("employees.manage");
  if ("error" in actor) return;
  const leaveId = text(formData, "leaveId");
  const decision = text(formData, "decision");

  let target = `/attendance/leaves?decided=${encodeURIComponent(decision)}`;
  try {
    const db = await getDb();
    await service.decideLeave(db, actor.user, leaveId, decision);
    revalidateEmployees();
  } catch (error) {
    const message = error instanceof AppError ? error.message : GENERIC_ERROR;
    if (!(error instanceof AppError)) console.error(error);
    target = `/attendance/leaves?error=${encodeURIComponent(message)}`;
  }
  redirect(target);
}

/** Small helper so pages can read the actor for any employee permission. */
export async function employeeActorForAny(
  permissions: Array<"employees.view" | "employees.manage" | "attendance.record">,
) {
  return actorForAny(permissions);
}
