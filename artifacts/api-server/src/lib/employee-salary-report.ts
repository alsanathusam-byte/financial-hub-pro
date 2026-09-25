import { and, asc, eq, type SQL } from "drizzle-orm";
import { db, employeePaymentsTable, employeesTable, usersTable } from "@workspace/db";

type EmployeeRow = typeof employeesTable.$inferSelect;
type PaymentRow = typeof employeePaymentsTable.$inferSelect;

function toApiEmployee(employee: EmployeeRow) {
  return {
    id: employee.id,
    name: employee.name,
    monthlySalary: Number(employee.monthlySalary),
    active: employee.active,
    createdBy: employee.createdBy,
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
  };
}

export function toApiEmployeePayment(
  payment: PaymentRow,
  employee: EmployeeRow,
  names: Map<number, string>,
) {
  return {
    id: payment.id,
    employeeId: payment.employeeId,
    employeeName: employee.name,
    employeeActive: employee.active,
    date: payment.date,
    month: payment.month,
    amount: Number(payment.amount),
    notes: payment.notes,
    createdBy: payment.createdBy,
    createdByName: names.get(payment.createdBy) ?? "",
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
    outsideMonth: payment.date.slice(0, 7) !== payment.month,
  };
}

export async function buildEmployeeSalaryReport(month: string, includeInactive: boolean) {
  const employeeConditions: SQL[] = [];
  if (!includeInactive) employeeConditions.push(eq(employeesTable.active, true));

  const [employees, paymentRows, users] = await Promise.all([
    db
      .select()
      .from(employeesTable)
      .where(employeeConditions.length ? and(...employeeConditions) : undefined)
      .orderBy(asc(employeesTable.active), asc(employeesTable.name)),
    db
      .select({ payment: employeePaymentsTable, employee: employeesTable })
      .from(employeePaymentsTable)
      .innerJoin(employeesTable, eq(employeePaymentsTable.employeeId, employeesTable.id))
      .where(eq(employeePaymentsTable.month, month)),
    db.select({ id: usersTable.id, name: usersTable.name }).from(usersTable),
  ]);

  const names = new Map(users.map((user) => [user.id, user.name]));
  const paymentsByEmployee = new Map<number, ReturnType<typeof toApiEmployeePayment>[]>();
  for (const { payment, employee } of paymentRows) {
    const list = paymentsByEmployee.get(employee.id) ?? [];
    list.push(toApiEmployeePayment(payment, employee, names));
    paymentsByEmployee.set(employee.id, list);
  }

  return employees.map((employee) => {
    const payments = paymentsByEmployee.get(employee.id) ?? [];
    const totalPaid = payments.reduce((total, payment) => total + payment.amount, 0);
    const monthlySalary = Number(employee.monthlySalary);
    return {
      employee: toApiEmployee(employee),
      month,
      monthlySalary,
      totalPaid,
      remaining: monthlySalary - totalPaid,
      overpaid: totalPaid > monthlySalary,
      paymentCount: payments.length,
      payments: payments.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
    };
  });
}