import { and, desc, eq, gte, isNull, lte, or, type SQL } from "drizzle-orm";
import {
  accountantPaymentsTable,
  db,
  budgetsTable,
  costsTable,
  craftsmenTable,
  employeePaymentsTable,
  employeesTable,
  formworkEntriesTable,
  paymentsTable,
  pourEntriesTable,
  suppliersTable,
  supplierPaymentsTable,
} from "@workspace/db";
import { loadPourEntryWorkers, lookupNames, toApiFormwork, toApiPour } from "../routes/entries";
import { resolveCostCraftsmanId, signedCostAmount, toApiAccountantPayment, toApiBudget, toApiCost, toApiPayment } from "../routes/finance";
import { toApiPayment as toApiSupplierPayment } from "../routes/suppliers";
import { toApiEmployeePayment } from "./employee-salary-report";

export interface ReportFilters {
  from?: string;
  to?: string;
  projectId?: number;
  userId?: number;
  sharePourEntries?: boolean;
  workType?: "all" | "formwork" | "pour";
}

type Names = Awaited<ReturnType<typeof lookupNames>>;

function isTransferredWorkCost(cost: typeof costsTable.$inferSelect): boolean {
  return cost.transferSourceType === "formwork_entry" || cost.transferSourceType === "pour_entry";
}

export async function buildSupervisorReport(
  filters: ReportFilters,
  names?: Names,
): Promise<Record<string, unknown>> {
  const n = names ?? (await lookupNames());
  const workType = filters.workType ?? "all";
  const fwConds: SQL[] = [];
  const pourConds: SQL[] = [];
  if (workType !== "pour" && filters.from) {
    fwConds.push(gte(formworkEntriesTable.date, filters.from));
  }
  if (workType !== "formwork" && filters.from) {
    pourConds.push(gte(pourEntriesTable.date, filters.from));
  }
  if (workType !== "pour" && filters.to) {
    fwConds.push(lte(formworkEntriesTable.date, filters.to));
  }
  if (workType !== "formwork" && filters.to) {
    pourConds.push(lte(pourEntriesTable.date, filters.to));
  }
  if (workType !== "pour" && filters.projectId) {
    fwConds.push(eq(formworkEntriesTable.projectId, filters.projectId));
  }
  if (workType !== "formwork" && filters.projectId) {
    pourConds.push(eq(pourEntriesTable.projectId, filters.projectId));
  }
  if (filters.userId) {
    if (workType !== "pour") {
      fwConds.push(eq(formworkEntriesTable.createdBy, filters.userId));
    }
    if (workType !== "formwork" && !filters.sharePourEntries) {
      pourConds.push(eq(pourEntriesTable.createdBy, filters.userId));
    }
  }
  const fwRows = workType === "pour"
    ? []
    : await db
        .select()
        .from(formworkEntriesTable)
        .where(fwConds.length ? and(...fwConds) : undefined)
        .orderBy(desc(formworkEntriesTable.date));
  const pourRows = workType === "formwork"
    ? []
    : await db
        .select()
        .from(pourEntriesTable)
        .where(pourConds.length ? and(...pourConds) : undefined)
        .orderBy(desc(pourEntriesTable.date));
  const pourWorkersByEntry = await loadPourEntryWorkers(pourRows.map((entry) => entry.id));

  const payConds: SQL[] = [];
  if (filters.from) payConds.push(gte(paymentsTable.date, filters.from));
  if (filters.to) payConds.push(lte(paymentsTable.date, filters.to));
  if (filters.userId) payConds.push(eq(paymentsTable.payeeUserId, filters.userId));
  const payRows = filters.userId
    ? await db
        .select()
        .from(paymentsTable)
        .where(and(...payConds))
        .orderBy(desc(paymentsTable.date))
    : [];

  // Only submitted work counts toward totals; drafts still appear in the lists.
  const totalFormwork = fwRows
    .filter((e) => e.status === "submitted")
    .reduce((s, e) => s + Number(e.days) * Number(e.dailyWage) + Number(e.extraAmount), 0);
  const totalPours = pourRows
    .filter((e) => e.status === "submitted")
    .reduce((s, e) => s + Number(e.cost), 0);
  const totalEntries = totalFormwork + totalPours;
  const totalPaid = payRows.reduce((s, p) => s + Number(p.amount), 0);

  // Costs created by this supervisor (supervisor expenses)
  const costConds: SQL[] = [];
  if (filters.from) costConds.push(gte(costsTable.date, filters.from));
  if (filters.to) costConds.push(lte(costsTable.date, filters.to));
  if (filters.projectId) costConds.push(eq(costsTable.projectId, filters.projectId));
  if (filters.userId) costConds.push(eq(costsTable.createdBy, filters.userId));
  const costRows = filters.userId && workType !== "pour"
    ? await db
        .select()
        .from(costsTable)
        .where(costConds.length ? and(...costConds) : undefined)
        .orderBy(desc(costsTable.date))
    : [];
  const supervisorCosts = workType === "pour"
    ? []
    : costRows.filter((cost) => !isTransferredWorkCost(cost));

  // Supervisor expenses are part of their total work
  const totalCosts = supervisorCosts.reduce((s, c) => s + signedCostAmount(c), 0);
  const totalWork = totalEntries + totalCosts;

  const workerMap = new Map<number, { totalDays: number; totalAmount: number }>();
  for (const e of fwRows) {
    const w = workerMap.get(e.craftsmanId) ?? { totalDays: 0, totalAmount: 0 };
    w.totalDays += Number(e.days);
    w.totalAmount += Number(e.days) * Number(e.dailyWage) + Number(e.extraAmount);
    workerMap.set(e.craftsmanId, w);
  }
  const workerTotals = [...workerMap.entries()].map(([craftsmanId, w]) => ({
    craftsmanId,
    craftsmanName: n.craftsmen.get(craftsmanId) ?? "",
    totalDays: w.totalDays,
    totalAmount: w.totalAmount,
  }));

  return {
    totalWork,
    totalEntries,
    totalCosts,
    totalPaid,
    remaining: totalWork - totalPaid,
    payments: payRows.map((p) => toApiPayment(p, n)),
    formworkEntries: fwRows.map((e) => toApiFormwork(e, n)),
    pourEntries: pourRows.map((e) => toApiPour(e, n, pourWorkersByEntry.get(e.id) ?? [])),
    costs: supervisorCosts.map((c) => toApiCost(c, n)),
    workerTotals,
  };
}

export async function buildAccountantReport(
  filters: ReportFilters,
  names?: Names,
): Promise<Record<string, unknown>> {
  const n = names ?? (await lookupNames());
  const budConds: SQL[] = [];
  const accountantPaymentConds: SQL[] = [];
  const payConds: SQL[] = [];
  const costConds: SQL[] = [];
  const supplierPaymentConds: SQL[] = [];
  const employeePaymentConds: SQL[] = [];
  if (filters.from) {
    budConds.push(gte(budgetsTable.date, filters.from));
    accountantPaymentConds.push(gte(accountantPaymentsTable.date, filters.from));
    payConds.push(gte(paymentsTable.date, filters.from));
    costConds.push(gte(costsTable.date, filters.from));
    supplierPaymentConds.push(gte(supplierPaymentsTable.date, filters.from));
    employeePaymentConds.push(gte(employeePaymentsTable.date, filters.from));
  }
  if (filters.to) {
    budConds.push(lte(budgetsTable.date, filters.to));
    accountantPaymentConds.push(lte(accountantPaymentsTable.date, filters.to));
    payConds.push(lte(paymentsTable.date, filters.to));
    costConds.push(lte(costsTable.date, filters.to));
    supplierPaymentConds.push(lte(supplierPaymentsTable.date, filters.to));
    employeePaymentConds.push(lte(employeePaymentsTable.date, filters.to));
  }
  if (filters.userId) {
    payConds.push(eq(paymentsTable.createdBy, filters.userId));
    costConds.push(eq(costsTable.createdBy, filters.userId));
    supplierPaymentConds.push(eq(supplierPaymentsTable.createdBy, filters.userId));
    employeePaymentConds.push(eq(employeePaymentsTable.createdBy, filters.userId));
    // Budgets assigned to this accountant, plus unassigned ones.
    budConds.push(
      or(eq(budgetsTable.accountantId, filters.userId), isNull(budgetsTable.accountantId))!,
    );
    accountantPaymentConds.push(eq(accountantPaymentsTable.accountantId, filters.userId));
  }
  const budgets = await db
    .select()
    .from(budgetsTable)
    .where(budConds.length ? and(...budConds) : undefined)
    .orderBy(desc(budgetsTable.date));
  const payments = await db
    .select()
    .from(paymentsTable)
    .where(payConds.length ? and(...payConds) : undefined)
    .orderBy(desc(paymentsTable.date));
  const accountantPayments = await db
    .select()
    .from(accountantPaymentsTable)
    .where(accountantPaymentConds.length ? and(...accountantPaymentConds) : undefined)
    .orderBy(desc(accountantPaymentsTable.date));
  const costs = await db
    .select()
    .from(costsTable)
    .where(costConds.length ? and(...costConds) : undefined)
    .orderBy(desc(costsTable.date));
  const supplierPayments = await db
    .select()
    .from(supplierPaymentsTable)
    .where(supplierPaymentConds.length ? and(...supplierPaymentConds) : undefined)
    .orderBy(desc(supplierPaymentsTable.date), desc(supplierPaymentsTable.createdAt));
  const employeePayments = await db
    .select({ payment: employeePaymentsTable, employee: employeesTable })
    .from(employeePaymentsTable)
    .innerJoin(employeesTable, eq(employeePaymentsTable.employeeId, employeesTable.id))
    .where(employeePaymentConds.length ? and(...employeePaymentConds) : undefined)
    .orderBy(desc(employeePaymentsTable.date), desc(employeePaymentsTable.createdAt));
  const supplierRows = await db.select({ id: suppliersTable.id, name: suppliersTable.name }).from(suppliersTable);
  const supplierNames = new Map(supplierRows.map((supplier) => [supplier.id, supplier.name]));

  const totalReceived =
    budgets.reduce((s, b) => s + Number(b.amount), 0) +
    accountantPayments.reduce((s, payment) => s + Number(payment.amount), 0);
  const accountCosts = filters.userId
    ? costs.filter((cost) => cost.affectsAccountBalance)
    : costs;
  const accountPayments = filters.userId
    ? payments.filter((payment) => payment.affectsAccountBalance)
    : payments;
  const accountSupplierPayments = filters.userId
    ? supplierPayments.filter((payment) => payment.affectsAccountBalance)
    : supplierPayments;
  const totalSpent =
    accountPayments.reduce((s, p) => s + Number(p.amount), 0) +
    accountCosts.reduce((s, c) => s + signedCostAmount(c), 0) +
    accountSupplierPayments.reduce((s, payment) => s + Number(payment.amount), 0) +
    employeePayments.reduce((s, { payment }) => s + Number(payment.amount), 0);

  return {
    totalReceived,
    totalSpent,
    remaining: totalReceived - totalSpent,
    budgets: budgets.map((b) => toApiBudget(b, n)),
    accountantPayments: accountantPayments.map((payment) => toApiAccountantPayment(payment, n)),
    payments: payments.map((p) => toApiPayment(p, n)),
    costs: costs.map((c) => toApiCost(c, n)),
    supplierPayments: supplierPayments.map((payment) =>
      toApiSupplierPayment(payment, n, supplierNames.get(payment.supplierId) ?? ""),
    ),
    employeePayments: employeePayments.map(({ payment, employee }) =>
      toApiEmployeePayment(payment, employee, n.users),
    ),
  };
}

export async function buildCraftsmanReport(
  craftsmanId: number,
  filters: ReportFilters,
  names?: Names,
): Promise<Record<string, unknown> | null> {
  const n = names ?? (await lookupNames());
  const [craftsman] = await db
    .select()
    .from(craftsmenTable)
    .where(eq(craftsmenTable.id, craftsmanId));
  if (!craftsman) return null;

  const fwConds: SQL[] = [eq(formworkEntriesTable.craftsmanId, craftsmanId)];
  const payConds: SQL[] = [eq(paymentsTable.craftsmanId, craftsmanId)];
  const costConds: SQL[] = [
    or(
      eq(costsTable.craftsmanId, craftsmanId),
      and(isNull(costsTable.craftsmanId), eq(costsTable.category, "other_craftsman")),
    )!,
  ];
  if (filters.from) {
    fwConds.push(gte(formworkEntriesTable.date, filters.from));
    payConds.push(gte(paymentsTable.date, filters.from));
    costConds.push(gte(costsTable.date, filters.from));
  }
  if (filters.to) {
    fwConds.push(lte(formworkEntriesTable.date, filters.to));
    payConds.push(lte(paymentsTable.date, filters.to));
    costConds.push(lte(costsTable.date, filters.to));
  }
  const [fwRows, payments, costCandidates] = await Promise.all([
    db.select().from(formworkEntriesTable).where(and(...fwConds)),
    db.select().from(paymentsTable).where(and(...payConds)).orderBy(desc(paymentsTable.date)),
    db.select().from(costsTable).where(and(...costConds)).orderBy(desc(costsTable.date)),
  ]);
  const costs = costCandidates.filter((cost) => resolveCostCraftsmanId(cost, n) === craftsmanId);

  const totalEarned =
    fwRows
      .filter((e) => e.status === "submitted")
      .reduce((s, e) => s + Number(e.days) * Number(e.dailyWage) + Number(e.extraAmount), 0) +
    costs
      .filter((cost) => !isTransferredWorkCost(cost))
      .reduce((s, c) => s + signedCostAmount(c), 0);
  const totalPaid = payments.reduce((s, p) => s + Number(p.amount), 0);

  return {
    craftsman: {
      id: craftsman.id,
      name: craftsman.name,
      category: craftsman.category,
      phone: craftsman.phone,
      defaultDailyWage: craftsman.defaultDailyWage == null ? null : Number(craftsman.defaultDailyWage),
      active: craftsman.active,
      createdAt: craftsman.createdAt.toISOString(),
    },
    totalEarned,
    totalPaid,
    remaining: totalEarned - totalPaid,
    payments: payments.map((p) => toApiPayment(p, n)),
    costs: costs.filter((cost) => !isTransferredWorkCost(cost)).map((c) => toApiCost(c, n)),
  };
}
