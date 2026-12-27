import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime } from "@/lib/format";
import { UserEditForm } from "@/modules/auth/components/user-edit-form";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { getUser, listRoles } from "@/modules/auth/service";
import { getEmployeeByUserId } from "@/modules/employees/service";

export const metadata: Metadata = { title: "ویرایش کاربر" };

export default async function UserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const actor = await requirePermission("users.view");

  const db = await getDb();
  const [user, rolesList] = await Promise.all([getUser(db, id), listRoles(db)]);
  if (!user) notFound();

  const canManage = hasPermission(actor.permissions, "users.manage");
  const employee = hasPermission(actor.permissions, "employees.view")
    ? await getEmployeeByUserId(db, id)
    : null;

  return (
    <div className="stack-lg narrow">
      <header className="page-head">
        <div>
          <h1 className="page-title">{user.fullName}</h1>
          <p className="muted">
            عضو از {formatDateTime(user.createdAt)} · آخرین ورود: {formatDateTime(user.lastLoginAt)}
          </p>
        </div>
        <div className="quick-links">
          {employee && (
            <Link className="btn btn-secondary" href={`/employees/${employee.id}`}>
              پرونده کارمند ({employee.code})
            </Link>
          )}
          <Link className="btn btn-secondary" href="/users">
            بازگشت به کاربران
          </Link>
        </div>
      </header>

      <section className="card">
        {canManage ? (
          <UserEditForm
            user={user}
            roles={rolesList}
            canManage
            isSelf={user.id === actor.id}
          />
        ) : (
          <p className="muted">
            برای ویرایش کاربر به دسترسی «ساختن و ویرایش کاربران» نیاز دارید.
          </p>
        )}
      </section>
    </div>
  );
}
