import { eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { AppError } from "../auth/errors";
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

export const VAT_ENABLED_KEY = "vat_enabled";
export const VAT_RATE_KEY = "vat_rate";
export const SHOP_NAME_KEY = "shop_name";
export const SHOP_ADDRESS_KEY = "shop_address";
export const SHOP_PHONE_KEY = "shop_phone";
export const SHOP_LOGO_KEY = "shop_logo";

export const DEFAULT_VAT_RATE = 10;
export const DEFAULT_SHOP_NAME = "چاپخانه";

export type VatConfig = { enabled: boolean; rate: number };

export type ShopInfo = {
  name: string;
  address: string;
  phone: string;
  logo: string | null;
};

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

// ---------- value added tax ----------

/** VAT settings. Default: enabled with 10 percent. */
export async function getVatConfig(db: Db): Promise<VatConfig> {
  const [enabledValue, rateValue] = await Promise.all([
    getSetting(db, VAT_ENABLED_KEY),
    getSetting(db, VAT_RATE_KEY),
  ]);

  const enabled = enabledValue === null ? true : enabledValue === "true";
  const parsedRate = rateValue === null ? DEFAULT_VAT_RATE : Number.parseInt(rateValue, 10);
  const rate = Number.isInteger(parsedRate) && parsedRate >= 0 && parsedRate <= 100
    ? parsedRate
    : DEFAULT_VAT_RATE;

  return { enabled, rate };
}

/** Saves VAT settings. The rate is a whole percent between 0 and 100. */
export async function setVatConfig(
  db: Db,
  actorId: string,
  input: { enabled: boolean; rate: string | number },
): Promise<VatConfig> {
  const raw = String(input.rate).trim();
  const latin = raw.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  if (latin === "" || !/^\d+$/.test(latin)) {
    throw new AppError("درصد مالیات باید عدد صحیح بین ۰ تا ۱۰۰ باشد.");
  }
  const rate = Number(latin);
  if (rate < 0 || rate > 100) {
    throw new AppError("درصد مالیات باید بین ۰ تا ۱۰۰ باشد.");
  }

  await setSetting(db, VAT_ENABLED_KEY, input.enabled ? "true" : "false", actorId);
  await setSetting(db, VAT_RATE_KEY, String(rate), actorId);
  return { enabled: input.enabled, rate };
}

// ---------- shop letterhead ----------

export async function getShopInfo(db: Db): Promise<ShopInfo> {
  const [name, address, phone, logo] = await Promise.all([
    getSetting(db, SHOP_NAME_KEY),
    getSetting(db, SHOP_ADDRESS_KEY),
    getSetting(db, SHOP_PHONE_KEY),
    getSetting(db, SHOP_LOGO_KEY),
  ]);
  return {
    name: name?.trim() || DEFAULT_SHOP_NAME,
    address: address ?? "",
    phone: phone ?? "",
    logo: logo && logo.trim() !== "" ? logo : null,
  };
}

/** Saves the shop name, address and phone that appear on the quote letterhead. */
export async function setShopInfo(
  db: Db,
  actorId: string,
  input: { name: string; address: string; phone: string },
): Promise<void> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const address = input.address.trim().replace(/\s+/g, " ");
  const phone = input.phone.trim();

  if (name === "") throw new AppError("نام چاپخانه را وارد کنید.");
  if (name.length > 100) throw new AppError("نام چاپخانه حداکثر ۱۰۰ حرف است.");
  if (address.length > 400) throw new AppError("آدرس حداکثر ۴۰۰ حرف است.");
  if (phone !== "" && !/^[0-9+\-() ]{3,30}$/.test(phone)) {
    throw new AppError("تلفن فقط می‌تواند عدد، خط تیره و پرانتز داشته باشد.");
  }

  await setSetting(db, SHOP_NAME_KEY, name, actorId);
  await setSetting(db, SHOP_ADDRESS_KEY, address, actorId);
  await setSetting(db, SHOP_PHONE_KEY, phone, actorId);
}

export const MAX_LOGO_LENGTH = 450_000;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** Sets or clears the logo (a small PNG, JPEG or WebP data URL). */
export async function setShopLogo(
  db: Db,
  actorId: string,
  dataUrl: string | null,
): Promise<void> {
  if (dataUrl === null || dataUrl === "") {
    await setSetting(db, SHOP_LOGO_KEY, "", actorId);
    return;
  }
  if (!LOGO_RE.test(dataUrl)) {
    throw new AppError("لوگو باید تصویر PNG، JPEG یا WebP باشد.");
  }
  if (dataUrl.length > MAX_LOGO_LENGTH) {
    throw new AppError("حجم لوگو باید کمتر از ۳۰۰ کیلوبایت باشد.");
  }
  await setSetting(db, SHOP_LOGO_KEY, dataUrl, actorId);
}
