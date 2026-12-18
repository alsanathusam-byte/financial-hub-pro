import { Router, type IRouter, type Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  costsTable,
  projectsTable,
  supplierPaymentsTable,
  supplierInvoiceSubmissionsTable,
  suppliersTable,
  usersTable,
} from "@workspace/db";
import {
  CreateSupplierBody,
  CreateSupplierPaymentBody,
  UpdateSupplierBody,
  UpdateSupplierPaymentBody,
} from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";
import { lookupNames } from "./entries";
import { signedCostAmount, toApiCost } from "./finance";
import { getSupplierInvoiceActionCounts } from "../lib/supplier-invoice-actions";

type SupplierTotals = {
  purchaseTotal: number;
  paidTotal: number;
};

function supplierBalance(totals: SupplierTotals): number {
  return totals.purchaseTotal - totals.paidTotal;
}

function toApiSupplier(
  supplier: typeof suppliersTable.$inferSelect,
  totals: SupplierTotals,
  invoiceCounts = { pendingInvoiceCount: 0, managerActionCount: 0 },
): Record<string, unknown> {
  return {
    id: supplier.id,
    name: supplier.name,
    phone: supplier.phone,
    email: supplier.email,
    notes: supplier.notes,
    active: supplier.active,
    purchaseTotal: totals.purchaseTotal,
    paidTotal: totals.paidTotal,
    balance: supplierBalance(totals),
    ...invoiceCounts,
    createdAt: supplier.createdAt.toISOString(),
    updatedAt: supplier.updatedAt.toISOString(),
  };
}

export function toApiPayment(
  payment: typeof supplierPaymentsTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
  supplierName: string,
): Record<string, unknown> {
  return {
    id: payment.id,
    supplierId: payment.supplierId,
    supplierName,
    projectId: payment.projectId,
    projectName: payment.projectId ? (names.projects.get(payment.projectId) ?? null) : null,
    date: payment.date,
    amount: Number(payment.amount),
    affectsAccountBalance: payment.affectsAccountBalance,
    notes: payment.notes,
    createdBy: payment.createdBy,
    createdByName: names.users.get(payment.createdBy) ?? "",
    createdAt: payment.createdAt.toISOString(),
  };
}

async function getSupplierTotals(supplierId: number, projectId?: number): Promise<SupplierTotals> {
  const costWhere = projectId === undefined
    ? eq(costsTable.supplierId, supplierId)
    : and(eq(costsTable.supplierId, supplierId), eq(costsTable.projectId, projectId));
  const paymentWhere = projectId === undefined
    ? eq(supplierPaymentsTable.supplierId, supplierId)
    : and(eq(supplierPaymentsTable.supplierId, supplierId), eq(supplierPaymentsTable.projectId, projectId));
  const [costs, payments] = await Promise.all([
    db.select({ amount: costsTable.amount, isReturned: costsTable.isReturned }).from(costsTable).where(costWhere),
    db.select({ amount: supplierPaymentsTable.amount }).from(supplierPaymentsTable).where(paymentWhere),
  ]);
  return {
    purchaseTotal: costs.reduce((sum, cost) => sum + signedCostAmount(cost), 0),
    paidTotal: payments.reduce((sum, payment) => sum + Number(payment.amount), 0),
  };
}

function parseProjectId(value: unknown): number | undefined | null {
  if (value === undefined || value === null || value === "") return undefined;
  const projectId = Number(value);
  return Number.isInteger(projectId) && projectId > 0 ? projectId : null;
}

async function projectExists(projectId: number): Promise<boolean> {
  const [project] = await db.select({ id: projectsTable.id }).from(projectsTable).where(eq(projectsTable.id, projectId));
  return Boolean(project);
}

async function findSupplier(id: number) {
  const [supplier] = await db.select().from(suppliersTable).where(eq(suppliersTable.id, id));
  return supplier;
}

const router: IRouter = Router();

// Reading the directory is needed by accountants when recording an invoice.
router.get(
  "/supplier-options",
  requireAuth,
  requireRole("manager", "site_engineer"),
  async (_req: AuthedRequest, res: Response): Promise<void> => {
    const rows = await db
      .select({
        id: suppliersTable.id,
        name: suppliersTable.name,
        phone: suppliersTable.phone,
        active: suppliersTable.active,
      })
      .from(suppliersTable)
      .where(eq(suppliersTable.active, true))
      .orderBy(suppliersTable.name);
    res.json(rows);
  },
);

router.use("/suppliers", requireAuth, requireRole("manager", "accountant", "formwork_supervisor"));
router.get("/suppliers", async (_req: AuthedRequest, res: Response): Promise<void> => {
  const rows = await db.select().from(suppliersTable).orderBy(suppliersTable.name);
  const pendingInvoices = await db.select().from(supplierInvoiceSubmissionsTable)
    .where(eq(supplierInvoiceSubmissionsTable.status, "pending"));
  const actionCounts = await getSupplierInvoiceActionCounts(pendingInvoices);
  const invoiceCounts = new Map<number, { pendingInvoiceCount: number; managerActionCount: number }>();
  for (const invoice of pendingInvoices) {
    const counts = invoiceCounts.get(invoice.supplierId) ?? { pendingInvoiceCount: 0, managerActionCount: 0 };
    counts.pendingInvoiceCount += 1;
    counts.managerActionCount += actionCounts.get(invoice.id)?.managerActionCount ?? 0;
    invoiceCounts.set(invoice.supplierId, counts);
  }
  const result = await Promise.all(rows.map(async (supplier) => toApiSupplier(
    supplier,
    await getSupplierTotals(supplier.id),
    invoiceCounts.get(supplier.id),
  )));
  res.json(result);
});

router.post("/suppliers", requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateSupplierBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ message: "اسم المورد مطلوب" });
    return;
  }
  const data = parsed.data;
  const [row] = await db.insert(suppliersTable).values({
    name: data.name.trim(),
    phone: data.phone?.trim() || null,
    email: data.email?.trim() || null,
    notes: data.notes?.trim() || null,
    active: true,
  }).returning();
  await addLog(req.user!.id, "create", "supplier", row!.id, `إضافة مورد: ${row!.name}`);
  res.status(201).json(toApiSupplier(row!, { purchaseTotal: 0, paidTotal: 0 }));
});

router.get("/suppliers/:id", requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const projectId = parseProjectId(req.query["projectId"]);
  if (projectId === null) {
    res.status(400).json({ message: "معرف المشروع غير صالح" });
    return;
  }
  if (projectId !== undefined && !await projectExists(projectId)) {
    res.status(404).json({ message: "المشروع غير موجود" });
    return;
  }
  const supplier = await findSupplier(id);
  if (!supplier) {
    res.status(404).json({ message: "المورد غير موجود" });
    return;
  }
  const costWhere = projectId === undefined
    ? eq(costsTable.supplierId, id)
    : and(eq(costsTable.supplierId, id), eq(costsTable.projectId, projectId));
  const paymentWhere = projectId === undefined
    ? eq(supplierPaymentsTable.supplierId, id)
    : and(eq(supplierPaymentsTable.supplierId, id), eq(supplierPaymentsTable.projectId, projectId));
  const invoiceWhere = projectId === undefined
    ? and(
        eq(supplierInvoiceSubmissionsTable.supplierId, id),
        eq(supplierInvoiceSubmissionsTable.status, "pending"),
      )
    : and(
        eq(supplierInvoiceSubmissionsTable.supplierId, id),
        eq(supplierInvoiceSubmissionsTable.projectId, projectId),
        eq(supplierInvoiceSubmissionsTable.status, "pending"),
      );
  const [costs, payments, pendingInvoices, names] = await Promise.all([
    db.select().from(costsTable).where(costWhere).orderBy(desc(costsTable.date), desc(costsTable.id)),
    db.select().from(supplierPaymentsTable).where(paymentWhere).orderBy(desc(supplierPaymentsTable.date), desc(supplierPaymentsTable.id)),
    db.select().from(supplierInvoiceSubmissionsTable).where(invoiceWhere)
      .orderBy(desc(supplierInvoiceSubmissionsTable.createdAt), desc(supplierInvoiceSubmissionsTable.id)),
    lookupNames(),
  ]);
  const totals = {
    purchaseTotal: costs.reduce((sum, cost) => sum + signedCostAmount(cost), 0),
    paidTotal: payments.reduce((sum, payment) => sum + Number(payment.amount), 0),
  };
  const actionCounts = await getSupplierInvoiceActionCounts(pendingInvoices);
  const managerActionCount = pendingInvoices.reduce(
    (sum, invoice) => sum + (actionCounts.get(invoice.id)?.managerActionCount ?? 0),
    0,
  );
  res.json({
    ...toApiSupplier(supplier, totals, {
      pendingInvoiceCount: pendingInvoices.length,
      managerActionCount,
    }),
    costs: costs.map((cost) => toApiCost(cost, names)),
    payments: payments.map((payment) => toApiPayment(payment, names, supplier.name)),
    pendingInvoices: pendingInvoices.map((invoice) => ({
      id: invoice.id,
      supplierId: invoice.supplierId,
      supplierName: supplier.name,
      projectId: invoice.projectId,
      projectName: names.projects.get(invoice.projectId) ?? "",
      date: invoice.date,
      description: invoice.description,
      amount: Number(invoice.amount),
      status: invoice.status,
      costId: invoice.costId ?? null,
      createdBy: invoice.createdBy,
      createdAt: invoice.createdAt.toISOString(),
      ...(actionCounts.get(invoice.id) ?? { managerActionCount: 0, supplierActionCount: 0 }),
    })),
  });
});

router.patch("/suppliers/:id", requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateSupplierBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success || (parsed.data.name !== undefined && !parsed.data.name.trim())) {
    res.status(400).json({ message: "بيانات المورد غير صالحة" });
    return;
  }
  const update: Record<string, unknown> = {};
  const data = parsed.data;
  if (data.name !== undefined) update["name"] = data.name.trim();
  if (data.phone !== undefined) update["phone"] = data.phone.trim() || null;
  if (data.email !== undefined) update["email"] = data.email.trim() || null;
  if (data.notes !== undefined) update["notes"] = data.notes.trim() || null;
  if (data.active !== undefined) update["active"] = data.active;
  update["updatedAt"] = new Date();
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx.update(suppliersTable).set(update)
      .where(eq(suppliersTable.id, id)).returning();
    if (updated && data.active === false) {
      await tx.update(usersTable).set({ active: false }).where(eq(usersTable.supplierId, id));
    }
    return updated;
  });
  if (!row) {
    res.status(404).json({ message: "المورد غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "supplier", id, `تعديل مورد: ${row.name}`);
  res.json(toApiSupplier(row, await getSupplierTotals(id)));
});

router.delete("/suppliers/:id", requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [linkedCost] = await db.select({ id: costsTable.id }).from(costsTable).where(eq(costsTable.supplierId, id)).limit(1);
  const [linkedPayment] = await db.select({ id: supplierPaymentsTable.id }).from(supplierPaymentsTable).where(eq(supplierPaymentsTable.supplierId, id)).limit(1);
  const [linkedSubmission] = await db.select({ id: supplierInvoiceSubmissionsTable.id })
    .from(supplierInvoiceSubmissionsTable).where(eq(supplierInvoiceSubmissionsTable.supplierId, id)).limit(1);
  const [linkedAccount] = await db.select({ id: usersTable.id }).from(usersTable)
    .where(eq(usersTable.supplierId, id)).limit(1);
  if (linkedCost || linkedPayment || linkedSubmission || linkedAccount) {
    res.status(409).json({ message: "لا يمكن حذف مورد لديه فواتير أو دفعات مرتبطة. عطّله بدلًا من حذفه." });
    return;
  }
  const [row] = await db.delete(suppliersTable).where(eq(suppliersTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "المورد غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "supplier", id, `حذف مورد: ${row.name}`);
  res.json({ ok: true });
});

router.get("/suppliers/:id/payments", requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  if (!await findSupplier(id)) {
    res.status(404).json({ message: "المورد غير موجود" });
    return;
  }
  const projectId = parseProjectId(req.query["projectId"]);
  if (projectId === null) {
    res.status(400).json({ message: "معرف المشروع غير صالح" });
    return;
  }
  if (projectId !== undefined && !await projectExists(projectId)) {
    res.status(404).json({ message: "المشروع غير موجود" });
    return;
  }
  const paymentWhere = projectId === undefined
    ? eq(supplierPaymentsTable.supplierId, id)
    : and(eq(supplierPaymentsTable.supplierId, id), eq(supplierPaymentsTable.projectId, projectId));
  const [rows, names] = await Promise.all([
    db.select().from(supplierPaymentsTable).where(paymentWhere).orderBy(desc(supplierPaymentsTable.date), desc(supplierPaymentsTable.id)),
    lookupNames(),
  ]);
  const supplier = await findSupplier(id);
  res.json(rows.map((payment) => toApiPayment(payment, names, supplier!.name)));
});

router.post("/suppliers/:id/payments", requireRole("manager", "accountant"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const supplierId = parseInt(String(req.params["id"]), 10);
  const parsed = CreateSupplierPaymentBody.safeParse(req.body);
  if (!Number.isInteger(supplierId) || !parsed.success || !Number.isFinite(parsed.data.amount) || parsed.data.amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.date)) {
    res.status(400).json({ message: "بيانات الدفعة غير صالحة" });
    return;
  }
  const supplier = await findSupplier(supplierId);
  if (!supplier) {
    res.status(404).json({ message: "المورد غير موجود" });
    return;
  }
  if (parsed.data.affectsAccountBalance === false && req.user!.role !== "accountant") {
    res.status(403).json({ message: "خيار عدم الخصم من رصيد المحاسب متاح للمحاسب فقط" });
    return;
  }
  if (req.user!.role === "accountant" && parsed.data.projectId != null) {
    res.status(400).json({ message: "لا يمكن للمحاسب ربط دفعة المورد بمشروع" });
    return;
  }
  if (parsed.data.projectId !== null && parsed.data.projectId !== undefined && !await projectExists(parsed.data.projectId)) {
    res.status(404).json({ message: "المشروع غير موجود" });
    return;
  }
  const [row] = await db.insert(supplierPaymentsTable).values({
    supplierId,
    projectId: parsed.data.projectId ?? null,
    date: parsed.data.date,
    amount: String(parsed.data.amount),
    affectsAccountBalance: parsed.data.affectsAccountBalance ?? true,
    notes: parsed.data.notes?.trim() || null,
    createdBy: req.user!.id,
  }).returning();
  await addLog(req.user!.id, "create", "supplier_payment", row!.id, `دفعة للمورد (${parsed.data.amount} د.أ)`);
  const names = await lookupNames();
  res.status(201).json(toApiPayment(row!, names, supplier!.name));
});

router.patch("/supplier-payments/:id", requireAuth, requireRole("manager", "accountant"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateSupplierPaymentBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success || (parsed.data.amount !== undefined && (!Number.isFinite(parsed.data.amount) || parsed.data.amount <= 0)) || (parsed.data.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.date))) {
    res.status(400).json({ message: "بيانات الدفعة غير صالحة" });
    return;
  }
  const update: Record<string, unknown> = {};
  const [existingPayment] = await db.select().from(supplierPaymentsTable).where(eq(supplierPaymentsTable.id, id));
  if (!existingPayment) {
    res.status(404).json({ message: "الدفعة غير موجودة" });
    return;
  }
  if (req.user!.role === "accountant" && existingPayment.createdBy !== req.user!.id) {
    res.status(403).json({ message: "يمكنك فقط تعديل دفعات الموردين التي سجلتها بنفسك" });
    return;
  }
  if (parsed.data.affectsAccountBalance !== undefined && req.user!.role !== "accountant") {
    res.status(403).json({ message: "يمكن للمحاسب فقط تعديل تأثير الدفعة على رصيده" });
    return;
  }
  if (parsed.data.projectId !== undefined) {
    if (req.user!.role === "accountant" && parsed.data.projectId !== null) {
      res.status(400).json({ message: "لا يمكن للمحاسب ربط دفعة المورد بمشروع" });
      return;
    }
    if (parsed.data.projectId !== null && !await projectExists(parsed.data.projectId)) {
      res.status(404).json({ message: "المشروع غير موجود" });
      return;
    }
    update["projectId"] = parsed.data.projectId;
  }
  if (parsed.data.date !== undefined) update["date"] = parsed.data.date;
  if (parsed.data.amount !== undefined) update["amount"] = String(parsed.data.amount);
  if (parsed.data.affectsAccountBalance !== undefined) update["affectsAccountBalance"] = parsed.data.affectsAccountBalance;
  if (parsed.data.notes !== undefined) update["notes"] = parsed.data.notes.trim() || null;
  const [row] = await db.update(supplierPaymentsTable).set(update).where(eq(supplierPaymentsTable.id, id)).returning();
  await addLog(req.user!.id, "update", "supplier_payment", id, `تعديل دفعة المورد (${Number(row.amount)} د.أ)`);
  const names = await lookupNames();
  const supplier = await findSupplier(row!.supplierId);
  res.json(toApiPayment(row!, names, supplier!.name));
});

router.delete("/supplier-payments/:id", requireAuth, requireRole("manager", "accountant"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [existingPayment] = await db.select().from(supplierPaymentsTable).where(eq(supplierPaymentsTable.id, id));
  if (!existingPayment) {
    res.status(404).json({ message: "الدفعة غير موجودة" });
    return;
  }
  if (req.user!.role === "accountant" && existingPayment.createdBy !== req.user!.id) {
    res.status(403).json({ message: "يمكنك فقط حذف دفعات الموردين التي سجلتها بنفسك" });
    return;
  }
  const [row] = await db.delete(supplierPaymentsTable).where(eq(supplierPaymentsTable.id, id)).returning();
  await addLog(req.user!.id, "delete", "supplier_payment", id, `حذف دفعة المورد (${Number(row.amount)} د.أ)`);
  res.json({ ok: true });
});

export default router;