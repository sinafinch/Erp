import { isIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { toLatinDigits } from "../customers/validation";
import { inclusiveDays, normalizeTime, weekStartOf } from "./attendance";

// ---------- fixed lists ----------

export const EMPLOYMENT_TYPES = [
  { key: "full_time", label: "تمام‌وقت" },
  { key: "part_time", label: "پاره‌وقت" },
  { key: "contract", label: "پیمانکاری" },
] as const;

export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]["key"];

export function employmentTypeLabel(type: string): string {
  return EMPLOYMENT_TYPES.find((item) => item.key === type)?.label ?? type;
}

export const ATTENDANCE_STATUSES = [
  { key: "present", label: "حاضر" },
  { key: "leave", label: "مرخصی" },
  { key: "absent", label: "غایب" },
  { key: "off", label: "تعطیل" },
  { key: "mission", label: "مأموریت" },
] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]["key"];

export function isAttendanceStatus(value: string): value is AttendanceStatus {
  return ATTENDANCE_STATUSES.some((item) => item.key === value);
}

export function attendanceStatusLabel(status: string): string {
  return ATTENDANCE_STATUSES.find((item) => item.key === status)?.label ?? status;
}

export const LEAVE_TYPES = [
  { key: "entitlement", label: "استحقاقی" },
  { key: "sick", label: "استعلاجی" },
  { key: "unpaid", label: "بدون حقوق" },
] as const;

export type LeaveType = (typeof LEAVE_TYPES)[number]["key"];

export function isLeaveType(value: string): value is LeaveType {
  return LEAVE_TYPES.some((item) => item.key === value);
}

export function leaveTypeLabel(type: string): string {
  return LEAVE_TYPES.find((item) => item.key === type)?.label ?? type;
}

export const LEAVE_STATUSES = [
  { key: "pending", label: "در انتظار" },
  { key: "approved", label: "تأییدشده" },
  { key: "rejected", label: "ردشده" },
] as const;

export type LeaveStatus = (typeof LEAVE_STATUSES)[number]["key"];

export function leaveStatusLabel(status: string): string {
  return LEAVE_STATUSES.find((item) => item.key === status)?.label ?? status;
}

/** Suggested departments for the combobox; the field is free text. */
export const DEPARTMENT_SUGGESTIONS = [
  "چاپ",
  "پیش از چاپ",
  "پس از چاپ",
  "صحافی",
  "طراحی و گرافیک",
  "فروش و بازاریابی",
  "حسابداری و مالی",
  "انبار",
  "تدارکات",
  "اداری",
] as const;

export const SHIFT_COLORS = [
  { key: "#3b82f6", label: "آبی" },
  { key: "#f59e0b", label: "نارنجی" },
  { key: "#8b5cf6", label: "بنفش" },
  { key: "#10b981", label: "سبز" },
  { key: "#ef4444", label: "قرمز" },
  { key: "#64748b", label: "خاکستری" },
] as const;

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

// ---------- helpers ----------

function cleanText(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function cleanMultiline(value: string | null | undefined): string {
  return (value ?? "").replace(/\r\n/g, "\n").trim();
}

function nullIfEmpty(value: string): string | null {
  return value === "" ? null : value;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- employee ----------

export type EmployeeFormRaw = {
  firstName?: string;
  lastName?: string;
  nationalId?: string;
  birthDate?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  address?: string;
  position?: string;
  department?: string;
  stationId?: string;
  hireDate?: string;
  employmentType?: string;
  baseSalary?: string;
  bankAccount?: string;
  isActive?: boolean;
  notes?: string;
  userId?: string;
};

export type EmployeeData = {
  firstName: string;
  lastName: string;
  nationalId: string | null;
  birthDate: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  address: string | null;
  position: string;
  department: string | null;
  stationId: string | null;
  hireDate: string;
  employmentType: EmploymentType;
  baseSalary: number | null;
  bankAccount: string | null;
  isActive: boolean;
  notes: string | null;
  userId: string | null;
};

function parseOptionalMoney(raw: string | null | undefined, label: string): number | null {
  const cleaned = toLatinDigits(String(raw ?? ""))
    .replace(/[,\s٬،]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+$/.test(cleaned)) throw new AppError(`${label} باید عدد صحیح باشد (بدون اعشار).`);
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value > 1_000_000_000_000) throw new AppError(`${label} خیلی بزرگ است.`);
  return value;
}

function digitsOnly(raw: string): string {
  return toLatinDigits(raw).replace(/[-\s]/g, "");
}

export function validateEmployeeInput(raw: EmployeeFormRaw, today: string): EmployeeData {
  const firstName = cleanText(raw.firstName);
  if (firstName === "") throw new AppError("نام را وارد کنید.");
  if (firstName.length > 60) throw new AppError("نام حداکثر ۶۰ نویسه است.");
  const lastName = cleanText(raw.lastName);
  if (lastName === "") throw new AppError("نام خانوادگی را وارد کنید.");
  if (lastName.length > 60) throw new AppError("نام خانوادگی حداکثر ۶۰ نویسه است.");

  let nationalId: string | null = null;
  const nationalRaw = digitsOnly(raw.nationalId ?? "");
  if (nationalRaw !== "") {
    if (!/^\d{10}$/.test(nationalRaw)) throw new AppError("کد ملی باید ۱۰ رقم باشد.");
    nationalId = nationalRaw;
  }

  let birthDate: string | null = null;
  const birthRaw = (raw.birthDate ?? "").trim();
  if (birthRaw !== "") {
    if (!isIsoDate(birthRaw)) throw new AppError("تاریخ تولد معتبر نیست.");
    if (birthRaw > today) throw new AppError("تاریخ تولد نباید بعد از امروز باشد.");
    birthDate = birthRaw;
  }

  let phone: string | null = null;
  const phoneRaw = digitsOnly(raw.phone ?? "");
  if (phoneRaw !== "") {
    if (!/^\d{8,15}$/.test(phoneRaw)) throw new AppError("تلفن باید ۸ تا ۱۵ رقم باشد.");
    phone = phoneRaw;
  }

  let mobile: string | null = null;
  const mobileRaw = digitsOnly(raw.mobile ?? "");
  if (mobileRaw !== "") {
    if (!/^09\d{9}$/.test(mobileRaw)) throw new AppError("موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.");
    mobile = mobileRaw;
  }

  let email: string | null = null;
  const emailRaw = (raw.email ?? "").trim().toLowerCase();
  if (emailRaw !== "") {
    if (!EMAIL_RE.test(emailRaw) || emailRaw.length > 200) throw new AppError("ایمیل معتبر نیست.");
    email = emailRaw;
  }

  const address = nullIfEmpty(cleanMultiline(raw.address));
  if (address && address.length > 500) throw new AppError("آدرس حداکثر ۵۰۰ نویسه است.");

  const position = cleanText(raw.position);
  if (position === "") throw new AppError("سمت / عنوان شغلی را وارد کنید.");
  if (position.length > 100) throw new AppError("سمت / عنوان شغلی حداکثر ۱۰۰ نویسه است.");

  const department = nullIfEmpty(cleanText(raw.department));
  if (department && department.length > 100) throw new AppError("بخش حداکثر ۱۰۰ نویسه است.");

  const hireDate = (raw.hireDate ?? "").trim() || today;
  if (!isIsoDate(hireDate)) throw new AppError("تاریخ استخدام معتبر نیست.");

  const employmentType = (raw.employmentType ?? "").trim();
  if (!EMPLOYMENT_TYPES.some((item) => item.key === employmentType)) {
    throw new AppError("نوع همکاری را انتخاب کنید.");
  }

  const baseSalary = parseOptionalMoney(raw.baseSalary, "مبلغ پایه ماهانه");

  let bankAccount: string | null = null;
  const bankRaw = toLatinDigits(String(raw.bankAccount ?? ""))
    .replace(/[-\s]/g, "")
    .toUpperCase();
  if (bankRaw !== "") {
    const valid = /^IR\d{24}$/.test(bankRaw) || /^\d{10,26}$/.test(bankRaw);
    if (!valid) throw new AppError("شماره حساب / شبا معتبر نیست (شبا با IR و ۲۴ رقم، یا شماره حساب ۱۰ تا ۲۶ رقم).");
    bankAccount = bankRaw;
  }

  const notes = nullIfEmpty(cleanMultiline(raw.notes));
  if (notes && notes.length > 1000) throw new AppError("توضیحات حداکثر ۱۰۰۰ نویسه است.");

  return {
    firstName,
    lastName,
    nationalId,
    birthDate,
    phone,
    mobile,
    email,
    address,
    position,
    department,
    stationId: (raw.stationId ?? "").trim() || null,
    hireDate,
    employmentType: employmentType as EmploymentType,
    baseSalary,
    bankAccount,
    isActive: raw.isActive !== false,
    notes,
    userId: (raw.userId ?? "").trim() || null,
  };
}

// ---------- shift pattern ----------

export type ShiftPatternFormRaw = {
  name?: string;
  startTime?: string;
  endTime?: string;
  breakMinutes?: string;
  color?: string;
};

export type ShiftPatternData = {
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  color: string;
};

export function validateShiftPatternInput(raw: ShiftPatternFormRaw): ShiftPatternData {
  const name = cleanText(raw.name);
  if (name === "") throw new AppError("نام الگوی شیفت را وارد کنید.");
  if (name.length > 60) throw new AppError("نام الگوی شیفت حداکثر ۶۰ نویسه است.");

  const startTime = normalizeTime(raw.startTime ?? "");
  if (!startTime) throw new AppError("ساعت شروع معتبر نیست (مثلاً 08:00 یا 24:00).");
  const endTime = normalizeTime(raw.endTime ?? "");
  if (!endTime) throw new AppError("ساعت پایان معتبر نیست (مثلاً 16:00 یا 08:00).");
  if (startTime === endTime) throw new AppError("ساعت شروع و پایان نباید یکی باشند.");

  const breakRaw = toLatinDigits(String(raw.breakMinutes ?? "").trim());
  const breakMinutes = breakRaw === "" ? 0 : Number(breakRaw);
  if (!/^\d+$/.test(breakRaw || "0") || !Number.isInteger(breakMinutes)) {
    throw new AppError("استراحت باید عدد صحیح (دقیقه) باشد.");
  }
  if (breakMinutes < 0 || breakMinutes > 240) throw new AppError("استراحت باید بین ۰ تا ۲۴۰ دقیقه باشد.");

  const color = (raw.color ?? "").trim().toLowerCase() || "#3b82f6";
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new AppError("رنگ شیفت معتبر نیست.");

  return { name, startTime, endTime, breakMinutes, color };
}

// ---------- weekly shift ----------

export function normalizeWeekStart(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!isIsoDate(value)) return "";
  return weekStartOf(value);
}

export type WeekShiftEntry = { employeeId: string; weekday: number; shiftId: string | null };

/** Validates the JSON that the weekly shift grid sends as a hidden field. */
export function parseWeekShiftEntries(raw: unknown): WeekShiftEntry[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("اطلاعات جدول شیفت خوانده نشد. صفحه را دوباره باز کنید.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("اطلاعات جدول شیفت خوانده نشد. صفحه را دوباره باز کنید.");
  }
  const entries: WeekShiftEntry[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const employeeId = typeof row.employeeId === "string" ? row.employeeId.trim() : "";
    const weekday = typeof row.weekday === "number" ? row.weekday : Number(row.weekday);
    const shiftId =
      typeof row.shiftId === "string" && row.shiftId.trim() !== "" ? row.shiftId.trim() : null;
    if (employeeId === "") continue;
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new AppError("روز هفته در جدول شیفت معتبر نیست.");
    }
    entries.push({ employeeId, weekday, shiftId });
  }
  return entries;
}

// ---------- attendance ----------

export type AttendanceFormRaw = {
  employeeId?: string;
  workDate?: string;
  status?: string;
  checkIn?: string;
  checkOut?: string;
  note?: string;
};

export type AttendanceData = {
  employeeId: string;
  workDate: string;
  status: AttendanceStatus;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
};

export function validateAttendanceInput(raw: AttendanceFormRaw): AttendanceData {
  const employeeId = (raw.employeeId ?? "").trim();
  if (employeeId === "") throw new AppError("کارمند را انتخاب کنید.");

  const workDate = (raw.workDate ?? "").trim();
  if (!isIsoDate(workDate)) throw new AppError("تاریخ معتبر نیست.");

  const status = (raw.status ?? "").trim();
  if (!isAttendanceStatus(status)) throw new AppError("وضعیت حضور را انتخاب کنید.");

  let checkIn: string | null = null;
  const inRaw = (raw.checkIn ?? "").trim();
  if (inRaw !== "") {
    checkIn = normalizeTime(inRaw);
    if (!checkIn) throw new AppError("ساعت ورود معتبر نیست (مثلاً 08:05).");
  }

  let checkOut: string | null = null;
  const outRaw = (raw.checkOut ?? "").trim();
  if (outRaw !== "") {
    checkOut = normalizeTime(outRaw);
    if (!checkOut) throw new AppError("ساعت خروج معتبر نیست (مثلاً 16:10).");
  }

  if (checkOut && !checkIn) throw new AppError("اول ساعت ورود را ثبت کنید، بعد ساعت خروج.");
  if (status !== "present" && (checkIn || checkOut)) {
    throw new AppError("ساعت ورود و خروج فقط برای وضعیت «حاضر» ثبت می‌شود.");
  }

  const note = nullIfEmpty(cleanMultiline(raw.note));
  if (note && note.length > 300) throw new AppError("یادداشت حداکثر ۳۰۰ نویسه است.");

  return { employeeId, workDate, status, checkIn, checkOut, note };
}

export function normalizeWorkDate(raw: string | null | undefined, today: string): string {
  const value = (raw ?? "").trim();
  return isIsoDate(value) ? value : today;
}

// ---------- leave ----------

export type LeaveFormRaw = {
  employeeId?: string;
  type?: string;
  fromDate?: string;
  toDate?: string;
  reason?: string;
};

export type LeaveData = {
  employeeId: string;
  type: LeaveType;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string | null;
};

export function validateLeaveInput(raw: LeaveFormRaw): LeaveData {
  const employeeId = (raw.employeeId ?? "").trim();
  if (employeeId === "") throw new AppError("کارمند را انتخاب کنید.");

  const type = (raw.type ?? "").trim();
  if (!isLeaveType(type)) throw new AppError("نوع مرخصی را انتخاب کنید.");

  const fromDate = (raw.fromDate ?? "").trim();
  if (!isIsoDate(fromDate)) throw new AppError("تاریخ شروع مرخصی معتبر نیست.");
  const toDate = (raw.toDate ?? "").trim() || fromDate;
  if (!isIsoDate(toDate)) throw new AppError("تاریخ پایان مرخصی معتبر نیست.");
  if (toDate < fromDate) throw new AppError("تاریخ پایان مرخصی نباید قبل از تاریخ شروع باشد.");

  const days = inclusiveDays(fromDate, toDate);
  if (days > 365) throw new AppError("مدت مرخصی حداکثر ۳۶۵ روز است.");

  const reason = nullIfEmpty(cleanMultiline(raw.reason));
  if (reason && reason.length > 300) throw new AppError("توضیح مرخصی حداکثر ۳۰۰ نویسه است.");

  return { employeeId, type, fromDate, toDate, days, reason };
}

export function validateLeaveDecision(raw: string): "approved" | "rejected" {
  const value = (raw ?? "").trim();
  if (value !== "approved" && value !== "rejected") throw new AppError("تصمیم انتخاب‌شده معتبر نیست.");
  return value;
}

// ---------- photo ----------

export type PhotoType = { mime: string; ext: string };

/** Detects a JPEG, PNG or WebP image from its magic bytes. */
export function detectPhotoType(data: Uint8Array): PhotoType | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (
    data.length >= 12 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

/** Validates an uploaded employee photo (JPEG/PNG/WebP, at most 2 MB). */
export function validatePhotoContent(input: { size: number; buffer: Uint8Array }): PhotoType {
  if (input.size <= 0) throw new AppError("عکس انتخاب نشده است.");
  if (input.size > MAX_PHOTO_BYTES) throw new AppError("حجم عکس حداکثر ۲ مگابایت است.");
  const type = detectPhotoType(input.buffer);
  if (!type) throw new AppError("فقط عکس JPG، PNG یا WebP پذیرفته می‌شود.");
  return type;
}
