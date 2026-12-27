import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { requirePermission } from "@/modules/auth/guard";
import { EmployeeForm } from "@/modules/employees/components/employee-form";
import {
  getEmployee,
  listDepartmentSuggestions,
  listStationOptions,
  listUserOptions,
} from "@/modules/employees/service";
import { currencyLabel, getCurrency } from "@/modules/settings/service";

export const metadata: Metadata = { title: "ویرایش کارمند" };

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("employees.manage");
  const { id } = await params;
  const db = await getDb();
  const employee = await getEmployee(db, id);
  if (!employee) notFound();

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
          <div className="title-row">
            <h1 className="page-title">ویرایش {employee.fullName}</h1>
            <span className="badge badge-gray" dir="ltr">
              {employee.code}
            </span>
          </div>
        </div>
        <Link className="btn btn-secondary" href={`/employees/${employee.id}`}>
          بازگشت به پرونده
        </Link>
      </header>

      <EmployeeForm
        mode="edit"
        employeeId={employee.id}
        code={employee.code}
        stations={stations}
        users={users}
        departments={departments}
        currencyLabel={currencyLabel(currency)}
        initial={{
          firstName: employee.firstName,
          lastName: employee.lastName,
          nationalId: employee.nationalId ?? "",
          birthDate: employee.birthDate ?? "",
          phone: employee.phone ?? "",
          mobile: employee.mobile ?? "",
          email: employee.email ?? "",
          address: employee.address ?? "",
          position: employee.position,
          department: employee.department ?? "",
          stationId: employee.stationId ?? "",
          hireDate: employee.hireDate,
          employmentType: employee.employmentType,
          baseSalary: employee.baseSalary !== null ? String(employee.baseSalary) : "",
          bankAccount: employee.bankAccount ?? "",
          isActive: employee.isActive,
          notes: employee.notes ?? "",
          userId: employee.userId ?? "",
        }}
      />
    </div>
  );
}
