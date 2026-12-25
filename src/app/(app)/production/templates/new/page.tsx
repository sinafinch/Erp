import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { TemplateForm } from "@/modules/production/components/template-form";
import { listStations } from "@/modules/production/service";

export const metadata: Metadata = { title: "الگوی مسیر جدید" };

export default async function NewTemplatePage() {
  await requirePermission("production.manage");
  const db = await getDb();
  const stations = await listStations(db, { includeInactive: true });

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">الگوی مسیر جدید</h1>
          <p className="muted">نام الگو و مراحل آن را به ترتیب اجرا وارد کنید.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production/templates">
            بازگشت
          </Link>
        </div>
      </header>

      {stations.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">اول یک ایستگاه کار بسازید.</p>
          <Link className="btn btn-primary" href="/production/stations">
            رفتن به ایستگاه‌ها
          </Link>
        </section>
      ) : (
        <section className="card">
          <TemplateForm mode="create" stations={stations} />
        </section>
      )}
    </div>
  );
}
