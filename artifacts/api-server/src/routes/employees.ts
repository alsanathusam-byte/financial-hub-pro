import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, type SQL } from "drizzle-orm";
import {
  db,
  employeePaymentsTable,
  employeesTable,
  usersTable,
} from "@workspace/db";
import {
  CreateEmployeeBody,
  CreateEmployeePaymentBody,
  UpdateEmployeeBody,
  UpdateEmployeePaymentBody,
} from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validMonth(value: unknown): value is string {
  return typeof value === "string" && MONTH_PATTERN.test(value);
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validPositiveAmount(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

async function userNames(): Promise<Map<number, string>> {
  const users = await db.select({ id: usersTable.id, name: usersTable.name }).from(usersTable);
  return new Map(users.map((user) => [user.id, user.name]));
}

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

async function getEmployee(id: number): Promise<EmployeeRow | undefined> {
  const [employee] = await db.select().from(employeesTable).where(eq(employeesTable.id, id));
  return employee;
}

async function getPayment(id: number): Promise<{ payment: PaymentRow; employee: EmployeeRow } | undefined> {
  const [result] = await db
    .select({ payment: employeePaymentsTable, employee: employeesTable })
    .from(employeePaymentsTable)
    .innerJoin(employeesTable, eq(employeePaymentsTable.employeeId, employeesTable.id))
    .where(eq(employeePaymentsTable.id, id));
  return result;
}

router.use("/employees", requireAuth, requireRole("manager", "accountant"));
router.use("/employee-payments", requireAuth, requireRole("manager", "accountant"));
router.use("/employee-salary-report", requireAuth, requireRole("manager", "accountant"));

router.get("/employees", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions: SQL[] = [];
  if (req.user!.role === "accountant") conditions.push(eq(employeesTable.active, true));
  const rows = await db
    .select()
    .from(employeesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(employeesTable.active), asc(employeesTable.name));
  res.json(rows.map(toApiEmployee));
});

router.post(
  "/employees",
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = CreateEmployeeBody.safeParse(req.body);
    if (!parsed.success || !parsed.data.name.trim() || !Number.isFinite(parsed.data.monthlySalary) || parsed.data.monthlySalary < 0) {
      res.status(400).json({ message: "بيانات الموظف غير صالحة" });
      return;
    }
    const [employee] = await db
      .insert(employeesTable)
      .values({
        name: parsed.data.name.trim(),
        monthlySalary: String(parsed.data.monthlySalary),
        active: true,
        createdBy: req.user!.id,
      })
      .returning();
    await addLog(req.user!.id, "create", "employee", employee!.id, `إضافة الموظف ${employee!.name}`);
    res.status(201).json(toApiEmployee(employee!));
  },
);

router.patch(
  "/employees/:id",
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    const parsed = UpdateEmployeeBody.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ message: "بيانات الموظف غير صالحة" });
      return;
    }
    const existing = await getEmployee(id);
    if (!existing) {
      res.status(404).json({ message: "الموظف غير موجود" });
      return;
    }
    const update: Partial<typeof employeesTable.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.name !== undefined) {
      if (!parsed.data.name.trim()) {
        res.status(400).json({ message: "اسم الموظف مطلوب" });
        return;
      }
      update.name = parsed.data.name.trim();
    }
    if (parsed.data.monthlySalary !== undefined) {
      if (!Number.isFinite(parsed.data.monthlySalary) || parsed.data.monthlySalary < 0) {
        res.status(400).json({ message: "الراتب غير صالح" });
        return;
      }
      update.monthlySalary = String(parsed.data.monthlySalary);
    }
    if (parsed.data.active !== undefined) update.active = parsed.data.active;
    const [employee] = await db.update(employeesTable).set(update).where(eq(employeesTable.id, id)).returning();
    if (!employee) {
      res.status(404).json({ message: "الموظف غير موجود" });
      return;
    }
    await addLog(req.user!.id, "update", "employee", id, `تعديل الموظف ${employee.name}`);
    res.json(toApiEmployee(employee));
  },
);

router.get("/employee-payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const employeeId = req.query["employeeId"] === undefined ? undefined : Number(req.query["employeeId"]);
  const month = req.query["month"];
  if (employeeId !== undefined && !Number.isInteger(employeeId)) {
    res.status(400).json({ message: "معرف الموظف غير صالح" });
    return;
  }
  if (month !== undefined && !validMonth(month)) {
    res.status(400).json({ message: "الشهر غير صالح، استخدم YYYY-MM" });
    return;
  }
  const conditions: SQL[] = [];
  if (employeeId !== undefined) conditions.push(eq(employeePaymentsTable.employeeId, employeeId));
  if (typeof month === "string") conditions.push(eq(employeePaymentsTable.month, month));
  if (req.user!.role === "accountant") conditions.push(eq(employeesTable.active, true));
  const rows = await db
    .select({ payment: employeePaymentsTable, employee: employeesTable })
    .from(employeePaymentsTable)
    .innerJoin(employeesTable, eq(employeePaymentsTable.employeeId, employeesTable.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(employeePaymentsTable.date), desc(employeePaymentsTable.id));
  const names = await userNames();
  res.json(rows.map(({ payment, employee }) => toApiEmployeePayment(payment, employee, names)));
});

router.post(
  "/employee-payments",
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = CreateEmployeePaymentBody.safeParse(req.body);
    if (
      !parsed.success
      || !Number.isInteger(parsed.data.employeeId)
      || !validDate(parsed.data.date)
      || !validMonth(parsed.data.month)
      || !validPositiveAmount(parsed.data.amount)
    ) {
      res.status(400).json({ message: "بيانات دفعة الراتب غير صالحة" });
      return;
    }
    const employee = await getEmployee(parsed.data.employeeId);
    if (!employee) {
      res.status(404).json({ message: "الموظف غير موجود" });
      return;
    }
    if (!employee.active) {
      res.status(400).json({ message: "لا يمكن تسجيل دفعة لموظف غير نشط" });
      return;
    }
    const [payment] = await db
      .insert(employeePaymentsTable)
      .values({
        employeeId: employee.id,
        date: parsed.data.date,
        month: parsed.data.month,
        amount: String(parsed.data.amount),
        notes: parsed.data.notes?.trim() || null,
        createdBy: req.user!.id,
      })
      .returning();
    await addLog(req.user!.id, "create", "employee_payment", payment!.id, `دفعة راتب ${employee.name} بقيمة ${parsed.data.amount} د.أ`);
    const names = await userNames();
    res.status(201).json(toApiEmployeePayment(payment!, employee, names));
  },
);

router.patch(
  "/employee-payments/:id",
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    const parsed = UpdateEmployeePaymentBody.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ message: "بيانات الدفعة غير صالحة" });
      return;
    }
    const existing = await getPayment(id);
    if (!existing) {
      res.status(404).json({ message: "الدفعة غير موجودة" });
      return;
    }
    if (req.user!.role === "accountant" && existing.payment.createdBy !== req.user!.id) {
      res.status(403).json({ message: "يمكنك فقط تعديل الدفعات التي سجلتها بنفسك" });
      return;
    }
    const employeeId = parsed.data.employeeId ?? existing.payment.employeeId;
    const employee = await getEmployee(employeeId);
    if (!employee) {
      res.status(404).json({ message: "الموظف غير موجود" });
      return;
    }
    if (!employee.active) {
      res.status(400).json({ message: "لا يمكن ربط الدفعة بموظف غير نشط" });
      return;
    }
    if (parsed.data.date !== undefined && !validDate(parsed.data.date)) {
      res.status(400).json({ message: "التاريخ غير صالح" });
      return;
    }
    if (parsed.data.month !== undefined && !validMonth(parsed.data.month)) {
      res.status(400).json({ message: "الشهر غير صالح، استخدم YYYY-MM" });
      return;
    }
    if (parsed.data.amount !== undefined && !validPositiveAmount(parsed.data.amount)) {
      res.status(400).json({ message: "المبلغ غير صالح" });
      return;
    }
    const update: Partial<typeof employeePaymentsTable.$inferInsert> = {
      updatedAt: new Date(),
      employeeId,
    };
    if (parsed.data.date !== undefined) update.date = parsed.data.date;
    if (parsed.data.month !== undefined) update.month = parsed.data.month;
    if (parsed.data.amount !== undefined) update.amount = String(parsed.data.amount);
    if (parsed.data.notes !== undefined) update.notes = parsed.data.notes?.trim() || null;
    const [payment] = await db.update(employeePaymentsTable).set(update).where(eq(employeePaymentsTable.id, id)).returning();
    if (!payment) {
      res.status(404).json({ message: "الدفعة غير موجودة" });
      return;
    }
    await addLog(req.user!.id, "update", "employee_payment", id, `تعديل دفعة راتب ${employee.name}`);
    const names = await userNames();
    res.json(toApiEmployeePayment(payment, employee, names));
  },
);

router.delete(
  "/employee-payments/:id",
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "معرف الدفعة غير صالح" });
      return;
    }
    const existing = await getPayment(id);
    if (!existing) {
      res.status(404).json({ message: "الدفعة غير موجودة" });
      return;
    }
    if (req.user!.role === "accountant" && existing.payment.createdBy !== req.user!.id) {
      res.status(403).json({ message: "يمكنك فقط حذف الدفعات التي سجلتها بنفسك" });
      return;
    }
    await db.delete(employeePaymentsTable).where(eq(employeePaymentsTable.id, id));
    await addLog(
      req.user!.id,
      "delete",
      "employee_payment",
      id,
      `حذف دفعة راتب ${existing.employee.name} بقيمة ${Number(existing.payment.amount)} د.أ`,
    );
    res.json({ ok: true });
  },
);

router.get("/employee-salary-report", async (req: AuthedRequest, res: Response): Promise<void> => {
  const month = req.query["month"];
  if (!validMonth(month)) {
    res.status(400).json({ message: "الشهر مطلوب بصيغة YYYY-MM" });
    return;
  }
  const employeeConditions: SQL[] = [];
  if (req.user!.role === "accountant") employeeConditions.push(eq(employeesTable.active, true));
  const employees = await db
    .select()
    .from(employeesTable)
    .where(employeeConditions.length ? and(...employeeConditions) : undefined)
    .orderBy(asc(employeesTable.active), asc(employeesTable.name));
  const payments = await db
    .select({ payment: employeePaymentsTable, employee: employeesTable })
    .from(employeePaymentsTable)
    .innerJoin(employeesTable, eq(employeePaymentsTable.employeeId, employeesTable.id))
    .where(eq(employeePaymentsTable.month, month));
  const names = await userNames();
  const paymentsByEmployee = new Map<number, ReturnType<typeof toApiEmployeePayment>[]>();
  for (const { payment, employee } of payments) {
    const list = paymentsByEmployee.get(employee.id) ?? [];
    list.push(toApiEmployeePayment(payment, employee, names));
    paymentsByEmployee.set(employee.id, list);
  }
  res.json(employees.map((employee) => {
    const employeePayments = paymentsByEmployee.get(employee.id) ?? [];
    const totalPaid = employeePayments.reduce((total, payment) => total + payment.amount, 0);
    const monthlySalary = Number(employee.monthlySalary);
    return {
      employee: toApiEmployee(employee),
      month,
      monthlySalary,
      totalPaid,
      remaining: monthlySalary - totalPaid,
      overpaid: totalPaid > monthlySalary,
      paymentCount: employeePayments.length,
      payments: employeePayments.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id),
    };
  }));
});

export default router;