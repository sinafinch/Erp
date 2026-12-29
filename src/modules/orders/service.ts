import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import { isIsoDate, jalaliYear, todayIsoDate } from "../../lib/format";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { users } from "../auth/schema";
import { customers } from "../customers/schema";
import { toLatinDigits } from "../customers/validation";
import { hasApprovedVersionForJob } from "../files/service";
import { sendOrderReadyMessage } from "../notifications/sms";
import { getQuote } from "../quotes/service";
import { quotes, quoteStatusHistory } from "../quotes/schema";
import {
  IN_PROGRESS_JOB_STATUSES,
  canChangeJobStatus,
  deriveOrderStatus,
  isJobStatus,
  isOrderStatus,
  isOverdue,
  jobStatusLabel,
  orderStatusLabel,
  type JobStatus,
  type OrderStatus,
} from "./status";
import { jobs, jobStatusHistory, orderCounters, orders, orderStatusHistory } from "./schema";
import {
  validateConversionInput,
  validateJobNote,
  validateOrderInput,
  type OrderConvertFormRaw,
  type OrderFormRaw,
  type OrderJobFormRaw,
} from "./validation";

/** Actor of the orders module: the signed-in user together with the permission keys. */
export type OrderActor = { id: string; fullName: string; permissions: readonly string[] };

export type UserOption = { id: string; fullName: string };

export type OrderListParams = {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type OrderListItem = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  orderDate: string;
  deliveryDate: string;
  status: OrderStatus;
  quoteId: string | null;
  quoteNumber: string | null;
  jobCount: number;
  deliveredJobCount: number;
  isOverdue: boolean;
  createdAt: Date;
};

export type OrderListResult = {
  items: OrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type JobHistoryEntry = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  changedByName: string | null;
  changedAt: Date;
};

export type OrderHistoryEntry = JobHistoryEntry;

export type JobDetail = {
  id: string;
  position: number;
  description: string;
  quantity: number;
  runSize: number | null;
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: string | null;
  colorCount: number | null;
  postPress: string | null;
  amount: number;
  assigneeId: string | null;
  assigneeName: string | null;
  status: JobStatus;
  note: string | null;
  updatedAt: Date;
  history: JobHistoryEntry[];
};

export type OrderDetail = {
  id: string;
  number: string;
  customerId: string;
  customerName: string;
  customerMobile: string | null;
  customerPhone: string | null;
  quoteId: string | null;
  quoteNumber: string | null;
  orderDate: string;
  deliveryDate: string;
  notes: string | null;
  status: OrderStatus;
  cancelledManually: boolean;
  cancelledAt: Date | null;
  cancelledByName: string | null;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  isOverdue: boolean;
  jobs: JobDetail[];
  history: OrderHistoryEntry[];
};

export type MyJobItem = {
  jobId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  description: string;
  quantity: number;
  runSize: number | null;
  printSize: string | null;
  paperType: string | null;
  grammage: number | null;
  colorMode: string | null;
  colorCount: number | null;
  postPress: string | null;
  status: JobStatus;
  note: string | null;
  deliveryDate: string;
  orderStatus: OrderStatus;
  isOverdue: boolean;
};

export type MyJobsFilter = "open" | "all" | JobStatus;

export type MyJobsResult = {
  filter: MyJobsFilter;
  items: MyJobItem[];
  openCount: number;
  overdueCount: number;
};

export type OrderStats = {
  openOrders: number;
  activeJobs: number;
  overdueOrders: number;
};

const DAY_FINAL_JOB_STATUSES: JobStatus[] = ["delivered", "cancelled"];

// ---------- options ----------

/** Active users that can be chosen as the assignee of a job. */
export async function listActiveUsers(db: Db): Promise<UserOption[]> {
  return db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.fullName));
}

// ---------- helpers ----------

function assertCanManage(actor: OrderActor): void {
  if (!hasPermission(actor.permissions, "orders.manage")) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }
}

async function getOrderRow(db: Db, orderId: string) {
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  return row ?? null;
}

async function allocateOrderNumber(db: Db, orderDate: string): Promise<string> {
  const year = jalaliYear(orderDate);
  const [row] = await db
    .insert(orderCounters)
    .values({ year, lastNumber: 1 })
    .onConflictDoUpdate({
      target: orderCounters.year,
      set: { lastNumber: sql`${orderCounters.lastNumber} + 1` },
    })
    .returning();
  return `OR-${year}-${String(row.lastNumber).padStart(4, "0")}`;
}

/**
 * Checks that every chosen assignee exists and is active.
 * A null assignee means the current user (used when converting a quote).
 */
async function resolveAssignees(
  db: Db,
  ids: (string | null)[],
  actor: OrderActor,
): Promise<string[]> {
  const resolved = ids.map((id) => id ?? actor.id);
  const unique = [...new Set(resolved)];
  const rows = await db
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(inArray(users.id, unique));
  const map = new Map(rows.map((row) => [row.id, row.isActive]));
  return resolved.map((id, index) => {
    const active = map.get(id);
    if (active === undefined) {
      throw new AppError(`کار ${toPersianNumber(index + 1)}: مسئول انتخاب‌شده پیدا نشد.`);
    }
    if (!active) {
      throw new AppError(`کار ${toPersianNumber(index + 1)}: مسئول انتخاب‌شده غیرفعال است.`);
    }
    return id;
  });
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
function toPersianNumber(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

// ---------- create ----------

/** Creates an order by hand, without a quote. Every job starts as «در انتظار». */
export async function createManualOrder(
  db: Db,
  actor: OrderActor,
  raw: OrderFormRaw,
): Promise<{ id: string; number: string }> {
  assertCanManage(actor);
  const data = validateOrderInput(raw);

  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, data.customerId))
    .limit(1);
  if (!customer) throw new AppError("مشتری انتخاب‌شده پیدا نشد.");

  const assigneeIds = await resolveAssignees(
    db,
    data.jobs.map((job) => job.assigneeId),
    actor,
  );

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const number = await allocateOrderNumber(txDb, data.orderDate);
    const [created] = await tx
      .insert(orders)
      .values({
        number,
        customerId: data.customerId,
        quoteId: null,
        orderDate: data.orderDate,
        deliveryDate: data.deliveryDate,
        notes: data.notes,
        status: "pending",
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();

    const insertedJobs = await tx
      .insert(jobs)
      .values(
        data.jobs.map((job, index) => ({
          orderId: created.id,
          position: index,
          description: job.description,
          quantity: job.quantity,
          runSize: job.runSize,
          printSize: job.printSize,
          paperType: job.paperType,
          grammage: job.grammage,
          colorMode: job.colorMode,
          colorCount: job.colorCount,
          postPress: job.postPress,
          assigneeId: assigneeIds[index],
          status: "pending",
          createdBy: actor.id,
          updatedBy: actor.id,
        })),
      )
      .returning();

    await tx.insert(jobStatusHistory).values(
      insertedJobs.map((job) => ({
        jobId: job.id,
        fromStatus: null,
        toStatus: "pending",
        note: "ایجاد کار",
        changedBy: actor.id,
        changedByName: actor.fullName,
      })),
    );

    await tx.insert(orderStatusHistory).values({
      orderId: created.id,
      fromStatus: null,
      toStatus: "pending",
      note: "ثبت دستی سفارش",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    return { id: created.id, number: created.number };
  });
}

/**
 * Converts an approved quote into an order. The quote lines and their print
 * specifications become jobs, and the quote gets the status «تبدیل‌شده به سفارش»
 * with the user and date in its history. Each quote can be converted only once.
 */
export async function convertQuoteToOrder(
  db: Db,
  actor: OrderActor,
  quoteId: string,
  raw: OrderConvertFormRaw,
): Promise<{ id: string; number: string }> {
  assertCanManage(actor);
  const data = validateConversionInput(raw);

  const quote = await getQuote(db, quoteId);
  if (!quote) throw new AppError("پیش‌فاکتور پیدا نشد.");

  const existing = await getOrderByQuoteId(db, quoteId);
  if (existing) throw new AppError("این پیش‌فاکتور قبلاً به سفارش تبدیل شده است.");
  if (quote.status === "converted") {
    throw new AppError("این پیش‌فاکتور قبلاً به سفارش تبدیل شده است.");
  }
  if (quote.status !== "approved") {
    throw new AppError("فقط پیش‌فاکتور تأیید مشتری قابل تبدیل به سفارش است.");
  }
  if (quote.lines.length === 0) throw new AppError("این پیش‌فاکتور سطر ندارد.");
  if (quote.lines.length > 100) throw new AppError("این پیش‌فاکتور کارهای زیادی دارد.");

  const today = todayIsoDate();
  if (data.deliveryDate < today) {
    throw new AppError("تاریخ تحویل نباید قبل از امروز باشد.");
  }

  const resolvedIds = await resolveAssignees(
    db,
    quote.lines.map((_, index) => data.jobs[index]?.assigneeId ?? null),
    actor,
  );
  const runSizes = quote.lines.map((_, index) => data.jobs[index]?.runSize ?? null);

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const number = await allocateOrderNumber(txDb, today);
    const [created] = await tx
      .insert(orders)
      .values({
        number,
        customerId: quote.customerId,
        quoteId,
        orderDate: today,
        deliveryDate: data.deliveryDate,
        notes: data.notes,
        status: "pending",
        createdBy: actor.id,
        updatedBy: actor.id,
      })
      .returning();

    const insertedJobs = await tx
      .insert(jobs)
      .values(
        quote.lines.map((line, index) => ({
          orderId: created.id,
          position: index,
          description: line.description,
          quantity: line.quantity,
          runSize: runSizes[index],
          printSize: line.printSize,
          paperType: line.paperType,
          grammage: line.grammage,
          colorMode: line.colorMode,
          colorCount: line.colorCount,
          postPress: line.postPress,
          amount: line.amount,
          assigneeId: resolvedIds[index],
          status: "pending",
          createdBy: actor.id,
          updatedBy: actor.id,
        })),
      )
      .returning();

    await tx.insert(jobStatusHistory).values(
      insertedJobs.map((job) => ({
        jobId: job.id,
        fromStatus: null,
        toStatus: "pending",
        note: "ایجاد کار",
        changedBy: actor.id,
        changedByName: actor.fullName,
      })),
    );

    await tx.insert(orderStatusHistory).values({
      orderId: created.id,
      fromStatus: null,
      toStatus: "pending",
      note: `ایجاد از پیش‌فاکتور ${quote.number}`,
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    // Mark the quote as converted in the same transaction, with its history entry.
    await tx
      .update(quotes)
      .set({ status: "converted", updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(quotes.id, quoteId));
    await tx.insert(quoteStatusHistory).values({
      quoteId,
      fromStatus: "approved",
      toStatus: "converted",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    return { id: created.id, number: created.number };
  });
}

// ---------- job status ----------

export type JobStatusChangeResult = {
  jobStatus: JobStatus;
  orderStatus: OrderStatus;
  orderChanged: boolean;
  /** Set when the job moved to «آماده‌ی چاپ» without an approved file version. */
  warning: string | null;
};

export const READY_PRINT_WARNING =
  "این کار فایل تأییدشده‌ای ندارد. تغییر وضعیت ثبت شد و هشدار در سابقه‌ی کار آمد.";
export const READY_PRINT_WARNING_NOTE = "بدون فایل تأییدشده";

/**
 * Changes the status of one job and records it in the job history.
 * The order status is derived again from all job statuses and recorded in the
 * order history when it changes.
 *
 * Who may change: a user with orders.manage may change any job.
 * A user with jobs.update_status may change only jobs assigned to them.
 */
export async function changeJobStatus(
  db: Db,
  actor: OrderActor,
  jobId: string,
  raw: { status: string; note: string },
): Promise<JobStatusChangeResult> {
  const canManage = hasPermission(actor.permissions, "orders.manage");
  const canOwn = hasPermission(actor.permissions, "jobs.update_status");
  if (!canManage && !canOwn) throw new AppError("شما به این کار دسترسی ندارید.");

  const status = (raw.status ?? "").trim();
  if (!isJobStatus(status)) throw new AppError("وضعیت انتخاب‌شده معتبر نیست.");

  const [row] = await db
    .select({ job: jobs, orderStatus: orders.status, cancelledManually: orders.cancelledManually })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .where(eq(jobs.id, jobId))
    .limit(1);
  if (!row) throw new AppError("کار پیدا نشد.");

  if (!canManage && row.job.assigneeId !== actor.id) {
    throw new AppError("شما فقط می‌توانید وضعیت کارهای خودتان را عوض کنید.");
  }

  const job = row.job;
  if (row.cancelledManually) throw new AppError("این سفارش لغو شده است.");

  const from = job.status as JobStatus;
  if (from === status) throw new AppError("وضعیت کار عوض نشده است.");
  if (!canChangeJobStatus(from, status)) {
    throw new AppError(
      `تغییر وضعیت کار از «${jobStatusLabel(from)}» به «${jobStatusLabel(status)}» مجاز نیست.`,
    );
  }

  const note = validateJobNote(raw.note ?? "");

  // Link with pre-press files: «آماده‌ی چاپ» is allowed without an approved
  // file, but the change is flagged as a warning in the job history.
  let warning: string | null = null;
  if (status === "ready_print" && !(await hasApprovedVersionForJob(db, jobId))) {
    warning = READY_PRINT_WARNING;
  }
  const historyNote = warning
    ? note
      ? `${READY_PRINT_WARNING_NOTE} — ${note}`.slice(0, 500)
      : READY_PRINT_WARNING_NOTE
    : note;

  const result = await db.transaction(async (tx) => {
    await tx
      .update(jobs)
      .set({ status, ...(note ? { note } : {}), updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(jobs.id, jobId));

    await tx.insert(jobStatusHistory).values({
      jobId,
      fromStatus: from,
      toStatus: status,
      note: historyNote,
      changedBy: actor.id,
      changedByName: actor.fullName,
    });

    const statusRows = await tx
      .select({ status: jobs.status })
      .from(jobs)
      .where(eq(jobs.orderId, job.orderId));
    const derived = deriveOrderStatus(
      statusRows.map((item) => item.status),
      row.cancelledManually,
    );

    const orderChanged = derived !== row.orderStatus;
    if (orderChanged) {
      await tx
        .update(orders)
        .set({ status: derived, updatedBy: actor.id, updatedAt: new Date() })
        .where(eq(orders.id, job.orderId));

      const shortTitle =
        job.description.length > 80 ? `${job.description.slice(0, 80)}…` : job.description;
      await tx.insert(orderStatusHistory).values({
        orderId: job.orderId,
        fromStatus: row.orderStatus,
        toStatus: derived,
        note: `با تغییر وضعیت کار «${shortTitle}»`,
        changedBy: actor.id,
        changedByName: actor.fullName,
      });
    }

    return { jobStatus: status, orderStatus: derived, orderChanged, warning };
  });

  // Customer message (SMS) when the job becomes ready for delivery; never breaks the change.
  if (status === "ready_delivery") {
    await sendOrderReadyMessage(db, jobId);
  }
  return result;
}

/**
 * Manual cancel of an order: the only status that is set by hand.
 * Open jobs become cancelled; delivered jobs stay delivered.
 */
export async function cancelOrder(db: Db, actor: OrderActor, orderId: string): Promise<void> {
  assertCanManage(actor);

  const order = await getOrderRow(db, orderId);
  if (!order) throw new AppError("سفارش پیدا نشد.");
  if (order.cancelledManually) throw new AppError("این سفارش قبلاً لغو شده است.");
  if (order.status === "delivered") throw new AppError("سفارش تحویل‌شده قابل لغو نیست.");

  await db.transaction(async (tx) => {
    const openJobs = await tx
      .select({ id: jobs.id, status: jobs.status })
      .from(jobs)
      .where(
        and(eq(jobs.orderId, orderId), notInArray(jobs.status, DAY_FINAL_JOB_STATUSES)),
      );

    const now = new Date();
    await tx
      .update(orders)
      .set({
        cancelledManually: true,
        cancelledAt: now,
        cancelledBy: actor.id,
        status: "cancelled",
        updatedBy: actor.id,
        updatedAt: now,
      })
      .where(eq(orders.id, orderId));

    if (openJobs.length > 0) {
      await tx
        .update(jobs)
        .set({ status: "cancelled", updatedBy: actor.id, updatedAt: now })
        .where(
          inArray(
            jobs.id,
            openJobs.map((job) => job.id),
          ),
        );
      await tx.insert(jobStatusHistory).values(
        openJobs.map((job) => ({
          jobId: job.id,
          fromStatus: job.status,
          toStatus: "cancelled",
          note: "لغو سفارش",
          changedBy: actor.id,
          changedByName: actor.fullName,
        })),
      );
    }

    await tx.insert(orderStatusHistory).values({
      orderId,
      fromStatus: order.status,
      toStatus: "cancelled",
      note: "لغو دستی سفارش",
      changedBy: actor.id,
      changedByName: actor.fullName,
    });
  });
}

// ---------- read ----------

/** The order made from a quote, when it exists. */
export async function getOrderByQuoteId(
  db: Db,
  quoteId: string,
): Promise<{ id: string; number: string } | null> {
  const [row] = await db
    .select({ id: orders.id, number: orders.number })
    .from(orders)
    .where(eq(orders.quoteId, quoteId))
    .limit(1);
  return row ?? null;
}

export async function getOrder(db: Db, orderId: string): Promise<OrderDetail | null> {
  const creator = alias(users, "creator");
  const updater = alias(users, "updater");
  const canceller = alias(users, "canceller");
  const assignee = alias(users, "assignee");

  const [row] = await db
    .select({
      order: orders,
      customerName: customers.name,
      customerMobile: customers.mobile,
      customerPhone: customers.phone,
      quoteNumber: quotes.number,
      createdByName: creator.fullName,
      updatedByName: updater.fullName,
      cancelledByName: canceller.fullName,
    })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .leftJoin(quotes, eq(orders.quoteId, quotes.id))
    .leftJoin(creator, eq(orders.createdBy, creator.id))
    .leftJoin(updater, eq(orders.updatedBy, updater.id))
    .leftJoin(canceller, eq(orders.cancelledBy, canceller.id))
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!row) return null;

  const [jobRows, historyRows] = await Promise.all([
    db
      .select({ job: jobs, assigneeName: assignee.fullName })
      .from(jobs)
      .leftJoin(assignee, eq(jobs.assigneeId, assignee.id))
      .where(eq(jobs.orderId, orderId))
      .orderBy(asc(jobs.position), asc(jobs.id)),
    db
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, orderId))
      .orderBy(desc(orderStatusHistory.changedAt), desc(orderStatusHistory.id)),
  ]);

  const jobIds = jobRows.map((item) => item.job.id);
  const jobHistoryRows =
    jobIds.length === 0
      ? []
      : await db
          .select()
          .from(jobStatusHistory)
          .where(inArray(jobStatusHistory.jobId, jobIds))
          .orderBy(desc(jobStatusHistory.changedAt), desc(jobStatusHistory.id));

  const historyByJob = new Map<string, JobHistoryEntry[]>();
  for (const entry of jobHistoryRows) {
    const list = historyByJob.get(entry.jobId) ?? [];
    list.push({
      id: entry.id,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      note: entry.note,
      changedByName: entry.changedByName,
      changedAt: entry.changedAt,
    });
    historyByJob.set(entry.jobId, list);
  }

  const o = row.order;
  const status = o.status as OrderStatus;
  return {
    id: o.id,
    number: o.number,
    customerId: o.customerId,
    customerName: row.customerName,
    customerMobile: row.customerMobile,
    customerPhone: row.customerPhone,
    quoteId: o.quoteId,
    quoteNumber: row.quoteNumber,
    orderDate: o.orderDate,
    deliveryDate: o.deliveryDate,
    notes: o.notes,
    status,
    cancelledManually: o.cancelledManually,
    cancelledAt: o.cancelledAt,
    cancelledByName: row.cancelledByName,
    createdByName: row.createdByName,
    updatedByName: row.updatedByName,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    isOverdue: isOverdue({ deliveryDate: o.deliveryDate, status }, todayIsoDate()),
    jobs: jobRows.map(({ job, assigneeName }) => ({
      id: job.id,
      position: job.position,
      description: job.description,
      quantity: job.quantity,
      runSize: job.runSize,
      printSize: job.printSize,
      paperType: job.paperType,
      grammage: job.grammage,
      colorMode: job.colorMode,
      colorCount: job.colorCount,
      postPress: job.postPress,
      amount: job.amount,
      assigneeId: job.assigneeId,
      assigneeName,
      status: job.status as JobStatus,
      note: job.note,
      updatedAt: job.updatedAt,
      history: historyByJob.get(job.id) ?? [],
    })),
    history: historyRows.map((entry) => ({
      id: entry.id,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      note: entry.note,
      changedByName: entry.changedByName,
      changedAt: entry.changedAt,
    })),
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function listOrders(
  db: Db,
  params: OrderListParams = {},
): Promise<OrderListResult> {
  const pageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 10), 1), 100);
  const requestedPage = Math.max(Math.trunc(params.page ?? 1) || 1, 1);

  const conditions: SQL[] = [];

  const q = (params.q ?? "").trim();
  if (q !== "") {
    const needle = `%${escapeLike(toLatinDigits(q))}%`;
    conditions.push(
      or(
        ilike(orders.number, needle),
        ilike(customers.name, needle),
        ilike(customers.mobile, needle),
        ilike(customers.phone, needle),
      )!,
    );
  }
  const status = (params.status ?? "").trim();
  if (isOrderStatus(status)) conditions.push(eq(orders.status, status));

  const from = (params.from ?? "").trim();
  if (isIsoDate(from)) conditions.push(gte(orders.deliveryDate, from));
  const to = (params.to ?? "").trim();
  if (isIsoDate(to)) conditions.push(lte(orders.deliveryDate, to));

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ n: count() })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(where);
  const total = Number(countRow?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  const rows = await db
    .select({
      id: orders.id,
      number: orders.number,
      customerId: orders.customerId,
      customerName: customers.name,
      orderDate: orders.orderDate,
      deliveryDate: orders.deliveryDate,
      status: orders.status,
      quoteId: orders.quoteId,
      quoteNumber: quotes.number,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .leftJoin(quotes, eq(orders.quoteId, quotes.id))
    .where(where)
    .orderBy(desc(orders.orderDate), desc(orders.createdAt), desc(orders.number))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const ids = rows.map((row) => row.id);
  const jobRows =
    ids.length === 0
      ? []
      : await db
          .select({ orderId: jobs.orderId, status: jobs.status })
          .from(jobs)
          .where(inArray(jobs.orderId, ids));

  const counts = new Map<string, { total: number; delivered: number }>();
  for (const job of jobRows) {
    const entry = counts.get(job.orderId) ?? { total: 0, delivered: 0 };
    entry.total += 1;
    if (job.status === "delivered") entry.delivered += 1;
    counts.set(job.orderId, entry);
  }

  const today = todayIsoDate();
  return {
    items: rows.map((row) => {
      const itemStatus = row.status as OrderStatus;
      const jobCount = counts.get(row.id);
      return {
        ...row,
        status: itemStatus,
        jobCount: jobCount?.total ?? 0,
        deliveredJobCount: jobCount?.delivered ?? 0,
        isOverdue: isOverdue({ deliveryDate: row.deliveryDate, status: itemStatus }, today),
      };
    }),
    total,
    page,
    pageSize,
    totalPages,
  };
}

function resolveMyJobsFilter(raw: string | undefined): MyJobsFilter {
  const value = (raw ?? "").trim();
  if (value === "all") return "all";
  if (isJobStatus(value)) return value;
  return "open";
}

/**
 * Jobs assigned to one user («کارهای من»), with the order delivery date.
 * filter: "open" (default, finished jobs hidden), "all", or one job status.
 */
export async function listMyJobs(
  db: Db,
  userId: string,
  rawFilter?: string,
): Promise<MyJobsResult> {
  const filter = resolveMyJobsFilter(rawFilter);
  const today = todayIsoDate();

  const conditions: SQL[] = [eq(jobs.assigneeId, userId)];
  if (filter === "open") {
    conditions.push(notInArray(jobs.status, DAY_FINAL_JOB_STATUSES));
  } else if (filter !== "all") {
    conditions.push(eq(jobs.status, filter));
  }

  const rows = await db
    .select({
      job: jobs,
      orderId: orders.id,
      orderNumber: orders.number,
      deliveryDate: orders.deliveryDate,
      orderStatus: orders.status,
      customerName: customers.name,
    })
    .from(jobs)
    .innerJoin(orders, eq(jobs.orderId, orders.id))
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(and(...conditions))
    .orderBy(asc(orders.deliveryDate), asc(orders.number), asc(jobs.position))
    .limit(200);

  const openWhere = and(
    eq(jobs.assigneeId, userId),
    notInArray(jobs.status, DAY_FINAL_JOB_STATUSES),
  );
  const [[openRow], [overdueRow]] = await Promise.all([
    db.select({ n: count() }).from(jobs).where(openWhere),
    db
      .select({ n: count() })
      .from(jobs)
      .innerJoin(orders, eq(jobs.orderId, orders.id))
      .where(
        and(
          openWhere,
          notInArray(orders.status, DAY_FINAL_JOB_STATUSES),
          sql`${orders.deliveryDate} < ${today}`,
        ),
      ),
  ]);

  const items: MyJobItem[] = rows.map((row) => {
    const job = row.job;
    const jobStatus = job.status as JobStatus;
    const orderStatus = row.orderStatus as OrderStatus;
    const finished = DAY_FINAL_JOB_STATUSES.includes(jobStatus);
    return {
      jobId: job.id,
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      customerName: row.customerName,
      description: job.description,
      quantity: job.quantity,
      runSize: job.runSize,
      printSize: job.printSize,
      paperType: job.paperType,
      grammage: job.grammage,
      colorMode: job.colorMode,
      colorCount: job.colorCount,
      postPress: job.postPress,
      status: jobStatus,
      note: job.note,
      deliveryDate: row.deliveryDate,
      orderStatus,
      isOverdue:
        !finished && isOverdue({ deliveryDate: row.deliveryDate, status: orderStatus }, today),
    };
  });

  return {
    filter,
    items,
    openCount: Number(openRow?.n ?? 0),
    overdueCount: Number(overdueRow?.n ?? 0),
  };
}

/** Dashboard numbers: open orders, jobs in progress and overdue orders. */
export async function getOrderStats(db: Db): Promise<OrderStats> {
  const today = todayIsoDate();

  const [[openRow], [activeJobRow], [overdueRow]] = await Promise.all([
    db.select({ n: count() }).from(orders).where(notInArray(orders.status, DAY_FINAL_JOB_STATUSES)),
    db
      .select({ n: count() })
      .from(jobs)
      .where(inArray(jobs.status, IN_PROGRESS_JOB_STATUSES)),
    db
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          notInArray(orders.status, DAY_FINAL_JOB_STATUSES),
          sql`${orders.deliveryDate} < ${today}`,
        ),
      ),
  ]);

  return {
    openOrders: Number(openRow?.n ?? 0),
    activeJobs: Number(activeJobRow?.n ?? 0),
    overdueOrders: Number(overdueRow?.n ?? 0),
  };
}

/** Re-exported for callers that only need the labels. */
export { jobStatusLabel, orderStatusLabel };
