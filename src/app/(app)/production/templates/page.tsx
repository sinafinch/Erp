import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { formatDuration } from "@/modules/production/format";
import { listTemplates } from "@/modules/production/service";

export const metadata: Metadata = { title: "الگوهای مسیر تولید" };

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; updated?: string; deleted?: string }>;
}) {
  const actor = await requirePermission("production.view");
  const canManage = hasPermission(actor.permissions, "production.manage");
  const { created, updated, deleted } = await searchParams;

  const db = await getDb();
  const templates = await listTemplates(db);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">الگوهای مسیر تولید</h1>
          <p className="muted">
            ترتیب مراحل تولید با ایستگاه، زمان آماده‌سازی و مدت هر ۱۰۰۰ واحد. مسیر هر کار با یک
            کلیک از این الگوها ساخته می‌شود و مدت هر مرحله از روی تعداد همان کار حساب می‌شود.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production">
            زمان‌بندی تولید
          </Link>
          <Link className="btn btn-secondary" href="/production/stations">
            ایستگاه‌ها
          </Link>
          {canManage && (
            <Link className="btn btn-primary" href="/production/templates/new">
              الگوی جدید
            </Link>
          )}
        </div>
      </header>

      {created && (
        <p className="alert alert-success" role="status">
          الگوی مسیر ساخته شد.
        </p>
      )}
      {updated && (
        <p className="alert alert-success" role="status">
          الگوی مسیر ذخیره شد.
        </p>
      )}
      {deleted && (
        <p className="alert alert-success" role="status">
          الگوی مسیر حذف شد.
        </p>
      )}

      {templates.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هنوز الگوی مسیری وجود ندارد.</p>
          <p className="muted">یک الگو با مرحله‌ها و زمان تخمینی بسازید تا روی کارها قابل استفاده باشد.</p>
          {canManage && (
            <Link className="btn btn-primary" href="/production/templates/new">
              ساختن الگوی مسیر
            </Link>
          )}
        </section>
      ) : (
        <div className="stack">
          {templates.map((template) => (
            <section className="card" key={template.id}>
              <div className="card-head">
                <h2 className="card-title">
                  {template.name}
                  <span className="badge badge-gray">{toPersianDigits(template.stages.length)} مرحله</span>
                  <span className="badge badge-blue">
                    برای ۱۰۰۰ واحد: {formatDuration(template.totalMinutes)}
                  </span>
                </h2>
                {canManage && (
                  <Link
                    className="btn btn-secondary btn-small"
                    href={`/production/templates/${template.id}`}
                  >
                    ویرایش
                  </Link>
                )}
              </div>
              {template.description && <p className="muted">{template.description}</p>}
              <ol className="template-stage-list">
                {template.stages.map((stage, index) => (
                  <li key={stage.id}>
                    <span className="module-num">{toPersianDigits(index + 1)}</span>
                    <span className="line-desc">{stage.name}</span>
                    <span className="badge badge-gray">{stage.stationName}</span>
                    <span className="muted small">
                      آماده‌سازی {toPersianDigits(stage.setupMinutes)} دقیقه + هر ۱۰۰۰ واحد{" "}
                      {toPersianDigits(stage.minutesPer1000)} دقیقه
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
