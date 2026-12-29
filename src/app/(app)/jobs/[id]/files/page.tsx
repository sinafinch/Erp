import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatDateTime, formatJalaliDate, toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";
import { ApproveVersionButton } from "@/modules/files/components/approve-version-button";
import { ProofActions } from "@/modules/files/components/proof-actions";
import { ProofLinkBox } from "@/modules/files/components/proof-link-box";
import { UploadFileForm } from "@/modules/files/components/upload-file-form";
import { proofStatusBadgeClass } from "@/modules/files/format";
import { getActiveProofReviewLink, getJobFilesDetail } from "@/modules/files/service";
import { proofStatusLabel } from "@/modules/files/status";
import {
  ALLOWED_EXTENSIONS_LABEL,
  fileKindLabel,
  formatFileSize,
  maxFileSizeLabel,
} from "@/modules/files/validation";
import { jobStatusBadgeClass } from "@/modules/orders/format";
import { jobStatusLabel, type JobStatus } from "@/modules/orders/status";

export const metadata: Metadata = { title: "فایل‌های کار" };

const CLOSED_JOB_STATUSES: JobStatus[] = ["delivered", "cancelled"];

export default async function JobFilesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("files.view");
  const canUpload = hasPermission(actor.permissions, "files.manage");
  const canApprove = hasPermission(actor.permissions, "prepress.approve");

  const db = await getDb();
  const detail = await getJobFilesDetail(db, id);
  if (!detail) notFound();
  const proofLink = await getActiveProofReviewLink(db, detail.jobId);
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const proto =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const proofLinkUrl = proofLink ? `${proto}://${host}/proof/${proofLink.token}` : "";

  const editable =
    !CLOSED_JOB_STATUSES.includes(detail.jobStatus as JobStatus) &&
    detail.orderStatus !== "cancelled" &&
    detail.orderStatus !== "delivered";

  const versionCount = detail.files.reduce((sum, file) => sum + file.versions.length, 0);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <div className="title-row">
            <h1 className="page-title">فایل‌ها و تأیید نمونه: {detail.description}</h1>
            <span className={jobStatusBadgeClass(detail.jobStatus)}>
              {jobStatusLabel(detail.jobStatus)}
            </span>
            <span className={proofStatusBadgeClass(detail.proof.status)}>
              نمونه: {proofStatusLabel(detail.proof.status)}
            </span>
          </div>
          <p className="muted">
            <Link href={`/orders/${detail.orderId}`}>سفارش {detail.orderNumber}</Link> ·{" "}
            {detail.customerName} · تحویل توافقی {formatJalaliDate(detail.deliveryDate)}
            {detail.isOverdue && (
              <>
                {" "}
                <span className="badge badge-red">دیرکرد</span>
              </>
            )}
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href={`/orders/${detail.orderId}`}>
            بازگشت به سفارش
          </Link>
        </div>
      </header>

      <div className="files-layout">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">
              فایل‌ها و نسخه‌ها
              <span className="badge badge-gray">
                {toPersianDigits(detail.files.length)} فایل · {toPersianDigits(versionCount)} نسخه
              </span>
            </h2>
            {detail.hasApproved ? (
              <span className="badge badge-green">فایل تأییدشده دارد</span>
            ) : (
              <span className="badge badge-gray">بدون فایل تأییدشده</span>
            )}
          </div>

          {detail.files.length === 0 ? (
            <div className="empty-state">
              <p className="empty-title">هنوز فایلی برای این کار بارگذاری نشده است.</p>
              <p className="muted">
                {canUpload && editable
                  ? `فایل چاپ را از ستون کنار بارگذاری کنید. فایل‌های مجاز: ${ALLOWED_EXTENSIONS_LABEL} تا ${maxFileSizeLabel()}.`
                  : "فایل چاپ را کسی که دسترسی بارگذاری دارد اضافه می‌کند."}
              </p>
            </div>
          ) : (
            <div className="stack">
              {detail.files.map((file) => (
                <article className="file-card" key={file.id}>
                  <div className="file-head">
                    <div>
                      <h3 className="file-title">{file.name}</h3>
                      <p className="muted small">
                        {toPersianDigits(file.versions.length)} نسخه ·{" "}
                        {file.hasApproved && file.approvedVersion !== null
                          ? `نسخه‌ی تأییدشده: نسخه ${toPersianDigits(file.approvedVersion)}`
                          : "هنوز نسخه‌ای تأیید نشده است"}
                      </p>
                    </div>
                    <a
                      className="btn btn-primary btn-small"
                      href={`/api/files/${file.defaultDownloadVersionId}/download`}
                    >
                      {file.hasApproved
                        ? `دانلود نسخه‌ی تأییدشده (نسخه ${toPersianDigits(file.defaultDownloadVersion)})`
                        : `دانلود (نسخه ${toPersianDigits(file.defaultDownloadVersion)})`}
                    </a>
                  </div>

                  <div className="table-wrap">
                    <table className="table file-version-table">
                      <thead>
                        <tr>
                          <th>نسخه</th>
                          <th>نوع</th>
                          <th>فایل</th>
                          <th>بارگذاری</th>
                          <th>توضیح</th>
                          <th>وضعیت</th>
                          <th>عملیات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {file.versions.map((version) => (
                          <tr key={version.id}>
                            <td className="row-num">
                              {toPersianDigits(version.version)}
                              {version.isLatest && <span className="muted small"> (آخرین)</span>}
                            </td>
                            <td>{fileKindLabel(version.kind)}</td>
                            <td>
                              <span className="version-file">
                                <span>{formatFileSize(version.sizeBytes)}</span>
                                <span className="muted small code-cell">{version.mimeType}</span>
                              </span>
                            </td>
                            <td>
                              <span className="line-desc">{version.uploadedByName ?? "—"}</span>
                              <span className="item-sub">{formatDateTime(version.uploadedAt)}</span>
                            </td>
                            <td className="version-note">{version.description ?? "—"}</td>
                            <td>
                              {version.isApproved ? (
                                <span className="badge badge-green">نسخه‌ی تأییدشده</span>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                            <td>
                              <div className="version-actions">
                                <a
                                  className="btn btn-secondary btn-small"
                                  href={`/api/files/${version.id}/download`}
                                >
                                  دانلود
                                </a>
                                {canApprove && editable && !version.isApproved && (
                                  <ApproveVersionButton versionId={version.id} />
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <aside className="stack-lg">
          <section className="card">
            <h2 className="card-title">بارگذاری فایل جدید</h2>
            {canUpload && editable ? (
              <UploadFileForm jobId={detail.jobId} />
            ) : (
              <p className="muted">
                {editable
                  ? "برای بارگذاری فایل به دسترسی «بارگذاری و مدیریت فایل‌های کار» نیاز است."
                  : "این کار یا سفارشش بسته شده است و فایل جدید نمی‌پذیرد."}
              </p>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">تأیید نمونه</h2>
              <span className={proofStatusBadgeClass(detail.proof.status)}>
                {proofStatusLabel(detail.proof.status)}
              </span>
            </div>
            {detail.proof.note && (
              <p className="job-note">آخرین یادداشت: {detail.proof.note}</p>
            )}
            {!detail.hasApproved && (
              <p className="muted small">
                تا وقتی فایل تأییدشده وجود ندارد، تغییر وضعیت کار به «آماده‌ی چاپ» با هشدار ثبت
                می‌شود.
              </p>
            )}
            {canApprove && editable ? (
              <ProofActions jobId={detail.jobId} status={detail.proof.status} />
            ) : (
              <p className="muted small">
                {editable
                  ? "تأیید یا رد نمونه با کسی است که دسترسی «تأیید نمونه و نسخه‌ی فایل‌ها» دارد."
                  : "این کار بسته شده است."}
              </p>
            )}
          </section>

          {canApprove && editable && detail.proof.status === "sent" && (
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">تأیید آنلاین مشتری</h2>
              </div>
              <ProofLinkBox jobId={detail.jobId} existingLink={proofLinkUrl} />
            </section>
          )}

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">سابقه وضعیت نمونه</h2>
              <span className="muted small">جدیدترین در بالا</span>
            </div>
            {detail.proof.history.length === 0 ? (
              <p className="muted small">هنوز رویدادی برای نمونه ثبت نشده است.</p>
            ) : (
              <ol className="timeline">
                {detail.proof.history.map((entry) => (
                  <li key={entry.id}>
                    <div className="timeline-head">
                      <span className={proofStatusBadgeClass(entry.toStatus)}>
                        {proofStatusLabel(entry.toStatus)}
                      </span>
                      <span className="timeline-meta">
                        {entry.changedByName ?? "کاربر حذف‌شده"} · {formatDateTime(entry.changedAt)}
                      </span>
                    </div>
                    <p className="timeline-summary">
                      {entry.fromStatus
                        ? `از «${proofStatusLabel(entry.fromStatus)}» به «${proofStatusLabel(entry.toStatus)}»`
                        : `ثبت وضعیت «${proofStatusLabel(entry.toStatus)}»`}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
