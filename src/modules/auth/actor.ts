import { redirect } from "next/navigation";
import { hasPermission, type PermissionKey } from "./permissions";
import { getCurrentUser } from "./session";
import type { SessionUser } from "./service";

/**
 * For server actions: returns the signed-in user, or an error when the permission is missing.
 * Guests are sent to the login page.
 */
export async function actorFor(
  permission: PermissionKey,
): Promise<{ user: SessionUser } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!hasPermission(user.permissions, permission)) {
    return { error: "شما به این کار دسترسی ندارید." };
  }
  return { user };
}
