import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { RoleCreateForm } from "@/modules/auth/components/role-create-form";
import { RoleEditForm } from "@/modules/auth/components/role-edit-form";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { listRoles } from "@/modules/auth/service";

export const metadata: Metadata = { title: "نقش‌ها و دسترسی‌ها" };

export default async function RolesPage() {
  const actor = await requirePermission("roles.view");
  const canManage = hasPermission(actor.permissions, "roles.manage");

  const db = await getDb();
  const rolesList = await listRoles(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">نقش‌ها و دسترسی‌ها</h1>
          <p className="muted">
            {toPersianDigits(rolesList.length)} نقش تعریف شده است. هر کاربر یک نقش دارد و
            دسترسی‌های او از نقشش می‌آید.
          </p>
        </div>
      </header>

      {rolesList.map((role) => (
        <section key={role.id} className="card">
          <RoleEditForm
            key={`${role.id}:${role.name}:${role.description ?? ""}:${role.permissions.join(",")}`}
            role={role}
            canManage={canManage}
          />
        </section>
      ))}

      {canManage && (
        <section className="card">
          <RoleCreateForm />
        </section>
      )}
    </div>
  );
}
