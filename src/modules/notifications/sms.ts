import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import { customers } from "../customers/schema";
import { proofReviewLinks } from "../files/schema";
import { jobs, orders, orderTrackingLinks } from "../orders/schema";
import { getShopInfo } from "../settings/service";
import { customerMessages } from "./schema";

/**
 * Customer messages (پیام مشتری). Automatic messages are recorded for every
 * «sample sent» and «order ready for delivery» event.
 *
 * Sending SMS needs these environment variables (any REST provider that accepts
 * a JSON POST works):
 *   SMS_API_URL  full URL of the send endpoint
 *   SMS_API_KEY  API key, sent as «Authorization: Bearer <key>»
 *   SMS_SENDER   optional sender line / number
 *   APP_URL      public address of the app, for example https://erp.example.com;
 *                when set, proof and tracking links are added to the message
 * Without SMS_API_URL and SMS_API_KEY, messages stay in the log as «queued».
 */

export type CustomerMessageKind = "proof_ready" | "job_ready";
export type CustomerMessageStatus = "queued" | "sent" | "failed" | "skipped";

export const MESSAGE_KIND_LABELS: Record<string, string> = {
  proof_ready: "آماده‌شدن نمونه",
  job_ready: "آماده‌شدن سفارش برای تحویل",
};

export const MESSAGE_STATUS_LABELS: Record<string, string> = {
  queued: "در صف (سرویس پیامک تنظیم نشده)",
  sent: "فرستاده شد",
  failed: "ناموفق",
  skipped: "نادیده (شماره موبایل معتبر نیست)",
};

export type SmsConfig = { apiUrl: string; apiKey: string; sender: string };

export function getSmsConfig(): SmsConfig | null {
  const apiUrl = (process.env.SMS_API_URL ?? "").trim();
  const apiKey = (process.env.SMS_API_KEY ?? "").trim();
  if (!apiUrl || !apiKey) return null;
  return { apiUrl, apiKey, sender: (process.env.SMS_SENDER ?? "").trim() };
}

/** Public address of the app without a trailing slash; empty when APP_URL is not set. */
export function appBaseUrl(): string {
  return (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
}

/**
 * Turns a mobile number into the Iranian «09xxxxxxxxx» form. Accepts Persian
 * digits, +98 / 0098 / 98 prefixes and spaces or dashes. Null when it is not a
 * mobile number.
 */
export function normalizeMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const latin = raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const digits = latin.replace(/\D/g, "");
  let normalized = digits;
  if (normalized.startsWith("0098")) normalized = normalized.slice(2);
  if (normalized.startsWith("98") && normalized.length === 12) normalized = `0${normalized.slice(2)}`;
  else if (normalized.startsWith("9") && normalized.length === 10) normalized = `0${normalized}`;
  return /^09\d{9}$/.test(normalized) ? normalized : null;
}

/** One SMS via the configured REST endpoint. Never throws. */
export async function deliverSms(
  config: SmsConfig,
  mobile: string,
  body: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(config.apiUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        receptor: mobile,
        mobile,
        sender: config.sender,
        message: body,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { ok: false, error: `پاسخ سرویس پیامک: ${response.status}`.slice(0, 300) };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: (error instanceof Error ? error.message : "خطای شبکه").slice(0, 300),
    };
  }
}

type MessageInput = {
  customerId: string | null;
  orderId: string | null;
  jobId: string | null;
  kind: CustomerMessageKind;
  body: string;
  createdBy?: string | null;
  createdByName?: string | null;
};

/**
 * Records one customer message and tries to send it when a provider is
 * configured and the customer has a valid mobile number. Never throws:
 * a message problem must not break the main work (sending a proof, changing
 * a job status).
 */
export async function recordCustomerMessage(db: Db, input: MessageInput): Promise<void> {
  try {
    let mobile: string | null = null;
    if (input.customerId) {
      const [customer] = await db
        .select({ mobile: customers.mobile, phone: customers.phone })
        .from(customers)
        .where(eq(customers.id, input.customerId))
        .limit(1);
      mobile = normalizeMobile(customer?.mobile) ?? normalizeMobile(customer?.phone);
    }

    const body = input.body.trim().slice(0, 500);
    if (body === "") return;

    const config = getSmsConfig();
    let status: CustomerMessageStatus;
    let error: string | null = null;
    let sentAt: Date | null = null;

    if (!mobile) {
      status = "skipped";
    } else if (!config) {
      status = "queued";
    } else {
      const result = await deliverSms(config, mobile, body);
      status = result.ok ? "sent" : "failed";
      error = result.ok ? null : (result.error ?? "ارسال پیامک ناموفق بود.").slice(0, 300);
      sentAt = result.ok ? new Date() : null;
    }

    await db.insert(customerMessages).values({
      customerId: input.customerId,
      orderId: input.orderId,
      jobId: input.jobId,
      kind: input.kind,
      mobile,
      body,
      status,
      error,
      createdBy: input.createdBy ?? null,
      createdByName: input.createdByName ?? null,
      sentAt,
    });
  } catch (error) {
    console.error("customer message failed", error);
  }
}

async function activeProofToken(db: Db, jobId: string, now: Date): Promise<string | null> {
  const [row] = await db
    .select({ token: proofReviewLinks.token })
    .from(proofReviewLinks)
    .where(
      and(
        eq(proofReviewLinks.jobId, jobId),
        sql`${proofReviewLinks.revokedAt} is null`,
        sql`(${proofReviewLinks.expiresAt} is null or ${proofReviewLinks.expiresAt} > ${now})`,
      ),
    )
    .orderBy(desc(proofReviewLinks.createdAt))
    .limit(1);
  return row?.token ?? null;
}

async function activeTrackingToken(db: Db, orderId: string, now: Date): Promise<string | null> {
  const [row] = await db
    .select({ token: orderTrackingLinks.token })
    .from(orderTrackingLinks)
    .where(
      and(
        eq(orderTrackingLinks.orderId, orderId),
        sql`${orderTrackingLinks.revokedAt} is null`,
        sql`(${orderTrackingLinks.expiresAt} is null or ${orderTrackingLinks.expiresAt} > ${now})`,
      ),
    )
    .orderBy(desc(orderTrackingLinks.createdAt))
    .limit(1);
  return row?.token ?? null;
}

/** Message for the customer when a sample (proof) is sent: «sample ready». Never throws. */
export async function sendProofReadyMessage(db: Db, jobId: string): Promise<void> {
  try {
    const [row] = await db
      .select({
        jobId: jobs.id,
        description: jobs.description,
        orderId: orders.id,
        orderNumber: orders.number,
        customerId: orders.customerId,
      })
      .from(jobs)
      .innerJoin(orders, eq(jobs.orderId, orders.id))
      .where(eq(jobs.id, jobId))
      .limit(1);
    if (!row) return;
    const shop = await getShopInfo(db);
    const shortDescription =
      row.description.length > 60 ? `${row.description.slice(0, 60)}…` : row.description;
    let body = `${shop.name}: نمونه‌ی کار «${shortDescription}» از سفارش ${row.orderNumber} آماده‌ی بررسی است.`;
    const base = appBaseUrl();
    if (base) {
      const token = await activeProofToken(db, jobId, new Date());
      if (token) body += ` ${base}/proof/${token}`;
    }
    await recordCustomerMessage(db, {
      customerId: row.customerId,
      orderId: row.orderId,
      jobId,
      kind: "proof_ready",
      body,
    });
  } catch (error) {
    console.error("proof ready message failed", error);
  }
}

/** Message for the customer when a job becomes «ready for delivery». Never throws. */
export async function sendOrderReadyMessage(db: Db, jobId: string): Promise<void> {
  try {
    const [row] = await db
      .select({
        jobId: jobs.id,
        orderId: orders.id,
        orderNumber: orders.number,
        customerId: orders.customerId,
      })
      .from(jobs)
      .innerJoin(orders, eq(jobs.orderId, orders.id))
      .where(eq(jobs.id, jobId))
      .limit(1);
    if (!row) return;
    const shop = await getShopInfo(db);
    let body = `${shop.name}: سفارش ${row.orderNumber} آماده‌ی تحویل است.`;
    const base = appBaseUrl();
    if (base) {
      const token = await activeTrackingToken(db, row.orderId, new Date());
      if (token) body += ` وضعیت سفارش: ${base}/track/${token}`;
    }
    await recordCustomerMessage(db, {
      customerId: row.customerId,
      orderId: row.orderId,
      jobId,
      kind: "job_ready",
      body,
    });
  } catch (error) {
    console.error("order ready message failed", error);
  }
}

export type CustomerMessageItem = {
  id: string;
  customerName: string | null;
  orderNumber: string | null;
  kind: string;
  kindLabel: string;
  mobile: string | null;
  body: string;
  status: string;
  statusLabel: string;
  error: string | null;
  createdAt: Date;
  sentAt: Date | null;
};

/** Latest customer messages, newest first. */
export async function listCustomerMessages(db: Db, limit = 100): Promise<CustomerMessageItem[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
  const rows = await db
    .select({
      id: customerMessages.id,
      customerName: customers.name,
      orderNumber: orders.number,
      kind: customerMessages.kind,
      mobile: customerMessages.mobile,
      body: customerMessages.body,
      status: customerMessages.status,
      error: customerMessages.error,
      createdAt: customerMessages.createdAt,
      sentAt: customerMessages.sentAt,
    })
    .from(customerMessages)
    .leftJoin(customers, eq(customerMessages.customerId, customers.id))
    .leftJoin(orders, eq(customerMessages.orderId, orders.id))
    .orderBy(desc(customerMessages.createdAt))
    .limit(safeLimit);
  return rows.map((row) => ({
    ...row,
    kindLabel: MESSAGE_KIND_LABELS[row.kind] ?? row.kind,
    statusLabel: MESSAGE_STATUS_LABELS[row.status] ?? row.status,
  }));
}
