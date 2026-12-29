"use client";

import { useEffect, useState } from "react";
import { createTrackingLinkAction, revokeTrackingLinkAction } from "../actions";

type Props = {
  orderId: string;
  token: string | null;
  canManage: boolean;
};

/** Shows the public tracking link of an order and lets a manager make or revoke it. */
export function TrackingLinkPanel({ orderId, token, canManage }: Props) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    setCopied(false);
  }, [token]);

  if (!canManage && !token) return null;

  const url = token ? `${origin}/track/${token}` : "";

  return (
    <div className="stack">
      {token ? (
        <>
          <p className="muted small">
            این لینک را برای مشتری بفرستید. مشتری بدون ورود به سامانه، وضعیت سفارش و پیشرفت
            مرحله‌های تولید را می‌بیند. با ساخت لینک جدید یا لغو، لینک قبلی از کار می‌افتد.
          </p>
          <div className="quick-links">
            <code className="code-cell" dir="ltr" style={{ wordBreak: "break-all" }}>
              {url}
            </code>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? "کپی شد" : "کپی لینک"}
            </button>
          </div>
        </>
      ) : (
        <p className="muted small">
          هنوز لینک پیگیری ساخته نشده است. با ساخت لینک، مشتری می‌تواند پیشرفت سفارش را ببیند.
        </p>
      )}
      {canManage && (
        <div className="quick-links">
          <form action={createTrackingLinkAction}>
            <input type="hidden" name="orderId" value={orderId} />
            <button type="submit" className="btn btn-primary btn-small">
              {token ? "ساخت لینک جدید" : "ساخت لینک پیگیری"}
            </button>
          </form>
          {token && (
            <form action={revokeTrackingLinkAction}>
              <input type="hidden" name="orderId" value={orderId} />
              <button type="submit" className="btn btn-secondary btn-small">
                لغو لینک
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
