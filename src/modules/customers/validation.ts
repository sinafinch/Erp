import { AppError } from "../auth/errors";

export const CUSTOMER_TYPES = ["individual", "company"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export function customerTypeLabel(type: string): string {
  return type === "company" ? "حقوقی" : "حقیقی";
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Converts Persian and Arabic digits to Latin digits. */
export function toLatinDigits(value: string): string {
  return value.replace(/[۰-۹٠-٩]/g, (ch) => {
    const persian = PERSIAN_DIGITS.indexOf(ch);
    if (persian >= 0) return String(persian);
    return String(ARABIC_DIGITS.indexOf(ch));
  });
}

/** Removes spaces and dashes, converts digits, and keeps a leading "+" for phone numbers. */
export function normalizePhone(value: string): string {
  return toLatinDigits(value).replace(/[^\d+]/g, "");
}

/** Normalizes an Iranian mobile number to 09xxxxxxxxx (accepts +98, 0098, 98 and 9 prefixes). */
export function normalizeMobile(value: string): string {
  let result = normalizePhone(value);
  if (result.startsWith("+98")) result = `0${result.slice(3)}`;
  else if (result.startsWith("0098")) result = `0${result.slice(4)}`;
  else if (result.startsWith("98") && result.length === 12) result = `0${result.slice(2)}`;
  else if (result.startsWith("9") && result.length === 10) result = `0${result}`;
  return result;
}

function cleanText(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function cleanMultiline(value: string | null | undefined): string {
  return (value ?? "").replace(/\r\n/g, "\n").trim();
}

function optional(value: string): string | null {
  return value === "" ? null : value;
}

// ---------- customer ----------

export type CustomerInputRaw = {
  type?: string;
  name?: string;
  economicCode?: string;
  contactPerson?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  city?: string;
  address?: string;
  postalCode?: string;
  paymentTermsDays?: string;
  notes?: string;
  isActive?: boolean;
  tagIds?: string[];
  newTagName?: string;
};

export type CustomerData = {
  type: CustomerType;
  name: string;
  economicCode: string | null;
  contactPerson: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  paymentTermsDays: number | null;
  notes: string | null;
  isActive: boolean;
};

export function validateCustomerInput(raw: CustomerInputRaw): {
  data: CustomerData;
  newTagName: string | null;
} {
  const type = CUSTOMER_TYPES.find((t) => t === raw.type);
  if (!type) throw new AppError("نوع مشتری را انتخاب کنید.");

  const name = cleanText(raw.name);
  if (name === "") {
    throw new AppError(
      type === "company" ? "نام شرکت را وارد کنید." : "نام و نام خانوادگی را وارد کنید.",
    );
  }
  if (name.length < 2) throw new AppError("نام مشتری باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 200) throw new AppError("نام مشتری خیلی بلند است.");

  // Economic code / national ID is only for companies.
  let economicCode: string | null = null;
  if (type === "company") {
    const code = toLatinDigits(cleanText(raw.economicCode)).replace(/[\s-]/g, "");
    if (code !== "") {
      if (!/^\d{10,14}$/.test(code)) {
        throw new AppError("شناسه ملی یا کد اقتصادی باید ۱۰ تا ۱۴ رقم باشد.");
      }
      economicCode = code;
    }
  }

  const contactPerson = optional(cleanText(raw.contactPerson));
  if (contactPerson && contactPerson.length > 120) {
    throw new AppError("نام شخص رابط خیلی بلند است.");
  }

  let phone: string | null = optional(normalizePhone(raw.phone ?? ""));
  if (phone) {
    if (!/^\+?\d{7,15}$/.test(phone)) throw new AppError("شماره تلفن معتبر نیست.");
  }

  let mobile: string | null = optional(normalizeMobile(raw.mobile ?? ""));
  if (mobile) {
    if (!/^09\d{9}$/.test(mobile)) {
      throw new AppError("شماره موبایل معتبر نیست. باید ۱۱ رقم باشد و با ۰۹ شروع شود.");
    }
  }

  let email: string | null = optional(cleanText(raw.email).toLowerCase());
  if (email) {
    if (!EMAIL_RE.test(email) || email.length > 200) throw new AppError("ایمیل معتبر نیست.");
  }

  const city = optional(cleanText(raw.city));
  if (city && city.length > 100) throw new AppError("نام شهر خیلی بلند است.");

  const address = optional(cleanMultiline(raw.address));
  if (address && address.length > 1000) throw new AppError("آدرس خیلی بلند است.");

  let postalCode: string | null = optional(
    toLatinDigits(cleanText(raw.postalCode)).replace(/[\s-]/g, ""),
  );
  if (postalCode) {
    if (!/^\d{10}$/.test(postalCode)) throw new AppError("کد پستی باید ۱۰ رقم باشد.");
  }

  // Payment term in days (0..365); empty = cash (0 days).
  let paymentTermsDays: number | null = null;
  const termsRaw = toLatinDigits(cleanText(raw.paymentTermsDays)).replace(/[\s-]/g, "");
  if (termsRaw !== "") {
    if (!/^\d{1,3}$/.test(termsRaw)) {
      throw new AppError("مهلت پرداخت باید عدد صحیح بین ۰ تا ۳۶۵ روز باشد.");
    }
    const days = Number(termsRaw);
    if (days > 365) throw new AppError("مهلت پرداخت باید عدد صحیح بین ۰ تا ۳۶۵ روز باشد.");
    paymentTermsDays = days;
  }

  const notes = optional(cleanMultiline(raw.notes));
  if (notes && notes.length > 2000) throw new AppError("توضیحات خیلی بلند است.");

  const newTagName = raw.newTagName ? validateTagName(raw.newTagName) : null;

  return {
    data: {
      type,
      name,
      economicCode,
      contactPerson,
      phone,
      mobile,
      email,
      city,
      address,
      postalCode,
      paymentTermsDays,
      notes,
      isActive: raw.isActive !== false,
    },
    newTagName,
  };
}

// ---------- contact ----------

export type ContactInputRaw = {
  name?: string;
  position?: string;
  phone?: string;
  email?: string;
};

export type ContactData = {
  name: string;
  position: string | null;
  phone: string | null;
  email: string | null;
};

export function validateContactInput(raw: ContactInputRaw): ContactData {
  const name = cleanText(raw.name);
  if (name === "") throw new AppError("نام رابط را وارد کنید.");
  if (name.length < 2) throw new AppError("نام رابط باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 120) throw new AppError("نام رابط خیلی بلند است.");

  const position = optional(cleanText(raw.position));
  if (position && position.length > 120) throw new AppError("سمت رابط خیلی بلند است.");

  const phone = optional(normalizePhone(raw.phone ?? ""));
  if (phone && !/^\+?\d{7,15}$/.test(phone)) throw new AppError("شماره تلفن معتبر نیست.");

  const email = optional(cleanText(raw.email).toLowerCase());
  if (email && (!EMAIL_RE.test(email) || email.length > 200)) {
    throw new AppError("ایمیل معتبر نیست.");
  }

  return { name, position, phone, email };
}

// ---------- tag ----------

export function validateTagName(rawName: string): string {
  const name = cleanText(rawName);
  if (name.length < 2) throw new AppError("نام برچسب باید حداقل ۲ کاراکتر باشد.");
  if (name.length > 60) throw new AppError("نام برچسب خیلی بلند است.");
  return name;
}
