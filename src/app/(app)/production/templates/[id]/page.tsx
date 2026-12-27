import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { TemplateDeleteButton } from "@/modules/production/components/template-delete-button";
import { TemplateForm } from "@/modules/production/components/template-form";
import { getTemplate, listStations } from "@/modules/production/service";

export const metadata: Metadata = { title: "ویرایش الگوی مسیر" };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("production.manage");
  const { id } = await params;
  const db = await getDb();
  const [template, stations] = await Promise.all([
    getTemplate(db, id),
    listStations(db, { includeInactive: true }),
  ]);
  if (!template) notFound();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ویرایش الگوی مسیر: {template.name}</h1>
          <p className="muted">
            تغییرات این الگو روی مسیر کارهایی که قبلاً از آن ساخته شده اثر ندارد.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production/templates">
            بازگشت
          </Link>
          <TemplateDeleteButton templateId={template.id} templateName={template.name} />
        </div>
      </header>

      <section className="card">
        <TemplateForm
          mode="edit"
          templateId={template.id}
          defaultName={template.name}
          defaultDescription={template.description ?? ""}
          defaultStages={template.stages.map((stage) => ({
            name: stage.name,
            stationId: stage.stationId,
            setupMinutes: stage.setupMinutes,
            minutesPer1000: stage.minutesPer1000,
          }))}
          stations={stations}
        />
      </section>
    </div>
  );
}
