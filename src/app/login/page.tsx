import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/modules/auth/components/login-form";
import { getCurrentUser } from "@/modules/auth/session";

export const metadata: Metadata = { title: "ورود" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <main className="auth-page">
      <div className="auth-card card">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            چ
          </span>
          <div>
            <h1 className="brand-title">چاپخانه</h1>
            <p className="muted">سامانه مدیریت چاپخانه</p>
          </div>
        </div>

        <LoginForm />

        <p className="hint">
          اگر حساب ندارید، از مدیر چاپخانه بخواهید برای شما کاربر بسازد.
        </p>
      </div>
    </main>
  );
}
