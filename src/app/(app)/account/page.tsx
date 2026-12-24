import type { Metadata } from "next";
import { ChangePasswordForm } from "@/modules/auth/components/change-password-form";
import { requireUser } from "@/modules/auth/guard";

export const metadata: Metadata = { title: "حساب من" };

export default async function AccountPage() {
  const user = await requireUser();

  return (
    <div className="stack-lg narrow">
      <header className="page-head">
        <div>
          <h1 className="page-title">حساب من</h1>
          <p className="muted">
            {user.fullName} · <span dir="ltr">{user.email}</span> · {user.roleName}
          </p>
        </div>
      </header>

      <section className="card">
        <ChangePasswordForm />
      </section>
    </div>
  );
}
