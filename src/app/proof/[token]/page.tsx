import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { formatJalaliDate, toPersianDigits } from "@/lib/format";
import { PublicProofActions } from "@/modules/files/components/public-proof-actions";
import { proofStatusBadgeClass } from "@/modules/files/format";
import { getPublicProof } from "@/modules/files/service";
import { proofStatusLabel } from "@/modules/files/status";
import { formatFileSize } from "@/modules/files/validation";
import { getShopInfo } from "@/modules/settings/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "تأیید نمونه چاپ" };

export default async function PublicProofPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const proof = await getPublicProof(db, token);
  if (!proof) notFound();
  const shop = await getShopInfo(db);

  return (
    <main className="public-proof">
      <div className="stack-lg">
        <header className="page-head">
          <div>
            <h1 className="page-title">تأیید نمونه چاپ — {shop.name}</h1>
            <p className="muted">
              {proof.customerName} · سفارش {proof.orderNumber} · تحویل {formatJalaliDate(proof.deliveryDate)}
            </p>
          </div>
          <span className={proofStatusBadgeClass(proof.status)}>
            نمونه: {proofStatusLabel(proof.status)}
          </span>
        </header>

        <section className="card">
          <h2 className="card-title">شرح کار: {proof.jobDescription}</h2>
          {proof.note && <p className="job-note">پیام چاپخانه: {proof.note}</p>}
          {proof.files.length === 0 ? (
            <p className="muted">هنوز فایلی برای این کار آماده نشده است.</p>
          ) : (
            <div className="stack">
              {proof.files.map((file) => (
                <article className="file-card" key={file.versionId}>
                  <div className="file-head">
                    <div>
                      <h3 className="file-title">{file.fileName}</h3>
                      <p className="muted small">
                        نسخه {toPersianDigits(file.version)} · {formatFileSize(file.sizeBytes)}
                        {file.description ? ` · ${file.description}` : ""}
                      </p>
                    </div>
                    <a
                      className="btn btn-secondary btn-small"
                      href={`/proof/${token}/files/${file.versionId}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      مشاهده / دانلود فایل
                    </a>
                  </div>
                  {file.isImage && (
                    <a href={`/proof/${token}/files/${file.versionId}`} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        className="proof-image"
                        src={`/proof/${token}/files/${file.versionId}`}
                        alt={file.fileName}
                      />
                    </a>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">پاسخ به نمونه</h2>
          {proof.canRespond ? (
            <>
              <p className="muted">
                لطفاً فایل‌ها را بررسی کنید. با تأیید شما چاپ شروع می‌شود؛ اگر تغییری لازم است، نمونه را رد
                کنید و دلیل آن را بنویسید.
              </p>
              <PublicProofActions token={token} />
            </>
          ) : proof.status === "approved" ? (
            <p className="alert alert-success" role="status">
              این نمونه تأیید شده است. از همراهی شما سپاسگزاریم.
            </p>
          ) : proof.status === "rejected" ? (
            <p className="alert alert-warning" role="status">
              این نمونه رد شده است و چاپخانه نسخه‌ی جدید را آماده می‌کند.
            </p>
          ) : (
            <p className="muted">این نمونه در حال حاضر منتظر پاسخ شما نیست.</p>
          )}
        </section>
      </div>
    </main>
  );
}
