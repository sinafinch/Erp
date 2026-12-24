import Link from "next/link";

export default function NotFound() {
  return (
    <main className="auth-page">
      <div className="auth-card card">
        <h1 className="brand-title">صفحه پیدا نشد</h1>
        <p className="muted">نشانی که باز کردید وجود ندارد یا حذف شده است.</p>
        <Link className="btn btn-primary" href="/">
          بازگشت به داشبورد
        </Link>
      </div>
    </main>
  );
}
