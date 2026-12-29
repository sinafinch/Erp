import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { StageForm } from "@/modules/production/components/stage-form";
import { dateToTehranLocal } from "@/modules/production/schedule";
import { listTrackedItems } from "@/modules/inventory/service";
import { getStageForEdit, listStations } from "@/modules/production/service";
import { listActiveUsers } from "@/modules/orders/service";
import { stageStatusBadgeClass } from "@/modules/production/format";
import { stageStatusLabel } from "@/modules/production/status";

export const metadata: Metadata = { title: "ویرایش مرحله تولید" };

export default async function EditStagePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("production.manage");
  const { id } = await params;
  const db = await getDb();
  const data = await getStageForEdit(db, id);
  if (!data) notFound();

  const [stations, users, paperItems] = await Promise.all([
    listStations(db, { includeInactive: true }),
    listActiveUsers(db),
    listTrackedItems(db),
  ]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">ویرایش مرحله: {data.stage.name}</h1>
            <span className={stageStatusBadgeClass(data.stage.status)}>
              {stageStatusLabel(data.stage.status)}
            </span>
          </div>
          <p className="muted">
            کار «{data.jobDescription}» · سفارش{" "}
            <Link className="link" href={`/orders/${data.orderId}`}>
              {data.orderNumber}
            </Link>
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/jobs/${data.jobId}/production`}>
            بازگشت به مسیر تولید
          </Link>
        </div>
      </header>

      {data.isClosed ? (
        <p className="alert alert-warning" role="status">
          این کار یا سفارشش بسته شده است؛ مرحله‌هایش دیگر قابل تغییر نیست.
        </p>
      ) : (
        <section className="card card-narrow">
          <StageForm
            mode="edit"
            jobId={data.jobId}
            stageId={data.stage.id}
            jobQuantity={data.jobQuantity}
            stations={stations}
            users={users.map((user) => ({ id: user.id, name: user.fullName }))}
            paperItems={paperItems.map((item) => ({ id: item.id, name: item.name, code: item.code }))}
            defaults={{
              name: data.stage.name,
              stationId: data.stage.stationId,
              assigneeId: data.stage.assigneeId ?? "",
              setupMinutes: String(data.stage.setupMinutes),
              minutesPer1000: String(data.stage.minutesPer1000),
              durationMinutes: String(data.stage.durationMinutes),
              plannedStart: dateToTehranLocal(data.stage.plannedStart),
              plannedEnd: dateToTehranLocal(data.stage.plannedEnd),
              paper: data.stage.paper ?? "",
              paperItemId: data.stage.paperItemId ?? "",
              inkCode: data.stage.inkCode ?? "",
              actualStart: dateToTehranLocal(data.stage.actualStart),
              actualEnd: dateToTehranLocal(data.stage.actualEnd),
              printedQuantity:
                data.stage.printedQuantity === null ? "" : String(data.stage.printedQuantity),
              wasteQuantity:
                data.stage.wasteQuantity === null ? "" : String(data.stage.wasteQuantity),
              note: data.stage.note ?? "",
            }}
          />
        </section>
      )}
    </div>
  );
}
