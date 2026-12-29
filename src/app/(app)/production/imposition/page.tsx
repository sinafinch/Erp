import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { catalogItems } from "@/modules/catalog/schema";
import { toPersianDigits } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { getTotalStock } from "@/modules/inventory/service";
import { calculateImposition, sameSheetSize } from "@/modules/production/imposition";
import { formatQuantity } from "@/modules/production/format";

export const metadata: Metadata = { title: "ماشین‌حساب چیدمان کاغذ" };

function toNumber(value: string | undefined): number {
  const latin = (value ?? "").trim().replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
  const parsed = Number(latin);
  return Number.isFinite(parsed) ? parsed : 0;
}

export default async function ImpositionPage({
  searchParams,
}: {
  searchParams: Promise<{ sheet?: string; piece?: string; qty?: string; waste?: string }>;
}) {
  await requirePermission("production.view");
  const sp = await searchParams;
  const sheetSize = (sp.sheet ?? "").trim();
  const pieceSize = (sp.piece ?? "").trim();
  const quantity = toNumber(sp.qty);
  const wasteRaw = (sp.waste ?? "").trim();
  const waste = wasteRaw === "" ? undefined : toNumber(wasteRaw);
  const submitted = sheetSize !== "" && pieceSize !== "" && quantity > 0;

  const db = await getDb();
  let result: ReturnType<typeof calculateImposition> | null = null;
  let papers: Array<{ id: string; code: string; name: string; unit: string; stock: number; paperSize: string }> = [];
  if (submitted) {
    result = calculateImposition({ sheetSize, pieceSize, quantity, wastePercent: waste });
    const items = await db
      .select({
        id: catalogItems.id,
        code: catalogItems.code,
        name: catalogItems.name,
        unit: catalogItems.unit,
        paperSize: catalogItems.paperSize,
      })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.trackInventory, true),
          eq(catalogItems.isActive, true),
          isNotNull(catalogItems.paperSize),
        ),
      )
      .orderBy(asc(catalogItems.name));
    for (const item of items) {
      if (!item.paperSize || !sameSheetSize(item.paperSize, sheetSize)) continue;
      papers.push({ ...item, paperSize: item.paperSize, stock: await getTotalStock(db, item.id) });
    }
  }

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">ماشین‌حساب چیدمان کاغذ</h1>
          <p className="muted">
            اندازه‌ی ورق و اندازه‌ی قطعه را بنویسید تا ببینید چند قطعه در هر ورق جا می‌شود و با
            احتساب ضایعات چند ورق لازم است. کاغذهای هم‌اندازه‌ی انبار و موجودی‌شان هم نشان داده
            می‌شود.
          </p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/production">
            زمان‌بندی تولید
          </Link>
          <Link className="btn btn-secondary" href="/inventory">
            انبار
          </Link>
        </div>
      </header>

      <form method="get" action="/production/imposition" className="card filters">
        <label className="field">
          <span>اندازه‌ی ورق (سانتی‌متر)</span>
          <input
            className="input"
            type="text"
            name="sheet"
            defaultValue={sheetSize || "70x100"}
            placeholder="مثلاً 70x100 یا 60x90"
            required
          />
        </label>
        <label className="field">
          <span>اندازه‌ی قطعه (سانتی‌متر)</span>
          <input
            className="input"
            type="text"
            name="piece"
            defaultValue={pieceSize}
            placeholder="مثلاً 21x29.7 یا A4"
            required
          />
        </label>
        <label className="field">
          <span>تعداد (تیراژ)</span>
          <input
            className="input"
            type="text"
            name="qty"
            inputMode="numeric"
            defaultValue={sp.qty ?? ""}
            placeholder="مثلاً ۱۰۰۰"
            required
          />
        </label>
        <label className="field">
          <span>ضایعات (درصد، پیش‌فرض ۵)</span>
          <input
            className="input"
            type="text"
            name="waste"
            inputMode="decimal"
            defaultValue={sp.waste ?? ""}
            placeholder="۵"
          />
        </label>
        <div className="filter-actions">
          <button type="submit" className="btn btn-primary">
            محاسبه
          </button>
        </div>
      </form>

      {result && (
        <>
          <div className="stats">
            <div className="card stat">
              <span className="stat-label">قطعه در هر ورق</span>
              <strong className="stat-value">{toPersianDigits(result.piecesPerSheet)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">ورق لازم (با ضایعات {toPersianDigits(result.wastePercent)}٪)</span>
              <strong className="stat-value">{toPersianDigits(result.sheetsNeeded)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">ورق ضایعات</span>
              <strong className="stat-value">{toPersianDigits(result.wasteSheets)}</strong>
            </div>
            <div className="card stat">
              <span className="stat-label">ظرفیت کل ورق‌ها</span>
              <strong className="stat-value">{toPersianDigits(result.totalCapacity)}</strong>
            </div>
          </div>

          <section className="card">
            <h2 className="card-title">نتیجه</h2>
            {result.estimated && (
              <p className="alert alert-warning" role="status">
                اندازه‌ی ورق یا قطعه خوانده نشد؛ یک قطعه در هر ورق در نظر گرفته شد. اندازه را مثل
                «۷۰×۱۰۰» یا «A4» بنویسید.
              </p>
            )}
            <p>
              برای {formatQuantity(quantity)} قطعه، {toPersianDigits(result.baseSheets)} ورق بدون
              ضایعات و {toPersianDigits(result.sheetsNeeded)} ورق با {toPersianDigits(result.wastePercent)}٪
              ضایعات لازم است ({toPersianDigits(result.piecesPerSheet)} قطعه در هر ورق).
            </p>
          </section>

          <section className="card table-card">
            <h2 className="card-title">کاغذهای هم‌اندازه در انبار</h2>
            {papers.length === 0 ? (
              <p className="muted">
                کالای انبارداری‌شده‌ای با اندازه‌ی «{sheetSize}» پیدا نشد. کاغذها را در کالا با
                اندازه‌ی درست ثبت کنید تا اینجا موجودی‌شان دیده شود.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>کد</th>
                      <th>کاغذ</th>
                      <th>اندازه</th>
                      <th>موجودی کل</th>
                      <th>وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {papers.map((paper) => {
                      const enough = paper.stock >= result.sheetsNeeded;
                      return (
                        <tr key={paper.id}>
                          <td className="code-cell">{paper.code}</td>
                          <td>
                            <span className="line-desc">{paper.name}</span>
                          </td>
                          <td>{paper.paperSize}</td>
                          <td>
                            {formatQuantity(paper.stock)} {paper.unit}
                          </td>
                          <td>
                            <span className={enough ? "badge badge-green" : "badge badge-red"}>
                              {enough
                                ? "موجودی کافی است"
                                : `کمبود ${formatQuantity(Math.ceil(result.sheetsNeeded - paper.stock))}`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
