import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { formatDateTime, toPersianDigits } from "@/lib/format";
import { UserCreateForm } from "@/modules/auth/components/user-create-form";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { listRoles, listUsers } from "@/modules/auth/service";

export const metadata: Metadata = { title: "کاربران" };

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>;
}) {
  const actor = await requirePermission("users.view");
  const canManage = hasPermission(actor.permissions, "users.manage");
  const { deleted } = await searchParams;

  const db = await getDb();
  const [usersList, rolesList] = await Promise.all([listUsers(db), listRoles(db)]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کاربران</h1>
          <p className="muted">{toPersianDigits(usersList.length)} کاربر ثبت شده است.</p>
        </div>
      </header>

      {deleted && (
        <p className="alert alert-success" role="status">
          کاربر حذف شد.
        </p>
      )}

      <section className="card table-card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>نام</th>
                <th>ایمیل</th>
                <th>نقش</th>
                <th>وضعیت</th>
                <th>آخرین ورود</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {usersList.map((user) => (
                <tr key={user.id}>
                  <td>
                    {user.fullName}
                    {user.id === actor.id && <span className="muted"> (شما)</span>}
                  </td>
                  <td dir="ltr" className="email-cell">
                    {user.email}
                  </td>
                  <td>
                    <span className="badge badge-blue">{user.roleName}</span>
                  </td>
                  <td>
                    {user.isActive ? (
                      <span className="badge badge-green">فعال</span>
                    ) : (
                      <span className="badge badge-red">غیرفعال</span>
                    )}
                  </td>
                  <td className="muted">{formatDateTime(user.lastLoginAt)}</td>
                  <td>
                    <Link className="link" href={`/users/${user.id}`}>
                      {canManage ? "ویرایش" : "دیدن"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {canManage && (
        <section className="card">
          <UserCreateForm roles={rolesList} />
        </section>
      )}
    </div>
  );
}
