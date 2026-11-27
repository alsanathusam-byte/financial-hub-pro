import { randomUUID } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { Router, type IRouter, type Response } from "express";
import { and, count, sum, eq, desc, gte, lte, ne, notInArray, or, inArray } from "drizzle-orm";
import {
  db,
  costsTable,
  logsTable,
  paymentsTable,
  supplierPaymentsTable,
  suppliersTable,
  projectsTable,
  formworkEntriesTable,
  pourEntriesTable,
  usersTable,
} from "@workspace/db";
import { ExportReportBody } from "@workspace/api-zod";
import { requireAuth, requireRole, getUserProjectIds, type AuthedRequest } from "../lib/auth";
import {
  buildAccountantReport,
  buildCraftsmanReport,
  buildSupervisorReport,
  type ReportFilters,
} from "../lib/reports";
import { buildEmployeeSalaryReport as buildMonthlyEmployeeSalaryReport } from "../lib/employee-salary-report";
import { buildPdf, buildXlsx, type ReportTable, type ReportTableSection } from "../lib/exporters";
import { signExport, verifyExportSig } from "../lib/sign";
import { loadPourEntryWorkers, lookupNames, toApiFormwork, toApiPour } from "./entries";
import {
  signedCostAmount,
  toApiCost,
  toApiPayment,
  type ApiCostInvoiceGroup,
} from "./finance";
import { toApiPayment as toApiSupplierPayment } from "./suppliers";
import { projectExpenseTotals, projectTotals, toApiProject } from "./projects";
import { toApiLog } from "./logs";
import { getWarehouseMovements } from "./warehouse";

const router: IRouter = Router();
const EXPORT_DIR = path.join(os.tmpdir(), "aldoctor-exports");
fs.mkdirSync(EXPORT_DIR, { recursive: true });

function parseFilters(req: AuthedRequest): ReportFilters {
  return {
    from: typeof req.query["from"] === "string" ? req.query["from"] : undefined,
    to: typeof req.query["to"] === "string" ? req.query["to"] : undefined,
    projectId: req.query["projectId"] ? Number(req.query["projectId"]) : undefined,
    userId: req.query["userId"] ? Number(req.query["userId"]) : undefined,
    workType: req.query["workType"] === "formwork" || req.query["workType"] === "pour"
      ? req.query["workType"]
      : "all",
  };
}

router.get(
  "/reports/supervisor",
  requireAuth,
  requireRole("manager", "formwork_supervisor", "pour_supervisor"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const requestedWorkType = req.query["workType"];
    if (requestedWorkType !== undefined && !["all", "formwork", "pour"].includes(String(requestedWorkType))) {
      res.status(400).json({ message: "نوع الأعمال غير صالح" });
      return;
    }
    const filters = parseFilters(req);
    if (!filters.userId || req.user!.role !== "manager") filters.userId = req.user!.id;
    res.json(await buildSupervisorReport({
      ...filters,
      sharePourEntries: req.user!.role === "formwork_supervisor" || req.user!.role === "pour_supervisor",
    }));
  },
);

router.get(
  "/reports/accountant",
  requireAuth,
  requireRole("manager", "accountant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const filters = parseFilters(req);
    if (req.user!.role === "accountant") filters.userId = req.user!.id;
    res.json(await buildAccountantReport(filters));
  },
);

router.get(
  "/reports/craftsman/:id",
  requireAuth,
  requireRole("manager", "accountant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(String(req.params["id"]), 10);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "معرف غير صالح" });
      return;
    }
    const report = await buildCraftsmanReport(id, parseFilters(req));
    if (!report) {
      res.status(404).json({ message: "الصنايعي غير موجود" });
      return;
    }
    res.json(report);
  },
);

router.get(
  "/reports/dashboard",
  requireAuth,
  requireRole("manager"),
  async (_req: AuthedRequest, res: Response): Promise<void> => {
    const [activeProjects] = await db
      .select({ n: count() })
      .from(projectsTable)
      .where(eq(projectsTable.status, "active"));
    const totals = await projectTotals();
    const totalCosts = [...totals.values()].reduce((s, v) => s + v, 0);
    const [pay] = await db.select({ total: sum(paymentsTable.amount) }).from(paymentsTable);
    const recentLogs = await db.select().from(logsTable).orderBy(desc(logsTable.createdAt)).limit(10);
    const names = await lookupNames();
    res.json({
      activeProjects: activeProjects?.n ?? 0,
      totalCosts,
      totalPayments: Number(pay?.total ?? 0),
      recentLogs: recentLogs.map((l) => toApiLog(l, names)),
    });
  },
);

router.get(
  "/projects/:id/summary",
  requireAuth,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(String(req.params["id"]), 10);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "معرف غير صالح" });
      return;
    }
    // Full financial summary: manager, or the owner assigned to this project.
    if (req.user!.role === "owner") {
      const allowed = await getUserProjectIds(req.user!.id);
      if (!allowed.includes(id)) {
        res.status(403).json({ message: "لا تملك صلاحية لعرض هذا المشروع" });
        return;
      }
    } else if (req.user!.role !== "manager") {
      res.status(403).json({ message: "لا تملك صلاحية لعرض ملخص المشروع" });
      return;
    }
    const [project] = await db.select().from(projectsTable).where(eq(projectsTable.id, id));
    if (!project) {
      res.status(404).json({ message: "المشروع غير موجود" });
      return;
    }
    const isOwner = req.user!.role === "owner";
    const names = await lookupNames();
    const from = typeof req.query["from"] === "string" ? req.query["from"] : undefined;
    const to = typeof req.query["to"] === "string" ? req.query["to"] : undefined;
    const costConds = [eq(costsTable.projectId, id)];
    const fwConds = [eq(formworkEntriesTable.projectId, id)];
    const pourConds = [eq(pourEntriesTable.projectId, id)];
    const payConds = [eq(paymentsTable.projectId, id)];
    if (from) {
      costConds.push(gte(costsTable.date, from));
      fwConds.push(gte(formworkEntriesTable.date, from));
      pourConds.push(gte(pourEntriesTable.date, from));
      payConds.push(gte(paymentsTable.date, from));
    }
    if (to) {
      costConds.push(lte(costsTable.date, to));
      fwConds.push(lte(formworkEntriesTable.date, to));
      pourConds.push(lte(pourEntriesTable.date, to));
      payConds.push(lte(paymentsTable.date, to));
    }
    if (isOwner) {
      const formworkSupervisors = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.role, "formwork_supervisor"));
      const formworkSupervisorIds = formworkSupervisors.map((user) => user.id);
      costConds.push(
        formworkSupervisorIds.length
          ? or(
              eq(costsTable.movedToCosts, true),
              and(
                ne(costsTable.category, "labor"),
                notInArray(costsTable.createdBy, formworkSupervisorIds),
              ),
            )!
          : or(eq(costsTable.movedToCosts, true), ne(costsTable.category, "labor"))!,
      );
    }
    const costs = await db.select().from(costsTable).where(and(...costConds)).orderBy(desc(costsTable.date));
    const fw = await db.select().from(formworkEntriesTable).where(and(...fwConds)).orderBy(desc(formworkEntriesTable.date));
    const pours = await db.select().from(pourEntriesTable).where(and(...pourConds)).orderBy(desc(pourEntriesTable.date));
    const pourWorkersByEntry = isOwner ? new Map() : await loadPourEntryWorkers(pours.map((entry) => entry.id));
    const payments = await db.select().from(paymentsTable).where(and(...payConds)).orderBy(desc(paymentsTable.date));
    const supplierPayments = isOwner
      ? []
      : await db
          .select()
          .from(supplierPaymentsTable)
          .where(eq(supplierPaymentsTable.projectId, id))
          .orderBy(desc(supplierPaymentsTable.date), desc(supplierPaymentsTable.id));
    const supplierRows = isOwner
      ? []
      : await db.select({ id: suppliersTable.id, name: suppliersTable.name }).from(suppliersTable);
    const supplierNames = new Map(supplierRows.map((supplier) => [supplier.id, supplier.name]));
    const totalMaterials = costs.reduce((s, c) => s + signedCostAmount(c), 0);
    const totalFormwork = fw.reduce(
      (s, e) => e.movedToCosts ? s : s + Number(e.days) * Number(e.dailyWage) + Number(e.extraAmount),
      0,
    );
    const totalPours = pours.reduce((s, e) => e.movedToCosts ? s : s + Number(e.cost), 0);
    const totalPayments = payments.reduce((s, p) => s + Number(p.amount), 0);
    const totals = isOwner ? await projectExpenseTotals() : await projectTotals();
    const ownerProfitMargin = isOwner ? Number(req.user!.profitMargin ?? 0) : 0;
    const ownerTotalWithMargin = totalMaterials + (totalMaterials * ownerProfitMargin) / 100;
    res.json({
      project: toApiProject(project, totals, ownerProfitMargin),
      totalCosts: isOwner ? totalMaterials : totalMaterials + totalFormwork + totalPours,
      totalFormwork: isOwner ? 0 : totalFormwork,
      totalPours: isOwner ? 0 : totalPours,
      totalMaterials,
      totalPayments: isOwner ? 0 : totalPayments,
      profitMargin: ownerProfitMargin,
      totalWithMargin: isOwner ? ownerTotalWithMargin : 0,
      costs: costs.map((c) => toApiCost(c, names)),
      formworkEntries: isOwner ? [] : fw.map((e) => toApiFormwork(e, names)),
      pourEntries: isOwner
        ? []
        : pours.map((e) => toApiPour(e, names, pourWorkersByEntry.get(e.id) ?? [])),
      payments: isOwner ? [] : payments.map((p) => toApiPayment(p, names)),
      supplierPayments: isOwner
        ? []
        : supplierPayments.map((payment) =>
            toApiSupplierPayment(payment, names, supplierNames.get(payment.supplierId) ?? ""),
          ),
    });
  },
);

// Keep exported amount cells numeric-looking and free of currency labels so
// Excel can display them as amounts and PDF tables stay compact.
const fmt = (n: number): string => n.toFixed(3);

const COST_EXPORT_HEADERS = [
  "اسم البند",
  "الكمية",
  "السعر الإفرادي",
  "المجموع",
];
const PROJECT_ACTIVITY_HEADERS = [
  "وصف البند",
  "الكمية",
  "السعر الإفرادي",
  "المجموع",
  "التاريخ",
];

function costExportRows(
  cost: typeof costsTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
  projectName?: string,
): (string | number)[][] {
  const apiCost = toApiCost(cost, names);
  const groups = Array.isArray(apiCost.invoiceGroups)
    ? apiCost.invoiceGroups as ApiCostInvoiceGroup[]
    : [];
  const sign = cost.isReturned ? -1 : 1;
  const context = projectName ? `${projectName} — ` : "";
  const description = `${context}${cost.description}`;
  const items = groups.flatMap((group) => group.items);

  if (!items.length) {
    return [[description, "", "", fmt(signedCostAmount(cost))]];
  }

  return items.map((item) => {
    const calculatedTotal = item.calculatedTotal
      ?? item.totalPrice
      ?? (item.quantity !== null && item.unitPrice !== null
        ? item.quantity * item.unitPrice
        : null);
    return [
      `${context}${item.itemName}`,
      item.quantity ?? "",
      item.unitPrice === null ? "" : fmt(item.unitPrice),
      calculatedTotal === null || !Number.isFinite(calculatedTotal)
        ? ""
        : fmt(sign * calculatedTotal),
    ];
  });
}

function appendCostRows(
  rows: (string | number)[][],
  costs: (typeof costsTable.$inferSelect)[],
  names: Awaited<ReturnType<typeof lookupNames>>,
  projectNames?: Map<number, string>,
): void {
  for (const cost of costs) {
    rows.push(...costExportRows(cost, names, projectNames?.get(cost.projectId)));
  }
}

router.post(
  "/reports/export",
  requireAuth,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = ExportReportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "بيانات غير صالحة" });
      return;
    }
    const d = parsed.data;
    const role = req.user!.role;
    const allowed: Record<string, string[]> = {
      supervisor: ["manager", "formwork_supervisor", "pour_supervisor"],
      accountant: ["manager", "accountant"],
      employee_salary: ["manager", "accountant"],
      craftsman: ["manager", "accountant"],
      project: ["manager", "owner"],
      project_costs: ["manager", "owner"],
      owner_costs: ["owner"],
      logs: ["manager"],
      warehouse_receipts: ["manager", "warehouse_keeper"],
      warehouse_issues: ["manager", "warehouse_keeper"],
    };
    if (!allowed[d.reportType]?.includes(role)) {
      res.status(403).json({ message: "لا تملك صلاحية لهذا التقرير" });
      return;
    }
    if ((d.reportType === "project" || d.reportType === "project_costs") && role === "owner") {
      const ownerProjects = await getUserProjectIds(req.user!.id);
      if (!d.projectId || !ownerProjects.includes(d.projectId)) {
        res.status(403).json({ message: "لا تملك صلاحية لهذا المشروع" });
        return;
      }
    }
    const filters: ReportFilters = {};
    if (d.from !== undefined) filters.from = d.from;
    if (d.to !== undefined) filters.to = d.to;
    if (d.projectId !== undefined) filters.projectId = d.projectId;
    if (d.userId !== undefined) filters.userId = d.userId;
    if (d.workType !== undefined) filters.workType = d.workType;
    const names = await lookupNames();
    const tables: ReportTable[] = [];
    const range = [d.from, d.to].filter(Boolean).join(" - ");

    if (d.reportType === "warehouse_receipts" || d.reportType === "warehouse_issues") {
      const type = d.reportType === "warehouse_receipts" ? "receipt" : "issue";
      const search = (d.materialSearch ?? "").trim().toLocaleLowerCase();
      const { movements } = await getWarehouseMovements(db);
      const rows = movements.filter((movement) =>
        movement.type === type
        && (!d.from || movement.date >= d.from)
        && (!d.to || movement.date <= d.to)
        && (type === "receipt" || !d.projectId || movement.projectId === d.projectId)
      ).flatMap((movement) => movement.items
        .filter((item) => !search || item.itemName.toLocaleLowerCase().includes(search))
        .map((item) => [
          movement.date,
          type === "issue" ? movement.projectName ?? "" : movement.supplierName ?? "",
          item.itemName, item.quantity, item.unitPrice, item.totalAmount,
        ]));
      tables.push({
        title: type === "receipt" ? "مدخلات المستودع" : "مخرجات المستودع",
        headers: ["التاريخ", type === "issue" ? "المشروع" : "المورد", "الصنف", "الكمية", "السعر الإفرادي", "المجموع"],
        numericColumns: [3, 4, 5],
        rows,
        summary: [["الإجمالي", fmt(rows.reduce((total, row) => total + Number(row[5]), 0))]],
      });
    } else if (d.reportType === "supervisor") {
      if (!filters.userId || req.user!.role !== "manager") filters.userId = req.user!.id;
      const r = (await buildSupervisorReport({
        ...filters,
        sharePourEntries: role !== "manager",
      }, names)) as {
        formworkEntries: Record<string, unknown>[];
        pourEntries: Record<string, unknown>[];
        totalWork: number;
        totalPaid: number;
        remaining: number;
      };
      tables.push({
        title: `تقرير الطوبار ${range}`,
        headers: ["التاريخ", "المشروع", "الصنايعي", "اليوميات", "اليومية", "إضافي", "المجموع"],
        numericColumns: [3, 4, 5, 6],
        rows: r.formworkEntries.map((e) => [
          String(e["date"]),
          String(e["projectName"]),
          String(e["craftsmanName"]),
          Number(e["days"]),
          fmt(Number(e["dailyWage"])),
          fmt(Number(e["extraAmount"])),
          fmt(Number(e["days"]) * Number(e["dailyWage"]) + Number(e["extraAmount"])),
        ]),
        summary: [
          ["إجمالي الأعمال", fmt(r.totalWork)],
          ["المدفوع", fmt(r.totalPaid)],
          ["المتبقي", fmt(r.remaining)],
        ],
      });
      if (r.pourEntries.length) {
        tables.push({
          title: `أعمال الصب ${range}`,
          headers: ["التاريخ", "المشروع", "الأيام", "العمال", "الوصف", "التكلفة"],
          numericColumns: [2, 3, 5],
          rows: r.pourEntries.map((e) => [
            String(e["date"]),
            String(e["projectName"]),
            Number(e["numDays"]),
            Number(e["numWorkers"]),
            String(e["description"]),
            fmt(Number(e["cost"])),
          ]),
        });
      }
    } else if (d.reportType === "accountant") {
      if (req.user!.role === "accountant") filters.userId = req.user!.id;
      const r = (await buildAccountantReport(filters, names)) as {
        budgets: Record<string, unknown>[];
        accountantPayments: Record<string, unknown>[];
        payments: Record<string, unknown>[];
        costs: Record<string, unknown>[];
        supplierPayments: Record<string, unknown>[];
        employeePayments: Record<string, unknown>[];
        totalReceived: number;
        totalSpent: number;
        remaining: number;
      };
      tables.push({
        title: `تقرير المحاسب ${range}`,
        headers: ["التاريخ", "النوع", "الجهة", "الوصف", "المبلغ"],
        numericColumns: [4],
        rows: [
          ...r.budgets.map((b) => [
            String(b["date"]),
            "ميزانية مستلمة",
            String(b["createdByName"]),
            String(b["notes"] ?? ""),
            fmt(Number(b["amount"])),
          ]),
          ...r.accountantPayments.map((payment) => [
            String(payment["date"]),
            payment["source"] === "manager_payment" ? "دفعة من المدير" : "دفعة مسجلة من المحاسب",
            String(payment["createdByName"]),
            String(payment["notes"] ?? ""),
            fmt(Number(payment["amount"])),
          ]),
          ...r.payments.map((p) => [
            String(p["date"]),
            "دفعة",
            String(p["craftsmanName"] ?? p["payeeUserName"] ?? ""),
            String(p["notes"] ?? ""),
            fmt(Number(p["amount"])),
          ]),
          ...r.supplierPayments.map((payment) => [
            String(payment["date"]),
            "دفعة مورد",
            String(payment["supplierName"] ?? ""),
            String(payment["notes"] ?? ""),
            fmt(Number(payment["amount"])),
          ]),
          ...r.employeePayments.map((payment) => [
            String(payment["date"]),
            `راتب موظف — ${String(payment["month"] ?? "")}`,
            String(payment["employeeName"] ?? ""),
            String(payment["notes"] ?? ""),
            fmt(Number(payment["amount"])),
          ]),
          ...r.costs.map((c) => [
            String(c["date"]),
            c["isReturned"]
              ? "مرتجع مواد/فاتورة"
              : c["affectsAccountBalance"] === false
                ? "مصروف مشروع — لا يخصم من رصيد المحاسب"
                : "مواد",
            String(c["projectName"]),
            String(c["description"]),
            fmt(c["isReturned"] ? -Number(c["amount"]) : Number(c["amount"])),
          ]),
        ],
        summary: [
          ["المستلم", fmt(r.totalReceived)],
          ["المصروف", fmt(r.totalSpent)],
          ["المتبقي", fmt(r.remaining)],
        ],
      });
    } else if (d.reportType === "employee_salary") {
      if (!d.month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.month)) {
        res.status(400).json({ message: "الشهر مطلوب بصيغة YYYY-MM" });
        return;
      }
      const salaryRows = await buildMonthlyEmployeeSalaryReport(d.month, role === "manager");
      const totalSalary = salaryRows.reduce((total, row) => total + row.monthlySalary, 0);
      const totalPaid = salaryRows.reduce((total, row) => total + row.totalPaid, 0);
      const totalRemaining = salaryRows.reduce((total, row) => total + row.remaining, 0);
      const totalPayments = salaryRows.reduce((total, row) => total + row.paymentCount, 0);
      tables.push({
        title: `ملخص رواتب الموظفين لشهر ${d.month}`,
        headers: ["الموظف", "الحالة", "الراتب الشهري", "المدفوع", "المتبقي", "عدد الدفعات"],
        numericColumns: [2, 3, 4, 5],
        numericFormat: "0.000",
        rows: salaryRows.map((row) => [
          row.employee.name,
          row.employee.active ? "نشط" : "غير نشط",
          fmt(row.monthlySalary),
          fmt(row.totalPaid),
          fmt(row.remaining),
          row.paymentCount,
        ]),
        summary: [
          ["إجمالي الرواتب الشهرية", fmt(totalSalary)],
          ["إجمالي المدفوع", fmt(totalPaid)],
          ["إجمالي المتبقي", fmt(totalRemaining)],
        ],
      });
      tables.push({
        title: `تفاصيل دفعات الرواتب لشهر ${d.month}`,
        headers: ["تاريخ الدفع", "الموظف", "المبلغ", "ملاحظات", "سجلها"],
        numericColumns: [2],
        numericFormat: "0.000",
        rows: salaryRows.flatMap((row) => row.payments.map((payment) => [
          payment.date,
          row.employee.name,
          fmt(payment.amount),
          payment.notes ?? "",
          payment.createdByName,
        ])),
      });
    } else if (d.reportType === "craftsman" && d.craftsmanId) {
      const r = (await buildCraftsmanReport(d.craftsmanId, filters, names)) as {
        craftsman: { name: string };
        payments: Record<string, unknown>[];
        totalEarned: number;
        totalPaid: number;
        remaining: number;
      } | null;
      if (!r) {
        res.status(404).json({ message: "الصنايعي غير موجود" });
        return;
      }
      tables.push({
        title: `كشف حساب: ${r.craftsman.name} ${range}`,
        headers: ["التاريخ", "المشروع", "ملاحظات", "المبلغ"],
        numericColumns: [3],
        rows: r.payments.map((p) => [
          String(p["date"]),
          String(p["projectName"] ?? ""),
          String(p["notes"] ?? ""),
          fmt(Number(p["amount"])),
        ]),
        summary: [
          ["المستحق", fmt(r.totalEarned)],
          ["المدفوع", fmt(r.totalPaid)],
          ["المتبقي", fmt(r.remaining)],
        ],
      });
    } else if (role === "owner" && ["owner_costs", "project", "project_costs"].includes(d.reportType)) {
      const assignedProjectIds = await getUserProjectIds(req.user!.id);
      const ownerProjectIds = d.projectId
        ? assignedProjectIds.filter((id) => id === d.projectId)
        : assignedProjectIds;
      const projectRows = ownerProjectIds.length
        ? await db
            .select({ id: projectsTable.id, name: projectsTable.name })
            .from(projectsTable)
            .where(inArray(projectsTable.id, ownerProjectIds))
        : [];
      const projectNames = new Map(projectRows.map((project) => [project.id, project.name]));
      const formworkSupervisors = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.role, "formwork_supervisor"));
      const formworkSupervisorIds = formworkSupervisors.map((user) => user.id);
      const costs = ownerProjectIds.length
        ? await db
            .select()
            .from(costsTable)
            .where(and(
              inArray(costsTable.projectId, ownerProjectIds),
              d.from ? gte(costsTable.date, d.from) : undefined,
              d.to ? lte(costsTable.date, d.to) : undefined,
              formworkSupervisorIds.length
                ? or(
                    eq(costsTable.movedToCosts, true),
                    and(
                      ne(costsTable.category, "labor"),
                      notInArray(costsTable.createdBy, formworkSupervisorIds),
                    ),
                  )!
                : or(eq(costsTable.movedToCosts, true), ne(costsTable.category, "labor"))!,
            ))
            .orderBy(desc(costsTable.date), desc(costsTable.id))
        : [];
      const total = costs.reduce((sum, cost) => sum + signedCostAmount(cost), 0);
      const profitMargin = Number(req.user!.profitMargin ?? 0);
      const totalWithMargin = total + (total * profitMargin) / 100;
      const rows: (string | number)[][] = [];
      appendCostRows(rows, costs, names, projectNames);
      tables.push({
        title: "مصاريف وفواتير المالك",
        headers: COST_EXPORT_HEADERS,
        numericColumns: [1, 2, 3],
        rows,
        summary: [
          ["إجمالي المصاريف والفواتير", fmt(total)],
          ["نسبة المرابحة", `${profitMargin}%`],
          ["الإجمالي بعد المرابحة", fmt(totalWithMargin)],
        ],
      });
    } else if (d.reportType === "project_costs" && d.projectId) {
      const [project] = await db.select().from(projectsTable).where(eq(projectsTable.id, d.projectId));
      if (!project) {
        res.status(404).json({ message: "المشروع غير موجود" });
        return;
      }
      const costs = await db
        .select()
        .from(costsTable)
        .where(eq(costsTable.projectId, d.projectId))
        .orderBy(desc(costsTable.date), desc(costsTable.id));
      const total = costs.reduce((sum, cost) => sum + signedCostAmount(cost), 0);
      const rows: (string | number)[][] = [];
      appendCostRows(rows, costs, names);
      tables.push({
        title: `مصاريف وفواتير مشروع: ${project.name}`,
        headers: COST_EXPORT_HEADERS,
        numericColumns: [1, 2, 3],
        rows,
        summary: [["إجمالي المصاريف والفواتير", fmt(total)]],
      });
    } else if (d.reportType === "project" && d.projectId) {
      const [project] = await db.select().from(projectsTable).where(eq(projectsTable.id, d.projectId));
      if (!project) {
        res.status(404).json({ message: "المشروع غير موجود" });
        return;
      }
      const costs = await db.select().from(costsTable).where(eq(costsTable.projectId, d.projectId));
      const fw = await db.select().from(formworkEntriesTable).where(eq(formworkEntriesTable.projectId, d.projectId));
      const pours = await db.select().from(pourEntriesTable).where(eq(pourEntriesTable.projectId, d.projectId));
      const [supplierPayments, suppliers] = await Promise.all([
        db
          .select()
          .from(supplierPaymentsTable)
          .where(eq(supplierPaymentsTable.projectId, d.projectId))
          .orderBy(desc(supplierPaymentsTable.date), desc(supplierPaymentsTable.id)),
        db.select({ id: suppliersTable.id, name: suppliersTable.name }).from(suppliersTable),
      ]);
      const supplierNames = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
      const totalMaterials = costs.reduce((s, c) => s + signedCostAmount(c), 0);
      const totalFormwork = fw.reduce(
        (s, e) => e.movedToCosts ? s : s + Number(e.days) * Number(e.dailyWage) + Number(e.extraAmount),
        0,
      );
      const totalPours = pours.reduce((s, e) => e.movedToCosts ? s : s + Number(e.cost), 0);
      const totalSupplierPayments = supplierPayments.reduce((s, payment) => s + Number(payment.amount), 0);
      const costRows: (string | number)[][] = [];
      appendCostRows(costRows, costs, names);
      const activitySections: ReportTableSection[] = [];
      const formworkRows = fw.filter((entry) => !entry.movedToCosts).map((entry) => {
        const days = Number(entry.days);
        const dailyWage = Number(entry.dailyWage);
        const extraAmount = Number(entry.extraAmount);
        const description = [
          names.craftsmen.get(entry.craftsmanId) ?? "",
          extraAmount > 0 ? `إضافي: ${fmt(extraAmount)}` : "",
        ].filter(Boolean).join(" — ");
        return [
          description,
          days,
          fmt(dailyWage),
          fmt(days * dailyWage + extraAmount),
          String(entry.date),
        ];
      });
      if (formworkRows.length) {
        activitySections.push({
          title: "أعمال الطوبار",
          rows: formworkRows,
          summary: [["إجمالي الطوبار", fmt(totalFormwork)]],
        });
      }
      const pourRows = pours.filter((entry) => !entry.movedToCosts).map((entry) => [
        entry.description,
        "",
        "",
        fmt(Number(entry.cost)),
        String(entry.date),
      ]);
      if (pourRows.length) {
        activitySections.push({
          title: "أعمال الصب",
          rows: pourRows,
          summary: [["إجمالي الصب", fmt(totalPours)]],
        });
      }
      tables.push({
        title: `مصاريف وفواتير مشروع: ${project.name}`,
        headers: COST_EXPORT_HEADERS,
        numericColumns: [1, 2, 3],
        rows: costRows,
        summary: [
          ["المواد والفواتير", fmt(totalMaterials)],
          ["الطوبار", fmt(totalFormwork)],
          ["الصب", fmt(totalPours)],
          ["الإجمالي", fmt(totalMaterials + totalFormwork + totalPours)],
        ],
      });
      if (activitySections.length) {
        tables.push({
          title: `أعمال المشروع: ${project.name}`,
          headers: PROJECT_ACTIVITY_HEADERS,
          numericColumns: [1, 2, 3],
          rows: [],
          sections: activitySections,
        });
      }
      tables.push({
        title: `دفعات الموردين في مشروع: ${project.name}`,
        headers: ["اسم المورد", "التاريخ", "المبلغ", "ملاحظات"],
        numericColumns: [2],
        rows: supplierPayments.map((payment) => [
          supplierNames.get(payment.supplierId) ?? "",
          String(payment.date),
          fmt(Number(payment.amount)),
          String(payment.notes ?? ""),
        ]),
        summary: [["إجمالي دفعات الموردين", fmt(totalSupplierPayments)]],
      });
    } else if (d.reportType === "logs") {
      const logs = await db.select().from(logsTable).orderBy(desc(logsTable.createdAt)).limit(1000);
      tables.push({
        title: `سجل المدخلات ${range}`,
        headers: ["التاريخ", "المستخدم", "العملية", "الوصف"],
        rows: logs.map((l) => [
          l.createdAt.toISOString().slice(0, 16).replace("T", " "),
          names.users.get(l.userId) ?? "",
          l.action === "create" ? "إضافة" : l.action === "update" ? "تعديل" : "حذف",
          l.description,
        ]),
      });
    } else {
      res.status(400).json({ message: "نوع تقرير غير صالح" });
      return;
    }

    // Expire old export files (30 min) so download links are short-lived.
    for (const f of fs.readdirSync(EXPORT_DIR)) {
      try {
        const st = fs.statSync(path.join(EXPORT_DIR, f));
        if (Date.now() - st.mtimeMs > 30 * 60 * 1000) fs.unlinkSync(path.join(EXPORT_DIR, f));
      } catch {
        // ignore cleanup races
      }
    }
    const filename = `${d.reportType}-${Date.now()}.${d.format}`;
    const buffer = d.format === "xlsx" ? await buildXlsx(tables) : await buildPdf(tables);
    const fileId = `${randomUUID()}-${filename}`;
    fs.writeFileSync(path.join(EXPORT_DIR, fileId), buffer);
    const base = `${req.protocol}://${req.get("host")}`;
    const { sig, exp } = signExport(fileId, 30 * 60 * 1000);
    res.json({ url: `${base}/api/exports/${fileId}?sig=${sig}&exp=${exp}`, filename });
  },
);

router.get("/exports/:fileId", async (req, res): Promise<void> => {
  const fileId = String(req.params["fileId"]);
  if (fileId.includes("/") || fileId.includes("..")) {
    res.status(400).json({ message: "غير صالح" });
    return;
  }
  const sig = typeof req.query["sig"] === "string" ? req.query["sig"] : "";
  const exp = Number(req.query["exp"]);
  if (!verifyExportSig(fileId, sig, exp)) {
    res.status(403).json({ message: "انتهت صلاحية الرابط أو غير مصرح" });
    return;
  }
  const filePath = path.join(EXPORT_DIR, fileId);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ message: "الملف غير موجود أو انتهت صلاحيته" });
    return;
  }
  const downloadName = fileId.slice(37);
  res.download(filePath, downloadName);
});

export default router;
