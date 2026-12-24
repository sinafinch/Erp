import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { getSessionUser, SESSION_TTL_DAYS, type SessionUser } from "./service";

export const SESSION_COOKIE = "chapkhane_session";

/** Cookie options for the session token. */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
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
