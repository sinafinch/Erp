import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import {
  LogoForm,
  ShopForm,
  VatForm,
} from "@/modules/quotes/components/quote-settings-forms";
import { getShopInfo, getVatConfig } from "@/modules/settings/service";

export const metadata: Metadata = { title: "تنظیمات" };

export default async function SettingsPage() {
  await requirePermission("quotes.manage");
  const db = await getDb();
  const [vat, shop] = await Promise.all([getVatConfig(db), getShopInfo(db)]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">تنظیمات</h1>
          <p className="muted">مالیات و سربرگ پیش‌فاکتور چاپی.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/quotes">
            بازگشت به پیش‌فاکتورها
          </Link>
        </div>
      </header>

      <section className="card narrow">
        <VatForm vat={vat} />
      </section>

      <section className="card">
        <ShopForm shop={shop} />
      </section>

      <section className="card narrow">
        <LogoForm logo={shop.logo} shopName={shop.name} />
      </section>

      <p className="note">
        واحد پول قیمت‌ها در بخش «کالاها و قیمت‌ها → واحد پول» تنظیم می‌شود.{" "}
        <Link href="/catalog/settings">رفتن به واحد پول</Link>
      </p>

      <section className="card narrow">
        <h2 className="card-title">پشتیبان‌گیری</h2>
        <p className="muted small">
          با اجرای دستور <code dir="ltr">npm run db:backup</code> همه‌ی جدول‌های دیتابیس در یک فایل
          JSON در پوشه‌ی <code dir="ltr">.data/backups</code> ذخیره می‌شوند (با{" "}
          <code dir="ltr">BACKUP_DIR</code> جای پوشه عوض می‌شود). فایل‌های چاپ و عکس کارمندان در
          دیتابیس نیستند؛ پوشه‌ی <code dir="ltr">UPLOAD_DIR</code> را جدا پشتیبان بگیرید یا با{" "}
          <code dir="ltr">STORAGE_DRIVER=s3</code> آن‌ها را روی ذخیره‌ساز ابری نگه دارید.
        </p>
      </section>
    </div>
  );
}
