import Link from "next/link";
import { formatJalaliDate, formatDateTime } from "@/lib/format";
import { unitLabel } from "@/modules/catalog/validation";
import { formatQuantity, formatSignedQuantity } from "../format";
import type { TransactionRow } from "../service";
import { transactionTypeBadgeClass, transactionTypeLabel } from "../status";
import { ReverseTransactionButton } from "./reverse-transaction-button";

type Props = {
  rows: TransactionRow[];
  canManage: boolean;
  /** Hide the item column on the page of one item. */
  hideItem?: boolean;
};

/** Table of inventory transactions, shared by the transactions page and the item stock page. */
export function TransactionsTable({ rows, canManage, hideItem = false }: Props) {
  return (
    <div className="table-wrap">
      <table className="table transactions-table">
        <thead>
          <tr>
            <th>تاریخ</th>
            {!hideItem && <th>کالا</th>}
            <th>انبار</th>
            <th>نوع</th>
            <th>مقدار</th>
            <th>سفارش / کار / فاکتور خرید</th>
            <th>کاربر</th>
            <th>توضیح</th>
            {canManage && <th>عملیات</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={row.type === "reversal" ? "inactive-row" : undefined}>
              <td>
                {formatJalaliDate(row.occurredOn)}
                <span className="item-sub">{formatDateTime(row.createdAt)}</span>
              </td>
              {!hideItem && (
                <td>
                  <Link className="link" href={`/inventory/items/${row.itemId}`}>
                    {row.itemName}
                  </Link>
                  <span className="item-sub" dir="ltr">
                    {row.itemCode}
                  </span>
                </td>
              )}
              <td>{row.warehouseName}</td>
              <td>
                <span className={transactionTypeBadgeClass(row.type)}>
                  {transactionTypeLabel(row.type)}
                </span>
                {row.reversedById && (
                  <span className="badge badge-gray" style={{ marginInlineStart: 6 }}>
                    معکوس‌شده
                  </span>
                )}
              </td>
              <td className="qty-num">
                <span className={row.quantity > 0 ? "qty-pos" : "qty-neg"}>
                  {formatSignedQuantity(row.quantity)}
                </span>{" "}
                {unitLabel(row.unit)}
                {row.countedQuantity !== null && (
                  <span className="item-sub">
                    شمارش: {formatQuantity(row.countedQuantity)} {unitLabel(row.unit)}
                  </span>
                )}
              </td>
              <td>
                {row.orderId && row.orderNumber ? (
                  <Link className="link" href={`/orders/${row.orderId}`}>
                    {row.orderNumber}
                  </Link>
                ) : (
                  <span className="muted">—</span>
                )}
                {row.jobDescription && <span className="item-sub">{row.jobDescription}</span>}
                {row.purchaseInvoiceId && row.purchaseInvoiceNumber && (
                  <Link className="item-sub link" href={`/purchasing/${row.purchaseInvoiceId}`}>
                    فاکتور خرید {row.purchaseInvoiceNumber}
                  </Link>
                )}
              </td>
              <td>{row.createdByName ?? "—"}</td>
              <td>
                {row.note ? (
                  <span className="line-desc">{row.note}</span>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              {canManage && (
                <td>
                  {!row.reversalOfId && !row.reversedById && row.type !== "reversal" && (
                    <ReverseTransactionButton transactionId={row.id} />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
