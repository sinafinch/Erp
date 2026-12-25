"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toPersianDigits } from "@/lib/format";
import {
  ALLOWED_EXTENSIONS_LABEL,
  FILE_KINDS,
  MAX_FILE_BYTES,
  formatFileSize,
  maxFileSizeLabel,
} from "../validation";

type Props = { jobId: string };

type ResultMessage = { kind: "error" | "success"; text: string } | null;

const ACCEPT = ".pdf,.ai,.psd,.eps,.cdr,.tif,.tiff,.png,.jpg,.jpeg,.zip";

/**
 * Uploads a file to a job with XMLHttpRequest, so the user sees a progress bar.
 * The server checks the extension, the real content and the size again.
 */
export function UploadFileForm({ jobId }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("final");
  const [description, setDescription] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<ResultMessage>(null);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (uploading) return;

    const chosen = inputRef.current?.files?.[0] ?? file;
    if (!chosen) {
      setMessage({ kind: "error", text: "اول یک فایل انتخاب کنید." });
      return;
    }
    if (chosen.size === 0) {
      setMessage({ kind: "error", text: "فایل خالی است." });
      return;
    }
    if (chosen.size > MAX_FILE_BYTES) {
      setMessage({
        kind: "error",
        text: `حجم فایل (${formatFileSize(chosen.size)}) بیشتر از سقف ${maxFileSizeLabel()} است.`,
      });
      return;
    }

    const formData = new FormData();
    formData.append("file", chosen);
    formData.append("kind", kind);
    formData.append("description", description);

    setMessage(null);
    setUploading(true);
    setProgress(0);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/jobs/${jobId}/files`);
    xhr.upload.onprogress = (progressEvent) => {
      if (progressEvent.lengthComputable && progressEvent.total > 0) {
        setProgress(Math.round((progressEvent.loaded / progressEvent.total) * 100));
      }
    };
    xhr.onload = () => {
      setUploading(false);
      let data: { ok?: boolean; version?: number; name?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.ok) {
        const version = data.version ? ` (نسخه ${toPersianDigits(data.version)})` : "";
        setMessage({
          kind: "success",
          text: `فایل «${data.name ?? chosen.name}»${version} بارگذاری شد.`,
        });
        setFile(null);
        setDescription("");
        setProgress(0);
        if (inputRef.current) inputRef.current.value = "";
        router.refresh();
      } else {
        setProgress(0);
        setMessage({
          kind: "error",
          text: data.error ?? "بارگذاری فایل انجام نشد. دوباره تلاش کنید.",
        });
      }
    };
    xhr.onerror = () => {
      setUploading(false);
      setProgress(0);
      setMessage({ kind: "error", text: "ارتباط با سرور قطع شد. دوباره تلاش کنید." });
    };
    xhr.send(formData);
  };

  return (
    <form className="form upload-form" onSubmit={handleSubmit}>
      <label className="field">
        <span>فایل</span>
        <input
          ref={inputRef}
          className="input"
          type="file"
          name="file"
          accept={ACCEPT}
          aria-label="فایل برای بارگذاری"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setMessage(null);
          }}
        />
        {file && (
          <span className="muted small">
            {file.name} · {formatFileSize(file.size)}
          </span>
        )}
      </label>
      <label className="field">
        <span>نوع فایل</span>
        <select
          className="input"
          name="kind"
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          {FILE_KINDS.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>توضیح کوتاه (اختیاری)</span>
        <input
          className="input"
          type="text"
          name="description"
          maxLength={300}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="مثلاً نسخه اصلاح‌شده با رنگ جدید"
        />
      </label>

      {uploading && (
        <div className="upload-progress" role="status">
          <div className="progress">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
          </div>
          <span className="muted small">
            در حال بارگذاری… {toPersianDigits(progress)}٪
          </span>
        </div>
      )}

      {message && (
        <p
          className={message.kind === "error" ? "alert alert-error" : "alert alert-success"}
          role={message.kind === "error" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}

      <button type="submit" className="btn btn-primary" disabled={uploading}>
        {uploading ? "در حال بارگذاری…" : "بارگذاری فایل"}
      </button>
      <p className="muted small">
        فایل‌های مجاز: {ALLOWED_EXTENSIONS_LABEL} · سقف حجم: {maxFileSizeLabel()}. بارگذاری دوباره با
        همان نام، نسخه‌ی جدید همان فایل می‌شود.
      </p>
    </form>
  );
}
