import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { TagManager } from "@/modules/customers/components/tag-manager";
import { listTags } from "@/modules/customers/service";
import { requirePermission } from "@/modules/auth/guard";
import { hasPermission } from "@/modules/auth/permissions";

export const metadata: Metadata = { title: "برچسب‌های مشتریان" };

export default async function CustomerTagsPage() {
  const actor = await requirePermission("customers.view");
  const canManage = hasPermission(actor.permissions, "customers.manage");

  const db = await getDb();
  const tags = await listTags(db);

  return (
    <div className="stack-lg narrow">
      <header className="page-head">
        <div>
          <h1 className="page-title">برچسب‌های مشتریان</h1>
          <p className="muted">
            برای دسته‌بندی مشتری‌ها، مثلاً «مشتری معمولی» یا «مشتری عمده». هر مشتری می‌تواند چند
            برچسب داشته باشد.
          </p>
        </div>
        <Link className="btn btn-secondary" href="/customers">
          بازگشت به مشتریان
        </Link>
      </header>

      <section className="card">
        <TagManager tags={tags} canManage={canManage} />
      </section>
    </div>
  );
}
