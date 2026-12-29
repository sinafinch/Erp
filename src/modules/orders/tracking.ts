import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { AppError } from "../auth/errors";
import { hasPermission } from "../auth/permissions";
import { customers } from "../customers/schema";
import { jobStages } from "../production/schema";
import { stageStatusLabel } from "../production/status";
import { jobs, orders, orderTrackingLinks } from "./schema";
import { jobStatusLabel, orderStatusLabel } from "./status";

/**
 * Public order tracking links (لینک پیگیری سفارش). The customer opens
 * /track/<token> without signing in. The page shows the order status, the jobs
 * and the name and status of each stage; it never shows prices, notes, users
 * or customer contact data.
 */

export type TrackingActor = { id: string; fullName: string; permissions: readonly string[] };

export type OrderTrackingLinkInfo = {
  token: string;
  orderId: string;
  createdAt: Date;
  expiresAt: Date | null;
};

export type PublicTrackingStage = { name: string; status: string; statusLabel: string };

export type PublicTrackingJob = {
  id: string;
  description: string;
  quantity: number;
  status: string;
  statusLabel: string;
  stages: PublicTrackingStage[];
};

export type PublicOrderTracking = {
  orderNumber: string;
  customerName: string;
  orderDate: string;
  deliveryDate: string;
  status: string;
  statusLabel: string;
  jobs: PublicTrackingJob[];
  /** Number of stages that are done, and the total number of stages. */
  doneStages: number;
  totalStages: number;
};

function assertManage(actor: TrackingActor): void {
  if (!hasPermission(actor.permissions, "orders.manage")) {
    throw new AppError("شما به این کار دسترسی ندارید.");
  }
}

/** The current usable tracking link of an order, or null. */
export async function getActiveOrderTrackingLink(
  db: Db,
  orderId: string,
  now: Date = new Date(),
): Promise<OrderTrackingLinkInfo | null> {
  const [row] = await db
    .select()
    .from(orderTrackingLinks)
    .where(
      and(
        eq(orderTrackingLinks.orderId, orderId),
        sql`${orderTrackingLinks.revokedAt} is null`,
        sql`(${orderTrackingLinks.expiresAt} is null or ${orderTrackingLinks.expiresAt} > ${now})`,
      ),
    )
    .orderBy(sql`${orderTrackingLinks.createdAt} desc`)
    .limit(1);
  if (!row) return null;
  return { token: row.token, orderId: row.orderId, createdAt: row.createdAt, expiresAt: row.expiresAt };
}

/**
 * Makes a fresh tracking link for an order (replaces the old active link).
 * The link has no expiry; revoke it to turn it off.
 */
export async function createOrderTrackingLink(
  db: Db,
  actor: TrackingActor,
  orderId: string,
  now: Date = new Date(),
): Promise<OrderTrackingLinkInfo> {
  assertManage(actor);
  const [order] = await db
    .select({ id: orders.id, status: orders.status, cancelledManually: orders.cancelledManually })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) throw new AppError("سفارش پیدا نشد.");
  if (order.cancelledManually || order.status === "cancelled") {
    throw new AppError("برای سفارش لغوشده لینک پیگیری ساخته نمیشود.");
  }

  const token = randomBytes(24).toString("hex");
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await txDb
      .update(orderTrackingLinks)
      .set({ revokedAt: now })
      .where(
        and(eq(orderTrackingLinks.orderId, orderId), sql`${orderTrackingLinks.revokedAt} is null`),
      );
    await txDb.insert(orderTrackingLinks).values({
      token,
      orderId,
      createdBy: actor.id,
      createdByName: actor.fullName,
      createdAt: now,
      expiresAt: null,
    });
  });
  return { token, orderId, createdAt: now, expiresAt: null };
}

/** Turns off the active tracking link of an order. */
export async function revokeOrderTrackingLink(
  db: Db,
  actor: TrackingActor,
  orderId: string,
  now: Date = new Date(),
): Promise<void> {
  assertManage(actor);
  const active = await getActiveOrderTrackingLink(db, orderId, now);
  if (!active) throw new AppError("لینک پیگیری فعالی برای این سفارش وجود ندارد.");
  await db
    .update(orderTrackingLinks)
    .set({ revokedAt: now })
    .where(
      and(
        eq(orderTrackingLinks.orderId, orderId),
        sql`${orderTrackingLinks.revokedAt} is null`,
      ),
    );
}

/** Public view of an order by its tracking token; null when the link is not valid. */
export async function getPublicOrderTracking(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<PublicOrderTracking | null> {
  const cleanToken = (token ?? "").trim();
  if (!/^[a-f0-9]{16,64}$/.test(cleanToken)) return null;

  const [link] = await db
    .select({ orderId: orderTrackingLinks.orderId })
    .from(orderTrackingLinks)
    .where(
      and(
        eq(orderTrackingLinks.token, cleanToken),
        sql`${orderTrackingLinks.revokedAt} is null`,
        sql`(${orderTrackingLinks.expiresAt} is null or ${orderTrackingLinks.expiresAt} > ${now})`,
      ),
    )
    .limit(1);
  if (!link) return null;

  const [order] = await db
    .select({
      id: orders.id,
      number: orders.number,
      orderDate: orders.orderDate,
      deliveryDate: orders.deliveryDate,
      status: orders.status,
      cancelledManually: orders.cancelledManually,
      customerName: customers.name,
    })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(orders.id, link.orderId))
    .limit(1);
  if (!order) return null;

  const jobRows = await db
    .select({
      id: jobs.id,
      description: jobs.description,
      quantity: jobs.quantity,
      status: jobs.status,
    })
    .from(jobs)
    .where(eq(jobs.orderId, order.id))
    .orderBy(asc(jobs.position), asc(jobs.createdAt));

  const jobIds = jobRows.map((job) => job.id);
  const stageRows = jobIds.length > 0
    ? await db
        .select({
          jobId: jobStages.jobId,
          name: jobStages.name,
          status: jobStages.status,
        })
        .from(jobStages)
        .where(inArray(jobStages.jobId, jobIds))
        .orderBy(asc(jobStages.position), asc(jobStages.createdAt))
    : [];

  const stagesByJob = new Map<string, PublicTrackingStage[]>();
  for (const row of stageRows) {
    const list = stagesByJob.get(row.jobId) ?? [];
    list.push({ name: row.name, status: row.status, statusLabel: stageStatusLabel(row.status) });
    stagesByJob.set(row.jobId, list);
  }

  const trackingJobs: PublicTrackingJob[] = jobRows.map((job) => ({
    id: job.id,
    description: job.description,
    quantity: Number(job.quantity),
    status: job.status,
    statusLabel: jobStatusLabel(job.status),
    stages: stagesByJob.get(job.id) ?? [],
  }));

  const totalStages = stageRows.length;
  const doneStages = stageRows.filter((row) => row.status === "done").length;
  const status = order.cancelledManually ? "cancelled" : order.status;

  return {
    orderNumber: order.number,
    customerName: order.customerName,
    orderDate: order.orderDate,
    deliveryDate: order.deliveryDate,
    status,
    statusLabel: orderStatusLabel(status),
    jobs: trackingJobs,
    doneStages,
    totalStages,
  };
}
