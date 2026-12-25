import { eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { appSettings } from "./schema";

export const CURRENCY_KEY = "currency";

export const CURRENCIES = [
  { key: "toman", label: "تومان" },
  { key: "rial", label: "ریال" },
] as const;

export type Currency = (typeof CURRENCIES)[number]["key"];

export const DEFAULT_CURRENCY: Currency = "toman";

export function isCurrency(value: string): value is Currency {
  return CURRENCIES.some((item) => item.key === value);
}

export function currencyLabel(currency: string): string {
  return CURRENCIES.find((item) => item.key === currency)?.label ?? currency;
}

export async function getSetting(db: Db, key: string): Promise<string | null> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, key))
    .limit(1);
  return row?.value ?? null;
}

export async function setSetting(
  db: Db,
  key: string,
  value: string,
  actorId?: string,
): Promise<void> {
  const [existing] = await db
    .select({ key: appSettings.key })
    .from(appSettings)
    .where(eq(appSettings.key, key))
    .limit(1);

  if (existing) {
    await db
      .update(appSettings)
      .set({ value, updatedBy: actorId ?? null, updatedAt: new Date() })
      .where(eq(appSettings.key, key));
  } else {
    await db.insert(appSettings).values({ key, value, updatedBy: actorId ?? null });
  }
}

export async function getCurrency(db: Db): Promise<Currency> {
  const value = await getSetting(db, CURRENCY_KEY);
  return value !== null && isCurrency(value) ? value : DEFAULT_CURRENCY;
}
