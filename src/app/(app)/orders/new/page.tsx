import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { addDaysIso, todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { OrderCreateForm } from "@/modules/orders/components/order-create-form";
import { listActiveUsers } from "@/modules/orders/service";
import { listCustomerOptions } from "@/modules/quotes/service";

export const metadata: Metadata = { title: "سفارش جدید" };

export default async function NewOrderPage() {
  const actor = await requirePermission("orders.manage");
  const db = await getDb();
  const [allCustomers, users] = await Promise.all([
    listCustomerOptions(db),
    listActiveUsers(db),
  ]);
  const customers = allCustomers.filter((customer) => customer.isActive);

  const today = todayIsoDate();

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">سفارش جدید</h1>
          <p className="muted">سفارش دستی، بدون پیش‌فاکتور. هر کار وضعیت جدا و مسئول خودش را دارد.</p>
        </div>
        <div className="quick-links">
          <Link className="btn btn-secondary" href="/orders">
            بازگشت به سفارش‌ها
          </Link>
        </div>
      </header>

      {customers.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">اول باید یک مشتری فعال بسازید.</p>
          <Link className="btn btn-primary" href="/customers/new">
            رفتن به مشتریان
          </Link>
        </section>
      ) : users.length === 0 ? (
        <section className="card empty-state">
          <p className="empty-title">هیچ کاربر فعالی برای مسئول کار وجود ندارد.</p>
        </section>
      ) : (
        <OrderCreateForm
          customers={customers}
          users={users}
          today={today}
          defaultDelivery={addDaysIso(today, 7)}
          defaultAssigneeId={actor.id}
        />
      )}
    </div>
  );
}
