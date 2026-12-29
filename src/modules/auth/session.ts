import { cookies, headers } from "next/headers";
import { getDb } from "@/db/client";
import { getSessionUser, SESSION_TTL_DAYS, type SessionUser } from "./service";

export const SESSION_COOKIE = "chapkhane_session";

/**
 * Tells whether the current request came over HTTPS. Behind a reverse proxy
 * (nginx, Cloudflare, a tunnel) x-forwarded-proto says it; on a direct
 * connection the Origin or Referer header of the browser says it.
 */
async function isHttpsRequest(): Promise<boolean | null> {
  try {
    const store = await headers();
    const proto = (store.get("x-forwarded-proto") ?? "").split(",")[0]?.trim().toLowerCase();
    if (proto === "https") return true;
    if (proto === "http") return false;
    for (const name of ["origin", "referer"]) {
      const value = (store.get(name) ?? "").trim().toLowerCase();
      if (value.startsWith("https://")) return true;
      if (value.startsWith("http://")) return false;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Cookie options for the session token. The cookie gets the Secure flag only
 * when the site is opened over HTTPS. If the app is opened directly on plain
 * HTTP (for example http://<server-ip>:3000), a Secure cookie is dropped by
 * the browser and the user is sent back to the login page on every click.
 */
export async function sessionCookieOptions() {
  const production = process.env.NODE_ENV === "production";
  const https = await isHttpsRequest();
  const secure = https === null ? production : https;
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  };
}

/** Reads the session cookie and returns the signed-in user, or null. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  return getSessionUser(db, token);
}
