import { redirect } from "next/navigation";
import { hasPermission, type PermissionKey } from "./permissions";
import { getCurrentUser } from "./session";
import type { SessionUser } from "./service";

/** Sends guests to the login page and returns the signed-in user. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Like requireUser, but also checks one permission. Sends other users to the dashboard. */
export async function requirePermission(permission: PermissionKey): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasPermission(user.permissions, permission)) {
    redirect("/?denied=1");
  }
  return user;
}
