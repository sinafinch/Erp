import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { todayIsoDate } from "@/lib/format";
import { requirePermission } from "@/modules/auth/guard";
import { EmployeeForm } from "@/modules/employees/components/employee-form";
import { listDepartmentSuggestions, listStationOptions, listUserOptions } from "@/modules/employees/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "کارمند جدید" };

export default async function NewEmployeePage() {
  await requirePermission("employees.manage");
  const db = await getDb();
  const [stations, users, departments, currency] = await Promise.all([
    listStationOptions(db),
    listUserOptions(db),
    listDepartmentSuggestions(db),
    getCurrency(db),
  ]);

  return (
    <div className="stack-lg">
      <header className="page-head">
        <div>
          <h1 className="page-title">کارمند جدید</h1>
          <p className="muted">کد کارمند (EMP-0001) خودکار ساخته می‌شود.</p>
        </div>
        <Link className="btn btn-secondary" href="/employees">
          بازگشت
        </Link>
      </header>

      <EmployeeForm
        mode="create"
        stations={stations}
        users={users}
        departments={departments}
        currencyLabel={currencyLabel(currency)}
        initial={{
          firstName: "",
          lastName: "",
          nationalId: "",
          birthDate: "",
          phone: "",
          mobile: "",
          email: "",
          address: "",
          position: "",
          department: "",
          stationId: "",
          hireDate: todayIsoDate(),
          employmentType: "full_time",
          baseSalary: "",
          bankAccount: "",
          isActive: true,
          notes: "",
          userId: "",
        }}
      />
    </div>
  );
}
