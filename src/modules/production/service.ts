import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import { addDaysIso, isIsoDate, jalaliMonthStart, toPersianDigits, todayIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { users } from "../auth/schema";
import { customers } from "../customers/schema";
import { catalogItems } from "../catalog/schema";
import { inventoryTransactions, warehouses } from "../inventory/schema";
import { jobs } from "../orders/schema";
import { orders } from "../orders/schema";
import { jobStatusLabel, type JobStatus, type OrderStatus } from "../orders/status";
import {
  autoScheduleChain,
  estimatePaperSheets,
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
  toTehranDate,
  weekdayLabel,
  type PackStageInput,
} from "./schedule";
import {
  jobStageHistory,
  jobStages,
  productionStations,
  productionTemplates,
  productionTemplateStages,
  stationDowntimes,
} from "./schema";
import {
  canChangeStageStatus,
  downtimeReasonLabel,
  estimateRemainingMinutes,
  estimateStageDuration,
  isStageStatus,
  serviceInfo,
  stageStatusLabel,
  type StageStatus,
  type StationKind,
} from "./status";
import {
  parseOptionalActualTime,
  parseOptionalQuantity,
  validateDowntimeInput,
  validateStageInput,
  validateStageNote,
  validateStationInput,
  validateTemplateInput,
  type DowntimeInputRaw,
  type StageFormRaw,
  type StationFormRaw,
  type TemplateStageRaw,
} from "./validation";

/** Actor of the production module: the signed-in user together with the permission keys. */
export type ProductionActor = { id: string; fullName: string; permissions: readonly string[] };

// ---------- types ----------

export type StationItem = {
  id: string;
  name: string;
  kind: StationKind;
  isActive: boolean;
  usageCount: number;
  /** Machine cost per hour (includes operator); 0 = not set. */
  hourlyRate: number;
  serviceIntervalDays: number | null;
  lastServiceOn: string | null;
  /** Next service date and days left (negative = late); null when not set. */
  nextServiceOn: string | null;
  serviceDaysLeft: number | null;
};

export type TemplateStageItem = {
  id: string;
  position: number;
  name: string;
  stationId: string;
  stationName: string;
  stationKind: StationKind;
  setupMinutes: number;
  minutesPer1000: number;
};

export type TemplateItem = {
  id: string;
  name: string;
  description: string | null;
  /** Estimated minutes of the whole route for 1000 units (sum of setup + per-1000 minutes). */
  totalMinutes: number;
  stages: TemplateStageItem[];
  updatedAt: Date;
};

export type StageHistoryEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string | null;
  summary: string;
  changedByName: string | null;
  changedAt: Date;
};

export type StageItem = {
  id: string;
  jobId: string;
  position: number;
  name: string;
  stationId: string;
  stationName: string;
  stationKind: StationKind;
  assigneeId: string | null;
  assigneeName: string | null;
  setupMinutes: number;
  minutesPer1000: number;
  durationMinutes: number;
  printedQuantity: number | null;
  wasteQuantity: number | null;
  paper: string | null;
  /** Tracked catalog paper item issued from the warehouse when the stage starts. */
  paperItemId: string | null;
  inkCode: string | null;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  /** Real work minutes (actualEnd − actualStart), when both are recorded. */
  actualMinutes: number | null;
  status: StageStatus;
  note: string | null;
  isOverdue: boolean;
  /** Remaining minutes of a running stage from its real speed; null when unknown. */
  remainingMinutes: number | null;
  conflictIds: string[];
  history: StageHistoryEntry[];
};

export type JobConflictSummary = {
  stageId: string;
  stageName: string;
  otherStageName: string;
  otherOrderNumber: string;
  otherJobDescription: string;
  stationName: string;
};

export type JobProductionDetail = {
  jobId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveryDate: string;
  jobDescription: string;
  jobQuantity: number;
  jobStatus: JobStatus;
  isClosed: boolean;
  stages: StageItem[];
  conflicts: JobConflictSummary[];
};

export type StageConflict = {
  stageId: string;
  stageName: string;
  jobId: string;
  jobDescription: string;
  orderNumber: string;
  stationId: string;
  stationName: string;
  plannedStart: Date;
  plannedEnd: Date;
};

export type ScheduleStageItem = {
  id: string;
  jobId: string;
  orderId: string;
  orderNumber: string;
  jobDescription: string;
  customerName: string;
  deliveryDate: string;
  name: string;
  stationId: string;
  stationName: string;
  assigneeName: string | null;
  durationMinutes: number;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  status: StageStatus;
  isOverdue: boolean;
  conflictIds: string[];
};

export type ScheduleStationGroup = {
  stationId: string;
  stationName: string;
  stationKind: StationKind;
  isActive: boolean;
  stages: ScheduleStageItem[];
  conflictPairs: Array<{ aId: string; bId: string }>;
};

export type DailySchedule = {
  date: string;
  totalStages: number;
  overdueCount: number;
  groups: ScheduleStationGroup[];
};

export type WeekDaySummary = {
  date: string;
  weekday: string;
  stageCount: number;
  overdueCount: number;
  stations: Array<{ stationName: string; count: number }>;
};

export type WeekSchedule = { startDate: string; days: WeekDaySummary[] };

export type MyStages = {
  today: ScheduleStageItem[];
  tomorrow: ScheduleStageItem[];
  overdue: ScheduleStageItem[];
};

export type ProductionStats = {
  todayStages: number;
  overdueStages: number;
  activeJobs: number;
};

export type MyWorkStage = {
  id: string;
  jobId: string;
  orderId: string;
  orderNumber: string;
  jobDescription: string;
  jobQuantity: number;
  customerName: string;
  deliveryDate: string;
  name: string;
  stationId: string;
  stationName: string;
  setupMinutes: number;
  minutesPer1000: number;
  durationMinutes: number;
  paper: string | null;
  inkCode: string | null;
  printedQuantity: number | null;
  wasteQuantity: number | null;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  actualMinutes: number | null;
  /** Remaining minutes from the real speed of a running stage; null when unknown. */
  remainingMinutes: number | null;
  status: StageStatus;
  note: string | null;
  isOverdue: boolean;
  /** True when an earlier stage of the same job is not done yet. */
  blockedByPrevious: boolean;
};

export type MyWorkStages = {
  overdue: MyWorkStage[];
  today: MyWorkStage[];
  tomorrow: MyWorkStage[];
  later: MyWorkStage[];
};

export type PlannerDay = {
  date: string;
  weekday: string;
  stages: ScheduleStageItem[];
};

export type PlannerUnscheduledStage = {
  id: string;
  jobId: string;
  orderId: string;
  orderNumber: string;
  jobDescription: string;
  customerName: string;
  deliveryDate: string;
  name: string;
  stationId: string;
  stationName: string;
  assigneeName: string | null;
  durationMinutes: number;
  status: StageStatus;
  isOverdue: boolean;
};

export type PlannerWeek = {
  startDate: string;
  endDate: string;
  days: PlannerDay[];
  unscheduled: PlannerUnscheduledStage[];
  totalStages: number;
  overdueCount: number;
};

// ---------- helpers ----------

function assertManage(actor: ProductionActor): void {
  if (!hasPermission(actor.permissions, "production.manage")) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }
}

/** Case-insensitive duplicate name check (Persian names are often typed with different spacing). */
function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function formatSlot(start: Date, end: Date): string {
  return `${formatTehranTime(start)} تا ${formatTehranTime(end)}`;
}

type JobContext = {
  jobId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  deliveryDate: string;
  jobDescription: string;
  jobQuantity: number;
  jobStatus: JobStatus;
  orderStatus: OrderStatus;
  cancelledManually: boolean;
};

async function loadJobContext(db: Db, jobId: string): Promise<JobContext> {
  const [row] = await db
    .select({
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
      jobDescription: jobs.description,
      jobQuantity: jobs.quantity,
      jobStatus: jobs.status,
      orderStatus: orders.status,
      cancelledManually: orders.cancelledManually,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!row) throw new AppError("کار پیدا نشد.");
  return {
    ...row,
    jobStatus: row.jobStatus as JobStatus,
    orderStatus: row.orderStatus as OrderStatus,
  };
}

/** A closed job or order does not accept route changes. */
function assertRouteEditable(ctx: { jobStatus: string; orderStatus: string }): void {
  if (ctx.orderStatus === "cancelled") throw new AppError("این سفارش لغو شده است.");
  if (ctx.jobStatus === "delivered" || ctx.jobStatus === "cancelled") {
    throw new AppError("کار تحویل‌شده یا لغو‌شده قابل تغییر نیست.");
  }
  if (ctx.orderStatus === "delivered") throw new AppError("سفارش تحویل‌شده قابل تغییر نیست.");
}

function isContextClosed(ctx: { jobStatus: string; orderStatus: string }): boolean {
  return (
    ctx.orderStatus === "cancelled" ||
    ctx.jobStatus === "delivered" ||
    ctx.jobStatus === "cancelled" ||
    ctx.orderStatus === "delivered"
  );
}

type StageRow = typeof jobStages.$inferSelect;

async function loadStageContext(db: Db, stageId: string) {
  const [row] = await db
    .select({
      stage: jobStages,
      stationName: productionStations.name,
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
      jobDescription: jobs.description,
      jobQuantity: jobs.quantity,
      jobRunSize: jobs.runSize,
      jobPrintSize: jobs.printSize,
      jobStatus: jobs.status,
      orderStatus: orders.status,
      cancelledManually: orders.cancelledManually,
    })
    .from(jobStages)
    .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(jobStages.id, stageId))
    .limit(1);
  if (!row) throw new AppError("مرحله پیدا نشد.");
  return {
    stage: row.stage as StageRow,
    stationName: row.stationName,
    jobId: row.jobId,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    customerName: row.customerName,
    deliveryDate: row.deliveryDate,
    jobDescription: row.jobDescription,
    jobQuantity: row.jobQuantity,
    jobRunSize: row.jobRunSize,
    jobPrintSize: row.jobPrintSize,
    jobStatus: row.jobStatus as JobStatus,
    orderStatus: row.orderStatus as OrderStatus,
    cancelledManually: row.cancelledManually,
  };
}

async function resolvePaperItem(
  db: Db,
  paperItemId: string | null,
  currentId?: string | null,
): Promise<string | null> {
  if (!paperItemId) return null;
  if (currentId && paperItemId === currentId) return paperItemId;
  const [item] = await db
    .select({ id: catalogItems.id, trackInventory: catalogItems.trackInventory })
    .from(catalogItems)
    .where(eq(catalogItems.id, paperItemId))
    .limit(1);
  if (!item) throw new AppError("کاغذ انتخاب‌شده در کالاها پیدا نشد.");
  if (!item.trackInventory) {
    throw new AppError("کالای انتخاب‌شده برای کاغذ باید در کالاها «انبارداری دارد» باشد.");
  }
  return item.id;
}

/**
 * The stage order of the manager-defined route is binding for everyone:
 * a stage cannot start before every earlier stage of the job is done.
 */
async function assertStageOrderReady(db: Db, stage: { jobId: string; position: number }): Promise<void> {
  const earlier = await db
    .select({ name: jobStages.name, status: jobStages.status })
    .from(jobStages)
    .where(and(eq(jobStages.jobId, stage.jobId), lt(jobStages.position, stage.position)))
    .orderBy(asc(jobStages.position));
  const blocking = earlier.find((item) => item.status !== "done");
  if (blocking) {
    throw new AppError(
      `طبق مسیر تولید، اول مرحله‌ی «${blocking.name}» باید تمام شود. این مرحله هنوز شروع نمی‌شود.`,
    );
  }
}

type ConflictCandidate = {
  key: string;
  stationId: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
};

/**
 * Finds planned stages of other works that overlap a candidate on the same
 * station. Done stages are ignored. Conflicts are warnings, nothing is blocked.
 */
async function findStageConflicts(
  db: Db,
  candidates: ConflictCandidate[],
  excludeStageIds: string[],
): Promise<Map<string, StageConflict[]>> {
  const result = new Map<string, StageConflict[]>();
  const withTimes = candidates.filter(
    (candidate): candidate is ConflictCandidate & { plannedStart: Date; plannedEnd: Date } =>
      candidate.plannedStart !== null && candidate.plannedEnd !== null,
  );
  if (withTimes.length === 0) return result;

  const stationIds = [...new Set(withTimes.map((candidate) => candidate.stationId))];
  const minStart = new Date(Math.min(...withTimes.map((candidate) => candidate.plannedStart.getTime())));
  const maxEnd = new Date(Math.max(...withTimes.map((candidate) => candidate.plannedEnd.getTime())));

  const conditions: SQL[] = [
    inArray(jobStages.stationId, stationIds),
    ne(jobStages.status, "done"),
    isNotNull(jobStages.plannedStart),
    isNotNull(jobStages.plannedEnd),
    lt(jobStages.plannedStart, maxEnd),
    gt(jobStages.plannedEnd, minStart),
  ];
  if (excludeStageIds.length > 0) {
    conditions.push(notInArray(jobStages.id, excludeStageIds));
  }

  const rows = await db
    .select({
      stage: jobStages,
      stationName: productionStations.name,
      jobId: jobs.id,
      jobDescription: jobs.description,
      orderNumber: orders.number,
    })
    .from(jobStages)
    .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .where(and(...conditions));

  for (const candidate of withTimes) {
    const list: StageConflict[] = [];
    for (const row of rows) {
      if (row.stage.stationId !== candidate.stationId) continue;
      if (row.stage.id === candidate.key) continue;
      if (
        !rangesOverlap(
          candidate.plannedStart,
          candidate.plannedEnd,
          row.stage.plannedStart!,
          row.stage.plannedEnd!,
        )
      ) {
        continue;
      }
      list.push({
        stageId: row.stage.id,
        stageName: row.stage.name,
        jobId: row.jobId,
        jobDescription: row.jobDescription,
        orderNumber: row.orderNumber,
        stationId: row.stage.stationId,
        stationName: row.stationName,
        plannedStart: row.stage.plannedStart!,
        plannedEnd: row.stage.plannedEnd!,
      });
    }
    if (list.length > 0) result.set(candidate.key, list);
  }
  return result;
}

/** Real work minutes of a stage, when both the real start and the real end are recorded. */
function actualMinutesBetween(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  return minutes >= 0 ? minutes : null;
}

/** «۲ مرحله» for messages. */
export function stageCountLabel(count: number): string {
  return `${toPersianDigits(count)} مرحله`;
}

/** Persian warning text for a list of conflicts, or null when there is none. */
export function buildConflictWarning(conflicts: StageConflict[] | undefined | null): string | null {
  if (!conflicts || conflicts.length === 0) return null;
  const first = conflicts[0];
  const more =
    conflicts.length > 1 ? ` و ${toPersianDigits(conflicts.length - 1)} مورد دیگر` : "";
  return `هشدار تضاد: این زمان با مرحله «${first.stageName}» (سفارش ${first.orderNumber}) در ایستگاه «${first.stationName}» هم‌پوشانی دارد${more}. ذخیره شد، ولی ممکن است دو کار هم‌زمان روی یک ایستگاه باشند.`;
}

async function resolveStation(
  db: Db,
  stationId: string,
  allowInactive: boolean,
): Promise<{ id: string; name: string; isActive: boolean }> {
  const [row] = await db
    .select({ id: productionStations.id, name: productionStations.name, isActive: productionStations.isActive })
    .from(productionStations)
    .where(eq(productionStations.id, stationId))
    .limit(1);
  if (!row) throw new AppError("ایستگاه انتخاب‌شده پیدا نشد.");
  if (!row.isActive && !allowInactive) {
    throw new AppError(`ایستگاه «${row.name}» غیرفعال است. ایستگاه فعال انتخاب کنید.`);
  }
  return row;
}

async function resolveAssignees(db: Db, ids: Array<string | null>): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return;
  const rows = await db
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(inArray(users.id, unique));
  const map = new Map(rows.map((row) => [row.id, row.isActive]));
  for (const id of unique) {
    const active = map.get(id);
    if (active === undefined) throw new AppError("مسئول انتخاب‌شده پیدا نشد.");
    if (!active) throw new AppError("مسئول انتخاب‌شده غیرفعال است.");
  }
}

// ---------- stations ----------

export async function listStations(
  db: Db,
  options: { includeInactive?: boolean } = {},
): Promise<StationItem[]> {
  const rows = await db
    .select({
      id: productionStations.id,
      name: productionStations.name,
      kind: productionStations.kind,
      isActive: productionStations.isActive,
      hourlyRate: productionStations.hourlyRate,
      serviceIntervalDays: productionStations.serviceIntervalDays,
      lastServiceOn: productionStations.lastServiceOn,
      usageCount: count(jobStages.id),
    })
    .from(productionStations)
    .leftJoin(jobStages, eq(jobStages.stationId, productionStations.id))
    .groupBy(productionStations.id)
    .orderBy(asc(productionStations.name));
  const today = todayIsoDate();
  const items = rows.map((row) => {
    const service = serviceInfo(row.lastServiceOn, row.serviceIntervalDays, today);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind as StationKind,
      isActive: row.isActive,
      usageCount: Number(row.usageCount),
      hourlyRate: Number(row.hourlyRate ?? 0),
      serviceIntervalDays: row.serviceIntervalDays,
      lastServiceOn: row.lastServiceOn,
      nextServiceOn: service?.nextServiceOn ?? null,
      serviceDaysLeft: service?.daysLeft ?? null,
    };
  });
  return options.includeInactive ? items : items.filter((item) => item.isActive);
}

export async function getStation(db: Db, stationId: string): Promise<StationItem | null> {
  const items = await listStations(db, { includeInactive: true });
  return items.find((item) => item.id === stationId) ?? null;
}

async function assertStationNameFree(db: Db, name: string, excludeId?: string): Promise<void> {
  const rows = await db
    .select({ id: productionStations.id, name: productionStations.name })
    .from(productionStations);
  const wanted = normalizeName(name);
  const duplicate = rows.find(
    (row) => row.id !== excludeId && normalizeName(row.name) === wanted,
  );
  if (duplicate) throw new AppError("ایستگاهی با این نام از قبل وجود دارد.");
}

export async function createStation(
  db: Db,
  actor: ProductionActor,
  raw: StationFormRaw,
): Promise<{ id: string }> {
  assertManage(actor);
  const data = validateStationInput(raw);
  await assertStationNameFree(db, data.name);
  const [row] = await db
    .insert(productionStations)
    .values({
      name: data.name,
      kind: data.kind,
      hourlyRate: data.hourlyRate,
      serviceIntervalDays: data.serviceIntervalDays,
      lastServiceOn: data.lastServiceOn,
      createdBy: actor.id,
      updatedBy: actor.id,
    })
    .returning();
  return { id: row.id };
}

export async function updateStation(
  db: Db,
  actor: ProductionActor,
  stationId: string,
  raw: StationFormRaw,
): Promise<void> {
  assertManage(actor);
  const data = validateStationInput(raw);
  const existing = await getStation(db, stationId);
  if (!existing) throw new AppError("ایستگاه پیدا نشد.");
  await assertStationNameFree(db, data.name, stationId);
  await db
    .update(productionStations)
    .set({
      name: data.name,
      kind: data.kind,
      hourlyRate: data.hourlyRate,
      serviceIntervalDays: data.serviceIntervalDays,
      lastServiceOn: data.lastServiceOn,
      updatedBy: actor.id,
      updatedAt: new Date(),
    })
    .where(eq(productionStations.id, stationId));
}

export async function setStationActive(
  db: Db,
  actor: ProductionActor,
  stationId: string,
  active: boolean,
): Promise<void> {
  assertManage(actor);
  const existing = await getStation(db, stationId);
  if (!existing) throw new AppError("ایستگاه پیدا نشد.");
  if (existing.isActive === active) {
    throw new AppError(active ? "این ایستگاه از قبل فعال است." : "این ایستگاه از قبل غیرفعال است.");
  }
  await db
    .update(productionStations)
    .set({ isActive: active, updatedBy: actor.id, updatedAt: new Date() })
    .where(eq(productionStations.id, stationId));
}

// ---------- machine stops (توقف دستگاه) ----------

export type DowntimeItem = {
  id: string;
  stationId: string;
  stationName: string;
  reason: string;
  reasonLabel: string;
  minutes: number;
  occurredOn: string;
  note: string | null;
  createdByName: string | null;
  createdAt: Date;
};

export type DowntimeReport = {
  from: string;
  to: string;
  rows: DowntimeItem[];
  totalMinutes: number;
  totalCount: number;
  byStation: Array<{ stationId: string; stationName: string; minutes: number; count: number }>;
  byReason: Array<{ reason: string; reasonLabel: string; minutes: number; count: number }>;
};

/** Records a machine stop. Managers and station operators can do this. */
export async function createStationDowntime(
  db: Db,
  actor: ProductionActor,
  raw: DowntimeInputRaw,
): Promise<{ id: string }> {
  const allowed =
    hasPermission(actor.permissions, "production.manage") ||
    hasPermission(actor.permissions, "production.update_own_stage");
  if (!allowed) throw new AppError("شما به این کار دسترسی ندارید.");
  const data = validateDowntimeInput(raw);
  const station = await getStation(db, data.stationId);
  if (!station) throw new AppError("ایستگاه انتخاب‌شده پیدا نشد.");
  const [row] = await db
    .insert(stationDowntimes)
    .values({
      stationId: data.stationId,
      reason: data.reason,
      minutes: data.minutes,
      occurredOn: data.occurredOn,
      note: data.note,
      createdBy: actor.id,
      createdByName: actor.fullName,
    })
    .returning();
  return { id: row.id };
}

/** Stops of the stations in a date range with totals per station and per reason. */
export async function getDowntimeReport(
  db: Db,
  params: { from?: string; to?: string; stationId?: string } = {},
): Promise<DowntimeReport> {
  const today = todayIsoDate();
  const from = params.from && isIsoDate(params.from) ? params.from : jalaliMonthStart(today);
  const to = params.to && isIsoDate(params.to) ? params.to : today;
  if (from > to) throw new AppError("تاریخ شروع نباید بعد از تاریخ پایان باشد.");

  const conditions: SQL[] = [
    gte(stationDowntimes.occurredOn, from),
    lte(stationDowntimes.occurredOn, to),
  ];
  if (params.stationId) conditions.push(eq(stationDowntimes.stationId, params.stationId));

  const rows = await db
    .select({
      id: stationDowntimes.id,
      stationId: stationDowntimes.stationId,
      stationName: productionStations.name,
      reason: stationDowntimes.reason,
      minutes: stationDowntimes.minutes,
      occurredOn: stationDowntimes.occurredOn,
      note: stationDowntimes.note,
      createdByName: stationDowntimes.createdByName,
      createdAt: stationDowntimes.createdAt,
    })
    .from(stationDowntimes)
    .innerJoin(productionStations, eq(stationDowntimes.stationId, productionStations.id))
    .where(and(...conditions))
    .orderBy(desc(stationDowntimes.occurredOn), desc(stationDowntimes.createdAt));

  const items: DowntimeItem[] = rows.map((row) => ({
    ...row,
    reasonLabel: downtimeReasonLabel(row.reason),
  }));

  const stationMap = new Map<string, { stationId: string; stationName: string; minutes: number; count: number }>();
  const reasonMap = new Map<string, { reason: string; reasonLabel: string; minutes: number; count: number }>();
  for (const item of items) {
    const station = stationMap.get(item.stationId) ?? {
      stationId: item.stationId,
      stationName: item.stationName,
      minutes: 0,
      count: 0,
    };
    station.minutes += item.minutes;
    station.count += 1;
    stationMap.set(item.stationId, station);

    const reason = reasonMap.get(item.reason) ?? {
      reason: item.reason,
      reasonLabel: item.reasonLabel,
      minutes: 0,
      count: 0,
    };
    reason.minutes += item.minutes;
    reason.count += 1;
    reasonMap.set(item.reason, reason);
  }

  return {
    from,
    to,
    rows: items,
    totalMinutes: items.reduce((sum, item) => sum + item.minutes, 0),
    totalCount: items.length,
    byStation: [...stationMap.values()].sort((a, b) => b.minutes - a.minutes),
    byReason: [...reasonMap.values()].sort((a, b) => b.minutes - a.minutes),
  };
}

// ---------- route templates ----------

async function loadTemplateStages(db: Db, templateIds: string[]): Promise<Map<string, TemplateStageItem[]>> {
  const map = new Map<string, TemplateStageItem[]>();
  if (templateIds.length === 0) return map;
  const rows = await db
    .select({
      stage: productionTemplateStages,
      stationName: productionStations.name,
      stationKind: productionStations.kind,
    })
    .from(productionTemplateStages)
    .innerJoin(productionStations, eq(productionTemplateStages.stationId, productionStations.id))
    .where(inArray(productionTemplateStages.templateId, templateIds))
    .orderBy(asc(productionTemplateStages.position));
  for (const row of rows) {
    const list = map.get(row.stage.templateId) ?? [];
    list.push({
      id: row.stage.id,
      position: row.stage.position,
      name: row.stage.name,
      stationId: row.stage.stationId,
      stationName: row.stationName,
      stationKind: row.stationKind as StationKind,
      setupMinutes: row.stage.setupMinutes,
      minutesPer1000: row.stage.minutesPer1000,
    });
    map.set(row.stage.templateId, list);
  }
  return map;
}

export async function listTemplates(db: Db): Promise<TemplateItem[]> {
  const rows = await db.select().from(productionTemplates).orderBy(asc(productionTemplates.name));
  const stagesMap = await loadTemplateStages(db, rows.map((row) => row.id));
  return rows.map((row) => {
    const stages = stagesMap.get(row.id) ?? [];
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      totalMinutes: stages.reduce(
        (sum, stage) => sum + estimateStageDuration(stage.setupMinutes, stage.minutesPer1000, 1000),
        0,
      ),
      stages,
      updatedAt: row.updatedAt,
    };
  });
}

export async function getTemplate(db: Db, templateId: string): Promise<TemplateItem | null> {
  const [row] = await db
    .select()
    .from(productionTemplates)
    .where(eq(productionTemplates.id, templateId))
    .limit(1);
  if (!row) return null;
  const stages = (await loadTemplateStages(db, [row.id])).get(row.id) ?? [];
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    totalMinutes: stages.reduce(
      (sum, stage) => sum + estimateStageDuration(stage.setupMinutes, stage.minutesPer1000, 1000),
      0,
    ),
    stages,
    updatedAt: row.updatedAt,
  };
}

async function assertTemplateNameFree(db: Db, name: string, excludeId?: string): Promise<void> {
  const rows = await db
    .select({ id: productionTemplates.id, name: productionTemplates.name })
    .from(productionTemplates);
  const wanted = normalizeName(name);
  const duplicate = rows.find((row) => row.id !== excludeId && normalizeName(row.name) === wanted);
  if (duplicate) throw new AppError("الگویی با این نام از قبل وجود دارد.");
}

async function assertTemplateStations(db: Db, stationIds: string[]): Promise<void> {
  const unique = [...new Set(stationIds)];
  const rows = await db
    .select({ id: productionStations.id })
    .from(productionStations)
    .where(inArray(productionStations.id, unique));
  if (rows.length !== unique.length) throw new AppError("ایستگاه انتخاب‌شده پیدا نشد.");
}

export async function createTemplate(
  db: Db,
  actor: ProductionActor,
  raw: { name: string; description: string; stages: TemplateStageRaw[] },
): Promise<{ id: string }> {
  assertManage(actor);
  const data = validateTemplateInput(raw);
  await assertTemplateNameFree(db, data.name);
  await assertTemplateStations(db, data.stages.map((stage) => stage.stationId));

  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(productionTemplates)
      .values({
        name: data.name,
        description: data.description,
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();
    await tx.insert(productionTemplateStages).values(
      data.stages.map((stage, index) => ({
        templateId: row.id,
        position: index + 1,
        name: stage.name,
        stationId: stage.stationId,
        setupMinutes: stage.setupMinutes,
        minutesPer1000: stage.minutesPer1000,
      })),
    );
    return row.id;
  });
  return { id };
}

export async function updateTemplate(
  db: Db,
  actor: ProductionActor,
  templateId: string,
  raw: { name: string; description: string; stages: TemplateStageRaw[] },
): Promise<void> {
  assertManage(actor);
  const existing = await getTemplate(db, templateId);
  if (!existing) throw new AppError("الگوی مسیر پیدا نشد.");
  const data = validateTemplateInput(raw);
  await assertTemplateNameFree(db, data.name, templateId);
  await assertTemplateStations(db, data.stages.map((stage) => stage.stationId));

  await db.transaction(async (tx) => {
    await tx
      .update(productionTemplates)
      .set({
        name: data.name,
        description: data.description,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(productionTemplates.id, templateId));
    await tx
      .delete(productionTemplateStages)
      .where(eq(productionTemplateStages.templateId, templateId));
    await tx.insert(productionTemplateStages).values(
      data.stages.map((stage, index) => ({
        templateId,
        position: index + 1,
        name: stage.name,
        stationId: stage.stationId,
        setupMinutes: stage.setupMinutes,
        minutesPer1000: stage.minutesPer1000,
      })),
    );
  });
}

/** Templates are only copied into jobs, so deleting a template leaves job routes untouched. */
export async function deleteTemplate(
  db: Db,
  actor: ProductionActor,
  templateId: string,
): Promise<void> {
  assertManage(actor);
  const existing = await getTemplate(db, templateId);
  if (!existing) throw new AppError("الگوی مسیر پیدا نشد.");
  await db.delete(productionTemplates).where(eq(productionTemplates.id, templateId));
}

// ---------- job route ----------

export async function getJobProduction(
  db: Db,
  jobId: string,
  now: Date = new Date(),
): Promise<JobProductionDetail | null> {
  let ctx: JobContext;
  try {
    ctx = await loadJobContext(db, jobId);
  } catch {
    return null;
  }

  const assignee = alias(users, "assignee");
  const rows = await db
    .select({
      stage: jobStages,
      stationName: productionStations.name,
      stationKind: productionStations.kind,
      assigneeName: assignee.fullName,
    })
    .from(jobStages)
    .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
    .leftJoin(assignee, eq(jobStages.assigneeId, assignee.id))
    .where(eq(jobStages.jobId, jobId))
    .orderBy(asc(jobStages.position));

  const historyRows = await db
    .select()
    .from(jobStageHistory)
    .where(eq(jobStageHistory.jobId, jobId))
    .orderBy(desc(jobStageHistory.changedAt));
  const historyByStage = new Map<string, StageHistoryEntry[]>();
  for (const row of historyRows) {
    const list = historyByStage.get(row.stageId) ?? [];
    list.push({
      id: row.id,
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      summary: row.summary,
      changedByName: row.changedByName,
      changedAt: row.changedAt,
    });
    historyByStage.set(row.stageId, list);
  }

  const candidates: ConflictCandidate[] = rows
    .filter((row) => row.stage.status !== "done")
    .map((row) => ({
      key: row.stage.id,
      stationId: row.stage.stationId,
      plannedStart: row.stage.plannedStart,
      plannedEnd: row.stage.plannedEnd,
    }));
  const conflictMap = await findStageConflicts(
    db,
    candidates,
    rows.map((row) => row.stage.id),
  );

  const stages: StageItem[] = rows.map((row) => {
    const stage = row.stage;
    const conflicts = conflictMap.get(stage.id) ?? [];
    return {
      id: stage.id,
      jobId: stage.jobId,
      position: stage.position,
      name: stage.name,
      stationId: stage.stationId,
      stationName: row.stationName,
      stationKind: row.stationKind as StationKind,
      assigneeId: stage.assigneeId,
      assigneeName: row.assigneeName,
      setupMinutes: stage.setupMinutes,
      minutesPer1000: stage.minutesPer1000,
      durationMinutes: stage.durationMinutes,
      printedQuantity: stage.printedQuantity,
      wasteQuantity: stage.wasteQuantity,
      paper: stage.paper,
      paperItemId: stage.paperItemId,
      inkCode: stage.inkCode,
      plannedStart: stage.plannedStart,
      plannedEnd: stage.plannedEnd,
      actualStart: stage.actualStart,
      actualEnd: stage.actualEnd,
      actualMinutes: actualMinutesBetween(stage.actualStart, stage.actualEnd),
      remainingMinutes: estimateRemainingMinutes({
        status: stage.status,
        actualStart: stage.actualStart,
        printedQuantity: stage.printedQuantity,
        targetQuantity: ctx.jobQuantity,
        now,
      }),
      status: stage.status as StageStatus,
      note: stage.note,
      isOverdue: isStageOverdue(stage, now),
      conflictIds: conflicts.map((conflict) => conflict.stageId),
      history: historyByStage.get(stage.id) ?? [],
    };
  });

  const conflicts: JobConflictSummary[] = [];
  for (const stage of stages) {
    for (const conflict of conflictMap.get(stage.id) ?? []) {
      conflicts.push({
        stageId: stage.id,
        stageName: stage.name,
        otherStageName: conflict.stageName,
        otherOrderNumber: conflict.orderNumber,
        otherJobDescription: conflict.jobDescription,
        stationName: conflict.stationName,
      });
    }
  }

  return {
    jobId: ctx.jobId,
    orderId: ctx.orderId,
    orderNumber: ctx.orderNumber,
    customerName: ctx.customerName,
    deliveryDate: ctx.deliveryDate,
    jobDescription: ctx.jobDescription,
    jobQuantity: ctx.jobQuantity,
    jobStatus: ctx.jobStatus,
    isClosed: isContextClosed(ctx),
    stages,
    conflicts,
  };
}

/** Builds the production route of a job from a template (copies names, stations and durations). */
export async function applyTemplateToJob(
  db: Db,
  actor: ProductionActor,
  jobId: string,
  raw: { templateId: string; replace?: boolean },
): Promise<{ stagesAdded: number }> {
  assertManage(actor);
  const ctx = await loadJobContext(db, jobId);
  assertRouteEditable(ctx);

  const templateId = (raw.templateId ?? "").trim();
  if (!templateId) throw new AppError("الگوی مسیر را انتخاب کنید.");
  const template = await getTemplate(db, templateId);
  if (!template) throw new AppError("الگوی مسیر پیدا نشد.");
  if (template.stages.length === 0) throw new AppError("این الگو مرحله‌ای ندارد.");

  const existing = await db
    .select({ id: jobStages.id, status: jobStages.status })
    .from(jobStages)
    .where(eq(jobStages.jobId, jobId));

  if (existing.length > 0) {
    if (!raw.replace) {
      throw new AppError(
        "این کار از قبل مسیر تولید دارد. برای ساخت دوباره، گزینه «جایگزینی مراحل فعلی» را بزنید.",
      );
    }
    if (existing.some((stage) => stage.status !== "pending")) {
      throw new AppError("چون مرحله‌ای شروع یا تمام شده، مسیر تولید جایگزین نمی‌شود.");
    }
  }

  await db.transaction(async (tx) => {
    if (existing.length > 0) {
      await tx.delete(jobStages).where(eq(jobStages.jobId, jobId));
    }
    for (let index = 0; index < template.stages.length; index += 1) {
      const stage = template.stages[index];
      // Estimated duration from the job quantity (تیراژ): setup + minutes per 1000 units.
      const durationMinutes = estimateStageDuration(
        stage.setupMinutes,
        stage.minutesPer1000,
        ctx.jobQuantity,
      );
      const [inserted] = await tx
        .insert(jobStages)
        .values({
          jobId,
          position: index + 1,
          name: stage.name,
          stationId: stage.stationId,
          setupMinutes: stage.setupMinutes,
          minutesPer1000: stage.minutesPer1000,
          durationMinutes,
          status: "pending",
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();
      await tx.insert(jobStageHistory).values({
        stageId: inserted.id,
        jobId,
        toStatus: "pending",
        summary: `مرحله از الگوی «${template.name}» ساخته شد؛ مدت تخمینی از روی تیراژ ${toPersianDigits(ctx.jobQuantity)}: ${toPersianDigits(durationMinutes)} دقیقه`,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    }
  });

  return { stagesAdded: template.stages.length };
}

export async function addStage(
  db: Db,
  actor: ProductionActor,
  jobId: string,
  raw: StageFormRaw,
): Promise<{ stageId: string; conflicts: StageConflict[] }> {
  assertManage(actor);
  const ctx = await loadJobContext(db, jobId);
  assertRouteEditable(ctx);

  const data = validateStageInput(raw);
  await resolveStation(db, data.stationId, false);
  await resolveAssignees(db, [data.assigneeId]);
  const paperItemId = await resolvePaperItem(db, data.paperItemId);

  const [positionRow] = await db
    .select({ max: sql<number>`coalesce(max(${jobStages.position}), 0)` })
    .from(jobStages)
    .where(eq(jobStages.jobId, jobId));
  const nextPosition = Number(positionRow?.max ?? 0) + 1;

  const conflictMap = await findStageConflicts(
    db,
    [{ key: "__new", stationId: data.stationId, plannedStart: data.plannedStart, plannedEnd: data.plannedEnd }],
    [],
  );

  const stageId = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(jobStages)
      .values({
        jobId,
        position: nextPosition,
        name: data.name,
        stationId: data.stationId,
        assigneeId: data.assigneeId,
        setupMinutes: data.setupMinutes,
        minutesPer1000: data.minutesPer1000,
        durationMinutes: data.durationMinutes,
        printedQuantity: data.printedQuantity,
        wasteQuantity: data.wasteQuantity,
        paper: data.paper,
        paperItemId,
        inkCode: data.inkCode,
        actualStart: data.actualStart,
        actualEnd: data.actualEnd,
        plannedStart: data.plannedStart,
        plannedEnd: data.plannedEnd,
        note: data.note,
        status: "pending",
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();
    await tx.insert(jobStageHistory).values({
      stageId: inserted.id,
      jobId,
      toStatus: "pending",
      summary: data.plannedStart
        ? `مرحله اضافه شد و برای ${formatSlot(data.plannedStart, data.plannedEnd!)} برنامه‌ریزی شد`
        : "مرحله اضافه شد (بدون زمان برنامه‌ریزی‌شده)",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
    return inserted.id;
  });

  return { stageId, conflicts: conflictMap.get("__new") ?? [] };
}

export async function updateStage(
  db: Db,
  actor: ProductionActor,
  stageId: string,
  raw: StageFormRaw,
): Promise<{ jobId: string; conflicts: StageConflict[] }> {
  assertManage(actor);
  const ctx = await loadStageContext(db, stageId);
  assertRouteEditable(ctx);

  const data = validateStageInput(raw);
  await resolveStation(db, data.stationId, data.stationId === ctx.stage.stationId);
  await resolveAssignees(db, [data.assigneeId]);
  const paperItemId = await resolvePaperItem(db, data.paperItemId, ctx.stage.paperItemId);

  const conflictMap = await findStageConflicts(
    db,
    [{ key: stageId, stationId: data.stationId, plannedStart: data.plannedStart, plannedEnd: data.plannedEnd }],
    [stageId],
  );

  await db.transaction(async (tx) => {
    await tx
      .update(jobStages)
      .set({
        name: data.name,
        stationId: data.stationId,
        assigneeId: data.assigneeId,
        setupMinutes: data.setupMinutes,
        minutesPer1000: data.minutesPer1000,
        durationMinutes: data.durationMinutes,
        printedQuantity: data.printedQuantity,
        wasteQuantity: data.wasteQuantity,
        paper: data.paper,
        paperItemId,
        inkCode: data.inkCode,
        actualStart: data.actualStart,
        actualEnd: data.actualEnd,
        plannedStart: data.plannedStart,
        plannedEnd: data.plannedEnd,
        note: data.note,
        updatedBy: actor.id,
        updatedAt: new Date(),
      })
      .where(eq(jobStages.id, stageId));
    await tx.insert(jobStageHistory).values({
      stageId,
      jobId: ctx.jobId,
      fromStatus: ctx.stage.status,
      toStatus: ctx.stage.status,
      summary: data.plannedStart
        ? `مشخصات مرحله ویرایش شد؛ زمان برنامه: ${formatSlot(data.plannedStart, data.plannedEnd!)}`
        : "مشخصات مرحله ویرایش شد",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
  });

  return { jobId: ctx.jobId, conflicts: conflictMap.get(stageId) ?? [] };
}

/** Moves a stage one step up or down inside the route of its job. */
export async function moveStage(
  db: Db,
  actor: ProductionActor,
  stageId: string,
  direction: "up" | "down",
): Promise<{ jobId: string }> {
  assertManage(actor);
  const ctx = await loadStageContext(db, stageId);
  assertRouteEditable(ctx);

  const rows = await db
    .select({ id: jobStages.id, position: jobStages.position })
    .from(jobStages)
    .where(eq(jobStages.jobId, ctx.jobId))
    .orderBy(asc(jobStages.position));
  const index = rows.findIndex((row) => row.id === stageId);
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || targetIndex < 0 || targetIndex >= rows.length) {
    throw new AppError("جابه‌جایی این مرحله ممکن نیست.");
  }
  const current = rows[index];
  const other = rows[targetIndex];

  await db.transaction(async (tx) => {
    await tx.update(jobStages).set({ position: other.position, updatedBy: actor.id, updatedAt: new Date() }).where(eq(jobStages.id, current.id));
    await tx.update(jobStages).set({ position: current.position, updatedBy: actor.id, updatedAt: new Date() }).where(eq(jobStages.id, other.id));
    await tx.insert(jobStageHistory).values({
      stageId: current.id,
      jobId: ctx.jobId,
      fromStatus: ctx.stage.status,
      toStatus: ctx.stage.status,
      summary: direction === "up" ? "مرحله یک پله بالا جابه‌جا شد" : "مرحله یک پله پایین جابه‌جا شد",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
  });
  return { jobId: ctx.jobId };
}

/** A stage that has started or finished is not removed from the route. */
export async function removeStage(
  db: Db,
  actor: ProductionActor,
  stageId: string,
): Promise<{ jobId: string }> {
  assertManage(actor);
  const ctx = await loadStageContext(db, stageId);
  assertRouteEditable(ctx);
  if (ctx.stage.status === "in_progress" || ctx.stage.status === "done") {
    throw new AppError("مرحله‌ی شروع‌شده یا تمام‌شده حذف نمی‌شود.");
  }

  await db.transaction(async (tx) => {
    await tx.delete(jobStages).where(eq(jobStages.id, stageId));
    const rest = await tx
      .select({ id: jobStages.id })
      .from(jobStages)
      .where(eq(jobStages.jobId, ctx.jobId))
      .orderBy(asc(jobStages.position));
    for (let index = 0; index < rest.length; index += 1) {
      await tx
        .update(jobStages)
        .set({ position: index + 1 })
        .where(eq(jobStages.id, rest[index].id));
    }
  });
  return { jobId: ctx.jobId };
}

export type StageStatusChangeResult = {
  stageStatus: StageStatus;
  jobId: string;
  nextSuggestion: { stageId: string; name: string; plannedStart: Date; plannedEnd: Date } | null;
  /** Paper that was issued from the warehouse when this stage started. */
  paperConsumption: { itemName: string; quantity: number; warehouseName: string } | null;
};

type PaperConsumption = { itemName: string; quantity: number; warehouseName: string };

/**
 * Issues the paper of a stage from the warehouse when the stage starts.
 * The amount is calculated from the job quantity, its sizes and waste (5%).
 * A stage is issued only once, and only when its paper item is tracked.
 */
async function consumePaperForStage(
  tx: Db,
  actor: ProductionActor,
  ctx: Awaited<ReturnType<typeof loadStageContext>>,
  now: Date,
): Promise<PaperConsumption | null> {
  if (!ctx.stage.paperItemId) return null;
  const [item] = await tx
    .select({
      id: catalogItems.id,
      name: catalogItems.name,
      trackInventory: catalogItems.trackInventory,
      paperSize: catalogItems.paperSize,
    })
    .from(catalogItems)
    .where(eq(catalogItems.id, ctx.stage.paperItemId))
    .limit(1);
  if (!item || !item.trackInventory) return null;

  const sheets = estimatePaperSheets({
    quantity: ctx.jobQuantity,
    runSize: ctx.jobRunSize,
    printSize: ctx.jobPrintSize,
    paperSize: item.paperSize,
  });
  if (sheets <= 0) return null;

  const [existing] = await tx
    .select({ id: inventoryTransactions.id })
    .from(inventoryTransactions)
    .where(
      and(
        eq(inventoryTransactions.jobStageId, ctx.stage.id),
        eq(inventoryTransactions.type, "out"),
      ),
    )
    .limit(1);
  if (existing) return null;

  const [warehouse] = await tx
    .select()
    .from(warehouses)
    .where(eq(warehouses.isActive, true))
    .orderBy(asc(warehouses.name))
    .limit(1);
  if (!warehouse) throw new AppError("انبار فعالی برای برداشت کاغذ وجود ندارد.");

  const [stockRow] = await tx
    .select({ total: sql<string>`coalesce(sum(${inventoryTransactions.quantity}), 0)` })
    .from(inventoryTransactions)
    .where(
      and(
        eq(inventoryTransactions.itemId, item.id),
        eq(inventoryTransactions.warehouseId, warehouse.id),
      ),
    );
  const stock = Math.round(Number(stockRow?.total ?? 0) * 1000) / 1000;
  if (stock < sheets) {
    throw new AppError(
      `موجودی کاغذ «${item.name}» در «${warehouse.name}» کافی نیست: موجودی ${toPersianDigits(stock)}، لازم ${toPersianDigits(sheets)}. اول کاغذ را به انبار برسانید یا کاغذ مرحله را عوض کنید.`,
    );
  }

  await tx.insert(inventoryTransactions).values({
    itemId: item.id,
    warehouseId: warehouse.id,
    type: "out",
    quantity: -sheets,
    countedQuantity: null,
    occurredOn: todayIsoDate(now),
    note: `مصرف خودکار کاغذ مرحله «${ctx.stage.name}» — کار «${ctx.jobDescription}»`.slice(0, 500),
    orderId: ctx.orderId,
    jobId: ctx.jobId,
    jobStageId: ctx.stage.id,
    createdBy: actor.id,
    createdByName: actor.fullName,
  });

  return { itemName: item.name, quantity: sheets, warehouseName: warehouse.name };
}

/**
 * Changes the status of one stage.
 * - production.manage: any stage;
 * - production.update_own_stage: only stages where the user is the assignee.
 * Starting fills actualStart, finishing fills actualEnd and suggests the start
 * of the next stage (its planned start becomes the real end of this stage).
 */
export type StageWorkLogRaw = {
  printedQuantity?: string;
  wasteQuantity?: string;
  actualStart?: string;
  actualEnd?: string;
};

/**
 * Changes the status of one stage and records the work log of the station.
 * - production.manage: any stage;
 * - production.update_own_stage: only stages where the user is the assignee.
 * Starting fills actualStart, finishing fills actualEnd and suggests the start
 * of the next stage (its planned start becomes the real end of this stage).
 * The station can give its own real start and end (Tehran local), the printed
 * quantity and the waste quantity. With the same status only the work log is saved.
 */
export async function changeStageStatus(
  db: Db,
  actor: ProductionActor,
  stageId: string,
  raw: { status: string; note: string } & StageWorkLogRaw,
): Promise<StageStatusChangeResult> {
  const canManage = hasPermission(actor.permissions, "production.manage");
  const canOwn = hasPermission(actor.permissions, "production.update_own_stage");
  if (!canManage && !canOwn) throw new AppError("شما به این کار دسترسی ندارید.");

  const ctx = await loadStageContext(db, stageId);
  assertRouteEditable(ctx);

  if (!canManage && ctx.stage.assigneeId !== actor.id) {
    throw new AppError("شما فقط می‌توانید مرحله‌هایی را که مسئولشان هستید تغییر دهید.");
  }
  // The manager sets the route; the station follows it in order.

  const status = (raw.status ?? "").trim();
  if (!isStageStatus(status)) throw new AppError("وضعیت انتخاب‌شده معتبر نیست.");
  const from = ctx.stage.status as StageStatus;
  const sameStatus = from === status;
  if (!sameStatus && !canChangeStageStatus(from, status)) {
    throw new AppError(
      `تغییر وضعیت مرحله از «${stageStatusLabel(from)}» به «${stageStatusLabel(status)}» مجاز نیست.`,
    );
  }
  if (!sameStatus && status === "in_progress") {
    await assertStageOrderReady(db, ctx.stage);
  }
  if (sameStatus && !canManage && from === "pending") {
    throw new AppError("این مرحله هنوز شروع نشده است. اول با تغییر وضعیت آن را شروع کنید.");
  }
  const note = validateStageNote(raw.note ?? "");
  const now = new Date();

  const hasPrinted = raw.printedQuantity !== undefined;
  const hasWaste = raw.wasteQuantity !== undefined;
  const printed = hasPrinted ? parseOptionalQuantity(raw.printedQuantity, "تعداد تولید") : undefined;
  const waste = hasWaste ? parseOptionalQuantity(raw.wasteQuantity, "تعداد ضایعات") : undefined;
  const providedStart =
    raw.actualStart !== undefined ? parseOptionalActualTime(raw.actualStart, "زمان شروع واقعی") : undefined;
  const providedEnd =
    raw.actualEnd !== undefined ? parseOptionalActualTime(raw.actualEnd, "زمان پایان واقعی") : undefined;

  const updates: Partial<StageRow> = {
    updatedBy: actor.id,
    updatedAt: now,
  };

  if (!sameStatus) updates.status = status;
  if (note) updates.note = note;
  if (hasPrinted) updates.printedQuantity = printed ?? null;
  if (hasWaste) updates.wasteQuantity = waste ?? null;

  if (!sameStatus) {
    if (status === "in_progress") {
      updates.actualStart = providedStart ?? ctx.stage.actualStart ?? now;
      if (from === "done") updates.actualEnd = null;
    } else if (status === "done") {
      updates.actualStart = providedStart ?? ctx.stage.actualStart ?? now;
      updates.actualEnd = providedEnd ?? now;
    }
  } else {
    if (providedStart) updates.actualStart = providedStart;
    if (providedEnd) {
      if (status !== "done") {
        throw new AppError("زمان پایان واقعی را فقط وقتی وضعیت مرحله «تمام‌شده» است وارد کنید.");
      }
      updates.actualEnd = providedEnd;
    }
  }

  const finalStart = updates.actualStart !== undefined ? updates.actualStart : ctx.stage.actualStart;
  const finalEnd = updates.actualEnd !== undefined ? updates.actualEnd : ctx.stage.actualEnd;
  if (finalStart && finalEnd && finalEnd.getTime() <= finalStart.getTime()) {
    throw new AppError("زمان پایان واقعی باید بعد از زمان شروع واقعی باشد.");
  }

  // Drop values that did not change and remember what really changed.
  const changedFields: string[] = [];
  if (updates.printedQuantity !== undefined) {
    if (updates.printedQuantity === ctx.stage.printedQuantity) delete updates.printedQuantity;
    else changedFields.push("تعداد تولید");
  }
  if (updates.wasteQuantity !== undefined) {
    if (updates.wasteQuantity === ctx.stage.wasteQuantity) delete updates.wasteQuantity;
    else changedFields.push("تعداد ضایعات");
  }
  if (updates.actualStart !== undefined) {
    if (updates.actualStart?.getTime() === ctx.stage.actualStart?.getTime()) delete updates.actualStart;
    else changedFields.push("شروع واقعی");
  }
  if (updates.actualEnd !== undefined) {
    if (updates.actualEnd?.getTime() === ctx.stage.actualEnd?.getTime()) delete updates.actualEnd;
    else changedFields.push("پایان واقعی");
  }
  if (updates.note !== undefined) {
    if (updates.note === ctx.stage.note) delete updates.note;
    else changedFields.push("یادداشت");
  }

  if (sameStatus && changedFields.length === 0) {
    throw new AppError("وضعیت مرحله عوض نشده است.");
  }

  const workParts: string[] = [];
  if (updates.printedQuantity !== undefined && updates.printedQuantity !== null) {
    workParts.push(`تعداد تولید: ${toPersianDigits(updates.printedQuantity)}`);
  }
  if (updates.wasteQuantity !== undefined && updates.wasteQuantity !== null) {
    workParts.push(`تعداد ضایعات: ${toPersianDigits(updates.wasteQuantity)}`);
  }
  if (updates.actualStart) workParts.push(`شروع واقعی: ${formatTehranTime(updates.actualStart)}`);
  if (updates.actualEnd) workParts.push(`پایان واقعی: ${formatTehranTime(updates.actualEnd)}`);

  const summary = sameStatus
    ? `اطلاعات کار ثبت شد: ${changedFields.join("، ")}${note ? ` — ${note}` : ""}`
    : `تغییر وضعیت به «${stageStatusLabel(status)}»${note ? ` — ${note}` : ""}${
        sameStatus || workParts.length === 0 ? "" : ` (${workParts.join("، ")})`
      }`;

  let nextSuggestion: StageStatusChangeResult["nextSuggestion"] = null;

  const paperConsumption = await db.transaction(async (tx) => {
    let consumed: PaperConsumption | null = null;
    if (!sameStatus && status === "in_progress") {
      consumed = await consumePaperForStage(tx as unknown as Db, actor, ctx, now);
    }
    await tx.update(jobStages).set(updates).where(eq(jobStages.id, stageId));
    await tx.insert(jobStageHistory).values({
      stageId,
      jobId: ctx.jobId,
      fromStatus: from,
      toStatus: status,
      summary,
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    if (status === "done") {
      const rest = await tx
        .select()
        .from(jobStages)
        .where(eq(jobStages.jobId, ctx.jobId))
        .orderBy(asc(jobStages.position));
      const next = rest.find((stage) => stage.position > ctx.stage.position && stage.status !== "done");
      if (next) {
        const finishedEnd = updates.actualEnd ?? ctx.stage.actualEnd ?? now;
        const suggestion = nextStageSuggestion({ durationMinutes: next.durationMinutes }, finishedEnd);
        await tx
          .update(jobStages)
          .set({
            plannedStart: suggestion.plannedStart,
            plannedEnd: suggestion.plannedEnd,
            updatedBy: actor.id,
            updatedAt: now,
          })
          .where(eq(jobStages.id, next.id));
        await tx.insert(jobStageHistory).values({
          stageId: next.id,
          jobId: ctx.jobId,
          fromStatus: next.status,
          toStatus: next.status,
          summary: `زمان برنامه‌ریزی‌شده از پایان واقعی مرحله «${ctx.stage.name}» به‌روز شد: ${formatSlot(suggestion.plannedStart, suggestion.plannedEnd)}`,
          changedBy: actor.id,
          changedByName: actor.fullName,
        });
        nextSuggestion = {
          stageId: next.id,
          name: next.name,
          plannedStart: suggestion.plannedStart,
          plannedEnd: suggestion.plannedEnd,
        };
      }
    }
    return consumed;
  });

  return { stageStatus: status, jobId: ctx.jobId, nextSuggestion, paperConsumption };
}

export type AutoScheduleResult = {
  jobId: string;
  scheduledCount: number;
  changedCount: number;
  firstStart: Date;
  lastEnd: Date;
  conflicts: StageConflict[];
};

/**
 * Auto-scheduling: packs all remaining stages of one job back to back.
 * The anchor is the real end of the last finished stage, else `startAt` when
 * given (tests, manual start), else now (rounded up to 5 minutes).
 */
export async function autoScheduleJob(
  db: Db,
  actor: ProductionActor,
  jobId: string,
  options: { startAt?: Date; now?: Date } = {},
): Promise<AutoScheduleResult> {
  assertManage(actor);
  const ctx = await loadJobContext(db, jobId);
  assertRouteEditable(ctx);

  const stages = await db
    .select()
    .from(jobStages)
    .where(eq(jobStages.jobId, jobId))
    .orderBy(asc(jobStages.position));
  if (stages.length === 0) throw new AppError("این کار هنوز مرحله‌ای ندارد.");

  const remaining = stages.filter((stage) => stage.status !== "done");
  if (remaining.length === 0) throw new AppError("همه‌ی مراحل این کار تمام شده‌اند.");

  const now = options.now ?? new Date();
  const doneEnds = stages
    .filter((stage) => stage.status === "done" && stage.actualEnd)
    .map((stage) => stage.actualEnd!.getTime());
  const anchorBase =
    options.startAt ?? (doneEnds.length > 0 ? new Date(Math.max(...doneEnds)) : now);
  const anchor = options.startAt ? anchorBase : roundUpToStep(anchorBase, 5);

  const slots = autoScheduleChain(
    stages.map((stage) => ({
      id: stage.id,
      position: stage.position,
      status: stage.status,
      durationMinutes: stage.durationMinutes,
    })),
    anchor,
  );
  const byId = new Map(stages.map((stage) => [stage.id, stage]));

  const changed = slots.filter((slot) => {
    const stage = byId.get(slot.id)!;
    return (
      !stage.plannedStart ||
      !stage.plannedEnd ||
      stage.plannedStart.getTime() !== slot.plannedStart.getTime() ||
      stage.plannedEnd.getTime() !== slot.plannedEnd.getTime()
    );
  });

  const conflictMap = await findStageConflicts(
    db,
    slots.map((slot) => ({
      key: slot.id,
      stationId: byId.get(slot.id)!.stationId,
      plannedStart: slot.plannedStart,
      plannedEnd: slot.plannedEnd,
    })),
    stages.map((stage) => stage.id),
  );

  await db.transaction(async (tx) => {
    for (const slot of changed) {
      const stage = byId.get(slot.id)!;
      await tx
        .update(jobStages)
        .set({
          plannedStart: slot.plannedStart,
          plannedEnd: slot.plannedEnd,
          updatedBy: actor.id,
          updatedAt: now,
        })
        .where(eq(jobStages.id, slot.id));
      await tx.insert(jobStageHistory).values({
        stageId: slot.id,
        jobId,
        fromStatus: stage.status,
        toStatus: stage.status,
        summary: `زمان‌بندی خودکار: ${formatSlot(slot.plannedStart, slot.plannedEnd)}`,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    }
  });

  const conflicts: StageConflict[] = [];
  for (const slot of slots) {
    conflicts.push(...(conflictMap.get(slot.id) ?? []));
  }

  return {
    jobId,
    scheduledCount: slots.length,
    changedCount: changed.length,
    firstStart: slots[0].plannedStart,
    lastEnd: slots[slots.length - 1].plannedEnd,
    conflicts,
  };
}

export type PlannerAutoScheduleResult = {
  scheduledCount: number;
  jobCount: number;
  firstStart: Date | null;
  lastEnd: Date | null;
  conflicts: StageConflict[];
};

/**
 * Week-planner auto-scheduling: every open stage without planned time is put
 * on its station, back to back and without overlap. Jobs come first by the
 * nearest delivery date, and the stages of one job keep their route order.
 */
export async function autoScheduleUnscheduledStages(
  db: Db,
  actor: ProductionActor,
  options: { now?: Date } = {},
): Promise<PlannerAutoScheduleResult> {
  assertManage(actor);
  const now = options.now ?? new Date();

  const rows = await db
    .select({ stage: jobStages })
    .from(jobStages)
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .where(
      and(
        ne(jobs.status, "delivered"),
        ne(jobs.status, "cancelled"),
        ne(orders.status, "delivered"),
        ne(orders.status, "cancelled"),
      ),
    )
    .orderBy(asc(orders.deliveryDate), asc(jobs.id), asc(jobStages.position));

  const jobOrder: string[] = [];
  const stagesByJob = new Map<string, PackStageInput[]>();
  for (const row of rows) {
    const list = stagesByJob.get(row.stage.jobId) ?? [];
    if (list.length === 0) jobOrder.push(row.stage.jobId);
    list.push({
      id: row.stage.id,
      jobId: row.stage.jobId,
      position: row.stage.position,
      stationId: row.stage.stationId,
      durationMinutes: row.stage.durationMinutes,
      status: row.stage.status,
      plannedStart: row.stage.plannedStart,
      plannedEnd: row.stage.plannedEnd,
      actualStart: row.stage.actualStart,
    });
    stagesByJob.set(row.stage.jobId, list);
  }

  const pending = rows.map((row) => row.stage).filter((stage) => isUnscheduledStage(stage));
  if (pending.length === 0) {
    throw new AppError("مرحله‌ی بدون زمان‌بندی وجود ندارد. همه‌ی مراحل باز زمان‌بندی دارند.");
  }

  const anchor = roundUpToStep(now, 5);
  const slots = packUnscheduledStages(
    jobOrder.map((jobId) => ({ jobId, stages: stagesByJob.get(jobId) ?? [] })),
    anchor,
    now,
  );
  const byId = new Map(rows.map((row) => [row.stage.id, row.stage]));
  const jobIds = new Set(slots.map((slot) => byId.get(slot.id)!.jobId));

  await db.transaction(async (tx) => {
    for (const slot of slots) {
      const stage = byId.get(slot.id)!;
      await tx
        .update(jobStages)
        .set({
          plannedStart: slot.plannedStart,
          plannedEnd: slot.plannedEnd,
          updatedBy: actor.id,
          updatedAt: now,
        })
        .where(eq(jobStages.id, slot.id));
      await tx.insert(jobStageHistory).values({
        stageId: slot.id,
        jobId: stage.jobId,
        fromStatus: stage.status,
        toStatus: stage.status,
        summary: `زمان‌بندی خودکار برنامه هفته: ${formatSlot(slot.plannedStart, slot.plannedEnd)}`,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    }
  });

  const conflictMap = await findStageConflicts(
    db,
    slots.map((slot) => ({
      key: slot.id,
      stationId: byId.get(slot.id)!.stationId,
      plannedStart: slot.plannedStart,
      plannedEnd: slot.plannedEnd,
    })),
    slots.map((slot) => slot.id),
  );
  const conflicts = slots.flatMap((slot) => conflictMap.get(slot.id) ?? []);
  const firstStart = new Date(Math.min(...slots.map((slot) => slot.plannedStart.getTime())));
  const lastEnd = new Date(Math.max(...slots.map((slot) => slot.plannedEnd.getTime())));

  return {
    scheduledCount: slots.length,
    jobCount: jobIds.size,
    firstStart,
    lastEnd,
    conflicts,
  };
}

export type StageEditData = {
  stage: {
    id: string;
    jobId: string;
    name: string;
    stationId: string;
    assigneeId: string | null;
    setupMinutes: number;
    minutesPer1000: number;
    durationMinutes: number;
    plannedStart: Date | null;
    plannedEnd: Date | null;
    actualStart: Date | null;
    actualEnd: Date | null;
    printedQuantity: number | null;
    wasteQuantity: number | null;
    paper: string | null;
    paperItemId: string | null;
    inkCode: string | null;
    status: StageStatus;
    note: string | null;
  };
  jobId: string;
  orderId: string;
  orderNumber: string;
  jobDescription: string;
  jobQuantity: number;
  isClosed: boolean;
};

/** Data for the edit form of one stage. Returns null when the stage does not exist. */
export async function getStageForEdit(db: Db, stageId: string): Promise<StageEditData | null> {
  try {
    const ctx = await loadStageContext(db, stageId);
    return {
      stage: {
        id: ctx.stage.id,
        jobId: ctx.stage.jobId,
        name: ctx.stage.name,
        stationId: ctx.stage.stationId,
        assigneeId: ctx.stage.assigneeId,
        setupMinutes: ctx.stage.setupMinutes,
        minutesPer1000: ctx.stage.minutesPer1000,
        durationMinutes: ctx.stage.durationMinutes,
        plannedStart: ctx.stage.plannedStart,
        plannedEnd: ctx.stage.plannedEnd,
        actualStart: ctx.stage.actualStart,
        actualEnd: ctx.stage.actualEnd,
        printedQuantity: ctx.stage.printedQuantity,
        wasteQuantity: ctx.stage.wasteQuantity,
        paper: ctx.stage.paper,
        paperItemId: ctx.stage.paperItemId,
        inkCode: ctx.stage.inkCode,
        status: ctx.stage.status as StageStatus,
        note: ctx.stage.note,
      },
      jobId: ctx.jobId,
      orderId: ctx.orderId,
      orderNumber: ctx.orderNumber,
      jobDescription: ctx.jobDescription,
      jobQuantity: ctx.jobQuantity,
      isClosed: isContextClosed(ctx),
    };
  } catch {
    return null;
  }
}

// ---------- views ----------

const assigneeUsers = alias(users, "assignee");

type ScheduleRow = {
  stage: StageRow;
  stationName: string;
  stationKind: string;
  stationIsActive: boolean;
  jobId: string;
  orderId: string;
  orderNumber: string;
  jobDescription: string;
  customerName: string;
  deliveryDate: string;
  assigneeName: string | null;
};

function scheduleBaseQuery(db: Db) {
  return db
    .select({
      stage: jobStages,
      stationName: productionStations.name,
      stationKind: productionStations.kind,
      stationIsActive: productionStations.isActive,
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      jobDescription: jobs.description,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
      assigneeName: assigneeUsers.fullName,
    })
    .from(jobStages)
    .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .leftJoin(assigneeUsers, eq(jobStages.assigneeId, assigneeUsers.id));
}

function toScheduleItem(row: ScheduleRow, now: Date, conflictIds: string[]): ScheduleStageItem {
  return {
    id: row.stage.id,
    jobId: row.jobId,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    jobDescription: row.jobDescription,
    customerName: row.customerName,
    deliveryDate: row.deliveryDate,
    name: row.stage.name,
    stationId: row.stage.stationId,
    stationName: row.stationName,
    assigneeName: row.assigneeName,
    durationMinutes: row.stage.durationMinutes,
    plannedStart: row.stage.plannedStart,
    plannedEnd: row.stage.plannedEnd,
    actualStart: row.stage.actualStart,
    actualEnd: row.stage.actualEnd,
    status: row.stage.status as StageStatus,
    isOverdue: isStageOverdue(row.stage, now),
    conflictIds,
  };
}

/**
 * A stage belongs to a day when its planned range overlaps the day, or when it
 * was really running during that day. A running stage without an end is
 * treated as running up to `now`, so it does not appear on future days.
 */
function overlapsDay(stage: StageRow, dayStart: Date, dayEnd: Date, now: Date): boolean {
  if (
    stage.plannedStart &&
    stage.plannedEnd &&
    rangesOverlap(stage.plannedStart, stage.plannedEnd, dayStart, dayEnd)
  ) {
    return true;
  }
  if (stage.status === "in_progress" || stage.status === "paused") {
    const runningEnd = stage.actualEnd ?? now;
    if (stage.actualStart && rangesOverlap(stage.actualStart, runningEnd, dayStart, dayEnd)) {
      return true;
    }
  }
  return false;
}

/** Daily schedule: for every station, the stages planned on that Tehran calendar day. */
export async function getDailySchedule(
  db: Db,
  rawDate: string,
  now: Date = new Date(),
): Promise<DailySchedule> {
  const date = isIsoDate(rawDate) ? rawDate : todayIsoDate(now);
  const { start: dayStart, end: dayEnd } = tehranDayRange(date);

  const rows = await scheduleBaseQuery(db).where(
    or(
      and(
        isNotNull(jobStages.plannedStart),
        isNotNull(jobStages.plannedEnd),
        lt(jobStages.plannedStart, dayEnd),
        gt(jobStages.plannedEnd, dayStart),
      ),
      and(
        inArray(jobStages.status, ["in_progress", "paused"]),
        isNotNull(jobStages.actualStart),
        lt(jobStages.actualStart, dayEnd),
        or(isNull(jobStages.actualEnd), gt(jobStages.actualEnd, dayStart)),
      ),
    ),
  );

  const dayStages = (rows as ScheduleRow[]).filter((row) =>
    overlapsDay(row.stage, dayStart, dayEnd, now),
  );
  dayStages.sort((a, b) => {
    const aTime = (a.stage.plannedStart ?? a.stage.actualStart)?.getTime() ?? 0;
    const bTime = (b.stage.plannedStart ?? b.stage.actualStart)?.getTime() ?? 0;
    return aTime - bTime;
  });

  const pairs = findConflicts(
    dayStages.map((row) => ({
      id: row.stage.id,
      stationId: row.stage.stationId,
      status: row.stage.status,
      plannedStart: row.stage.plannedStart,
      plannedEnd: row.stage.plannedEnd,
    })),
  );
  const conflictIds = new Map<string, string[]>();
  const conflictPairs: Array<{ aId: string; bId: string }> = [];
  for (const [a, b] of pairs) {
    conflictIds.set(a.id, [...(conflictIds.get(a.id) ?? []), b.id]);
    conflictIds.set(b.id, [...(conflictIds.get(b.id) ?? []), a.id]);
    conflictPairs.push({ aId: a.id, bId: b.id });
  }

  const stations = await listStations(db, { includeInactive: true });
  const groups: ScheduleStationGroup[] = stations
    .map((station) => {
      const stationRows = dayStages.filter((row) => row.stage.stationId === station.id);
      return {
        stationId: station.id,
        stationName: station.name,
        stationKind: station.kind,
        isActive: station.isActive,
        stages: stationRows.map((row) => toScheduleItem(row, now, conflictIds.get(row.stage.id) ?? [])),
        conflictPairs: conflictPairs.filter((pair) =>
          stationRows.some((row) => row.stage.id === pair.aId || row.stage.id === pair.bId),
        ),
      };
    })
    .filter((group) => group.isActive || group.stages.length > 0);

  return {
    date,
    totalStages: dayStages.length,
    overdueCount: dayStages.filter((row) => isStageOverdue(row.stage, now)).length,
    groups,
  };
}

/** Simple weekly view: 7 days starting from startDate with counts per station. */
export async function getWeekSchedule(
  db: Db,
  rawStart: string,
  now: Date = new Date(),
): Promise<WeekSchedule> {
  const startDate = isIsoDate(rawStart) ? rawStart : todayIsoDate(now);
  const days: WeekDaySummary[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDaysIso(startDate, offset);
    const day = await getDailySchedule(db, date, now);
    const stationCounts = new Map<string, number>();
    for (const group of day.groups) {
      if (group.stages.length > 0) stationCounts.set(group.stationName, group.stages.length);
    }
    days.push({
      date,
      weekday: weekdayLabel(date),
      stageCount: day.totalStages,
      overdueCount: day.overdueCount,
      stations: [...stationCounts.entries()]
        .map(([stationName, count]) => ({ stationName, count }))
        .sort((a, b) => b.count - a.count || a.stationName.localeCompare(b.stationName, "fa")),
    });
  }
  return { startDate, days };
}

/** Stages assigned to one user: overdue, today and tomorrow (Tehran calendar). */
export async function listMyStages(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<MyStages> {
  const todayIso = toTehranDate(now);
  const tomorrowIso = addDaysIso(todayIso, 1);
  const today = tehranDayRange(todayIso);
  const tomorrow = tehranDayRange(tomorrowIso);

  const rows = await scheduleBaseQuery(db).where(
    and(eq(jobStages.assigneeId, userId), ne(jobStages.status, "done")),
  );

  const items = (rows as ScheduleRow[]).map((row) => toScheduleItem(row, now, []));
  const time = (item: ScheduleStageItem) => (item.plannedStart ?? item.actualStart)?.getTime() ?? 0;

  const overdue = items.filter((item) => item.isOverdue).sort((a, b) => time(a) - time(b));
  const overlapsRange = (item: ScheduleStageItem, range: { start: Date; end: Date }) => {
    if (item.plannedStart && item.plannedEnd) {
      return rangesOverlap(item.plannedStart, item.plannedEnd, range.start, range.end);
    }
    if (item.plannedStart) {
      return item.plannedStart >= range.start && item.plannedStart < range.end;
    }
    if (item.actualStart && (item.status === "in_progress" || item.status === "paused")) {
      return item.actualStart < range.end && (!item.actualEnd || item.actualEnd > range.start);
    }
    return false;
  };
  const todays = items
    .filter((item) => !item.isOverdue && overlapsRange(item, today))
    .sort((a, b) => time(a) - time(b));
  const tomorrows = items
    .filter((item) => !item.isOverdue && overlapsRange(item, tomorrow))
    .sort((a, b) => time(a) - time(b));

  return { today: todays, tomorrow: tomorrows, overdue };
}

/**
 * Open stages assigned to one user for the station entry page, grouped by
 * overdue, today, tomorrow and later (Tehran calendar). A stage that still has
 * an unfinished earlier stage in its job is marked as blocked.
 */
export async function listMyWorkStages(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<MyWorkStages> {
  const rows = await db
    .select({
      stage: jobStages,
      stationId: productionStations.id,
      stationName: productionStations.name,
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      jobDescription: jobs.description,
      jobQuantity: jobs.quantity,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
    })
    .from(jobStages)
    .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(and(eq(jobStages.assigneeId, userId), ne(jobStages.status, "done")));

  const jobIds = [...new Set(rows.map((row) => row.jobId))];
  const stagesByJob = new Map<string, Array<{ position: number; status: string }>>();
  if (jobIds.length > 0) {
    const all = await db
      .select({ jobId: jobStages.jobId, position: jobStages.position, status: jobStages.status })
      .from(jobStages)
      .where(inArray(jobStages.jobId, jobIds))
      .orderBy(asc(jobStages.position));
    for (const row of all) {
      const list = stagesByJob.get(row.jobId) ?? [];
      list.push({ position: row.position, status: row.status });
      stagesByJob.set(row.jobId, list);
    }
  }

  const items: MyWorkStage[] = rows.map((row) => {
    const stage = row.stage;
    const blockedByPrevious = (stagesByJob.get(row.jobId) ?? []).some(
      (other) => other.position < stage.position && other.status !== "done",
    );
    return {
      id: stage.id,
      jobId: row.jobId,
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      jobDescription: row.jobDescription,
      jobQuantity: row.jobQuantity,
      customerName: row.customerName,
      deliveryDate: row.deliveryDate,
      name: stage.name,
      stationId: row.stationId,
      stationName: row.stationName,
      setupMinutes: stage.setupMinutes,
      minutesPer1000: stage.minutesPer1000,
      durationMinutes: stage.durationMinutes,
      paper: stage.paper,
      inkCode: stage.inkCode,
      printedQuantity: stage.printedQuantity,
      wasteQuantity: stage.wasteQuantity,
      plannedStart: stage.plannedStart,
      plannedEnd: stage.plannedEnd,
      actualStart: stage.actualStart,
      actualEnd: stage.actualEnd,
      actualMinutes: actualMinutesBetween(stage.actualStart, stage.actualEnd),
      remainingMinutes: estimateRemainingMinutes({
        status: stage.status,
        actualStart: stage.actualStart,
        printedQuantity: stage.printedQuantity,
        targetQuantity: row.jobQuantity,
        now,
      }),
      status: stage.status as StageStatus,
      note: stage.note,
      isOverdue: isStageOverdue(stage, now),
      blockedByPrevious,
    };
  });

  const todayIso = toTehranDate(now);
  const tomorrowIso = addDaysIso(todayIso, 1);
  const today = tehranDayRange(todayIso);
  const tomorrow = tehranDayRange(tomorrowIso);
  const time = (item: MyWorkStage) => (item.plannedStart ?? item.actualStart)?.getTime() ?? 0;
  const hitsRange = (item: MyWorkStage, range: { start: Date; end: Date }) => {
    if (item.plannedStart && item.plannedEnd) {
      return rangesOverlap(item.plannedStart, item.plannedEnd, range.start, range.end);
    }
    if (item.plannedStart) {
      return item.plannedStart >= range.start && item.plannedStart < range.end;
    }
    if (item.actualStart && (item.status === "in_progress" || item.status === "paused")) {
      return item.actualStart < range.end && (!item.actualEnd || item.actualEnd > range.start);
    }
    return false;
  };

  const overdue = items.filter((item) => item.isOverdue).sort((a, b) => time(a) - time(b));
  const rest = items.filter((item) => !item.isOverdue);
  const todayItems = rest.filter((item) => hitsRange(item, today)).sort((a, b) => time(a) - time(b));
  const tomorrowItems = rest
    .filter((item) => !todayItems.includes(item) && hitsRange(item, tomorrow))
    .sort((a, b) => time(a) - time(b));
  const later = rest
    .filter((item) => !todayItems.includes(item) && !tomorrowItems.includes(item))
    .sort((a, b) => time(a) - time(b));

  return { overdue, today: todayItems, tomorrow: tomorrowItems, later };
}

/**
 * Weekly planning board: every stage that has planned (or real running) time in
 * the week from Saturday to Friday, day by day, plus the open stages that still
 * have no planned time.
 */
export async function getPlannerWeek(
  db: Db,
  rawStart: string,
  now: Date = new Date(),
): Promise<PlannerWeek> {
  const startDate = startOfWeekIso(isIsoDate(rawStart) ? rawStart : todayIsoDate(now));
  const endDate = addDaysIso(startDate, 6);
  const weekStart = tehranDayRange(startDate).start;
  const weekEnd = tehranDayRange(endDate).end;

  const rows = await scheduleBaseQuery(db).where(
    or(
      and(
        isNotNull(jobStages.plannedStart),
        isNotNull(jobStages.plannedEnd),
        lt(jobStages.plannedStart, weekEnd),
        gt(jobStages.plannedEnd, weekStart),
      ),
      and(
        inArray(jobStages.status, ["in_progress", "paused"]),
        isNotNull(jobStages.actualStart),
        lt(jobStages.actualStart, weekEnd),
        or(isNull(jobStages.actualEnd), gt(jobStages.actualEnd, weekStart)),
      ),
    ),
  );
  const weekRows = rows as ScheduleRow[];

  const pairs = findConflicts(
    weekRows.map((row) => ({
      id: row.stage.id,
      stationId: row.stage.stationId,
      status: row.stage.status,
      plannedStart: row.stage.plannedStart,
      plannedEnd: row.stage.plannedEnd,
    })),
  );
  const conflictIds = new Map<string, string[]>();
  for (const [a, b] of pairs) {
    conflictIds.set(a.id, [...(conflictIds.get(a.id) ?? []), b.id]);
    conflictIds.set(b.id, [...(conflictIds.get(b.id) ?? []), a.id]);
  }

  const days: PlannerDay[] = [];
  const overdueIds = new Set<string>();
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDaysIso(startDate, offset);
    const { start: dayStart, end: dayEnd } = tehranDayRange(date);
    const dayRows = weekRows
      .filter((row) => overlapsDay(row.stage, dayStart, dayEnd, now))
      .sort((a, b) => {
        const aTime = (a.stage.plannedStart ?? a.stage.actualStart)?.getTime() ?? 0;
        const bTime = (b.stage.plannedStart ?? b.stage.actualStart)?.getTime() ?? 0;
        return aTime - bTime;
      });
    for (const row of dayRows) {
      if (isStageOverdue(row.stage, now)) overdueIds.add(row.stage.id);
    }
    days.push({
      date,
      weekday: weekdayLabel(date),
      stages: dayRows.map((row) => toScheduleItem(row, now, conflictIds.get(row.stage.id) ?? [])),
    });
  }

  const unscheduledRows = await db
    .select({
      stage: jobStages,
      stationName: productionStations.name,
      jobId: jobs.id,
      orderId: orders.id,
      orderNumber: orders.number,
      jobDescription: jobs.description,
      customerName: customers.name,
      deliveryDate: orders.deliveryDate,
      assigneeName: assigneeUsers.fullName,
    })
    .from(jobStages)
    .innerJoin(productionStations, eq(jobStages.stationId, productionStations.id))
    .innerJoin(jobs, eq(jobStages.jobId, jobs.id))
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .leftJoin(assigneeUsers, eq(jobStages.assigneeId, assigneeUsers.id))
    .where(
      and(
        ne(jobStages.status, "done"),
        or(isNull(jobStages.plannedStart), isNull(jobStages.plannedEnd)),
        ne(jobs.status, "delivered"),
        ne(jobs.status, "cancelled"),
        ne(orders.status, "delivered"),
        ne(orders.status, "cancelled"),
      ),
    )
    .orderBy(asc(orders.deliveryDate), asc(jobStages.position));

  const unscheduled: PlannerUnscheduledStage[] = unscheduledRows.map((row) => ({
    id: row.stage.id,
    jobId: row.jobId,
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    jobDescription: row.jobDescription,
    customerName: row.customerName,
    deliveryDate: row.deliveryDate,
    name: row.stage.name,
    stationId: row.stage.stationId,
    stationName: row.stationName,
    assigneeName: row.assigneeName,
    durationMinutes: row.stage.durationMinutes,
    status: row.stage.status as StageStatus,
    isOverdue: false,
  }));

  return {
    startDate,
    endDate,
    days,
    unscheduled,
    totalStages: days.reduce((sum, day) => sum + day.stages.length, 0),
    overdueCount: overdueIds.size,
  };
}

/** Dashboard numbers: stages of today, late stages and jobs with a running stage. */
export async function getProductionStats(
  db: Db,
  now: Date = new Date(),
): Promise<ProductionStats> {
  const { start: dayStart, end: dayEnd } = tehranDayRange(toTehranDate(now));

  const [dayRows, [overdueRow], [activeRow]] = await Promise.all([
    db
      .select({ stage: jobStages })
      .from(jobStages)
      .where(
        or(
          and(
            isNotNull(jobStages.plannedStart),
            isNotNull(jobStages.plannedEnd),
            lt(jobStages.plannedStart, dayEnd),
            gt(jobStages.plannedEnd, dayStart),
          ),
          and(
            inArray(jobStages.status, ["in_progress", "paused"]),
            isNotNull(jobStages.actualStart),
            lt(jobStages.actualStart, dayEnd),
            or(isNull(jobStages.actualEnd), gt(jobStages.actualEnd, dayStart)),
          ),
        ),
      ),
    db
      .select({ n: count() })
      .from(jobStages)
      .where(
        and(
          ne(jobStages.status, "done"),
          isNotNull(jobStages.plannedEnd),
          lt(jobStages.plannedEnd, now),
        ),
      ),
    db
      .select({ n: sql<number>`count(distinct ${jobStages.jobId})` })
      .from(jobStages)
      .where(inArray(jobStages.status, ["in_progress", "paused"])),
  ]);

  const todayStages = (dayRows as Array<{ stage: StageRow }>).filter((row) =>
    overlapsDay(row.stage, dayStart, dayEnd, now),
  ).length;

  return {
    todayStages,
    overdueStages: Number(overdueRow?.n ?? 0),
    activeJobs: Number(activeRow?.n ?? 0),
  };
}

