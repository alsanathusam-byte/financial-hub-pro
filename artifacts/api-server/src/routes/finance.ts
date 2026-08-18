import { Router, type IRouter, type Response } from "express";
import { and, eq, gte, lte, desc, type SQL } from "drizzle-orm";
import { db, costsTable, budgetsTable, paymentsTable } from "@workspace/db";
import {
  CreateCostBody,
  UpdateCostBody,
  CreateBudgetBody,
  UpdateBudgetBody,
  CreatePaymentBody,
  UpdatePaymentBody,
} from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";
import { lookupNames } from "./entries";

const router: IRouter = Router();

type Names = Awaited<ReturnType<typeof lookupNames>>;

export function toApiCost(c: typeof costsTable.$inferSelect, names: Names): Record<string, unknown> {
  return {
    id: c.id,
    date: c.date,
    projectId: c.projectId,
    projectName: names.projects.get(c.projectId) ?? "",
    amount: Number(c.amount),
    description: c.description,
    category: c.category,
    craftsmanId: c.craftsmanId ?? null,
    craftsmanName: c.craftsmanId == null ? null : (names.craftsmen.get(c.craftsmanId) ?? null),
    invoicePhotoUrl: c.invoicePhotoUrl,
    createdBy: c.createdBy,
    createdByName: names.users.get(c.createdBy) ?? "",
    createdAt: c.createdAt.toISOString(),
  };
}

export function toApiBudget(b: typeof budgetsTable.$inferSelect, names: Names): Record<string, unknown> {
  return {
    id: b.id,
    date: b.date,
    amount: Number(b.amount),
    notes: b.notes,
    accountantId: b.accountantId,
    createdBy: b.createdBy,
    createdByName: names.users.get(b.createdBy) ?? "",
    createdAt: b.createdAt.toISOString(),
  };
}

export function toApiPayment(p: typeof paymentsTable.$inferSelect, names: Names): Record<string, unknown> {
  return {
    id: p.id,
    date: p.date,
    amount: Number(p.amount),
    craftsmanId: p.craftsmanId,
    craftsmanName: p.craftsmanId == null ? null : (names.craftsmen.get(p.craftsmanId) ?? null),
    payeeUserId: p.payeeUserId,
    payeeUserName: p.payeeUserId == null ? null : (names.users.get(p.payeeUserId) ?? null),
    projectId: p.projectId,
    projectName: p.projectId == null ? null : (names.projects.get(p.projectId) ?? null),
    notes: p.notes,
    createdBy: p.createdBy,
    createdByName: names.users.get(p.createdBy) ?? "",
    createdAt: p.createdAt.toISOString(),
  };
}

function rangeFilters(
  req: AuthedRequest,
  table: typeof costsTable | typeof budgetsTable | typeof paymentsTable,
): SQL[] {
  const conditions: SQL[] = [];
  const from = typeof req.query["from"] === "string" ? req.query["from"] : undefined;
  const to = typeof req.query["to"] === "string" ? req.query["to"] : undefined;
  if (from) conditions.push(gte(table.date, from));
  if (to) conditions.push(lte(table.date, to));
  return conditions;
}

// All methods open to manager, accountant, formwork_supervisor.
// For PATCH/DELETE, formwork_supervisor may only modify their own records (checked per-handler).
router.use("/costs", requireAuth, requireRole("manager", "accountant", "formwork_supervisor"));
router.use("/budgets", requireAuth, requireRole("manager", "accountant"));
router.use("/payments", requireAuth, requireRole("manager", "accountant"));

// Budget edits/deletes are manager-only (accountant can read).
router.use("/budgets", (req, res, next) => {
  if (req.method === "GET") {
    next();
    return;
  }
  requireRole("manager")(req as AuthedRequest, res, next);
});

// ---- Costs ----
router.get("/costs", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, costsTable);
  const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
  if (projectId) conditions.push(eq(costsTable.projectId, projectId));
  const rows = await db
    .select()
    .from(costsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(costsTable.date), desc(costsTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiCost(r, names)));
});

router.post("/costs", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateCostBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const [row] = await db
    .insert(costsTable)
    .values({
      date: d.date,
      projectId: d.projectId,
      amount: String(d.amount),
      description: d.description,
      category: d.category,
      craftsmanId: d.craftsmanId ?? null,
      invoicePhotoUrl: d.invoicePhotoUrl ?? null,
      createdBy: req.user!.id,
    })
    .returning();
  await addLog(req.user!.id, "create", "cost", row!.id, `إضافة تكلفة: ${d.description} (${d.amount} د.أ)`);
  const names = await lookupNames();
  res.status(201).json(toApiCost(row!, names));
});

router.patch("/costs/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateCostBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  // Fetch the record first to verify ownership for formwork_supervisor
  const [existing] = await db.select().from(costsTable).where(eq(costsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  if (req.user!.role === "formwork_supervisor" && existing.createdBy !== req.user!.id) {
    res.status(403).json({ message: "غير مصرح — يمكنك فقط تعديل مدخلاتك" });
    return;
  }
  const d = parsed.data;
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.projectId !== undefined) update["projectId"] = d.projectId;
  if (d.amount !== undefined) update["amount"] = String(d.amount);
  if (d.description !== undefined) update["description"] = d.description;
  if (d.category !== undefined) update["category"] = d.category;
  if (d.craftsmanId !== undefined) update["craftsmanId"] = d.craftsmanId;
  if (d.invoicePhotoUrl !== undefined) update["invoicePhotoUrl"] = d.invoicePhotoUrl;
  const [row] = await db.update(costsTable).set(update).where(eq(costsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "cost", id, `تعديل تكلفة: ${row.description}`);
  const names = await lookupNames();
  res.json(toApiCost(row, names));
});

router.delete("/costs/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  // Fetch first to verify ownership for formwork_supervisor
  const [existing] = await db.select().from(costsTable).where(eq(costsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  if (req.user!.role === "formwork_supervisor" && existing.createdBy !== req.user!.id) {
    res.status(403).json({ message: "غير مصرح — يمكنك فقط حذف مدخلاتك" });
    return;
  }
  await db.delete(costsTable).where(eq(costsTable.id, id));
  await addLog(req.user!.id, "delete", "cost", id, `حذف تكلفة: ${existing.description}`);
  res.json({ ok: true });
});

// ---- Budgets ----
router.get("/budgets", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, budgetsTable);
  const rows = await db
    .select()
    .from(budgetsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(budgetsTable.date), desc(budgetsTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiBudget(r, names)));
});

router.post(
  "/budgets",
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = CreateBudgetBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "بيانات غير صالحة" });
      return;
    }
    const d = parsed.data;
    const [row] = await db
      .insert(budgetsTable)
      .values({
        date: d.date,
        amount: String(d.amount),
        notes: d.notes ?? null,
        accountantId: d.accountantId ?? null,
        createdBy: req.user!.id,
      })
      .returning();
    await addLog(req.user!.id, "create", "budget", row!.id, `تحويل ميزانية للمحاسب (${d.amount} د.أ)`);
    const names = await lookupNames();
    res.status(201).json(toApiBudget(row!, names));
  },
);

router.patch("/budgets/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateBudgetBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.amount !== undefined) update["amount"] = String(d.amount);
  if (d.notes !== undefined) update["notes"] = d.notes;
  const [row] = await db.update(budgetsTable).set(update).where(eq(budgetsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "budget", id, `تعديل ميزانية (${Number(row.amount)} د.أ)`);
  const names = await lookupNames();
  res.json(toApiBudget(row, names));
});

router.delete("/budgets/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [row] = await db.delete(budgetsTable).where(eq(budgetsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "budget", id, `حذف ميزانية (${Number(row.amount)} د.أ)`);
  res.json({ ok: true });
});

// ---- Payments ----
router.get("/payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, paymentsTable);
  const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
  const craftsmanId = req.query["craftsmanId"] ? Number(req.query["craftsmanId"]) : undefined;
  const payeeUserId = req.query["payeeUserId"] ? Number(req.query["payeeUserId"]) : undefined;
  if (projectId) conditions.push(eq(paymentsTable.projectId, projectId));
  if (craftsmanId) conditions.push(eq(paymentsTable.craftsmanId, craftsmanId));
  if (payeeUserId) conditions.push(eq(paymentsTable.payeeUserId, payeeUserId));
  const rows = await db
    .select()
    .from(paymentsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(paymentsTable.date), desc(paymentsTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiPayment(r, names)));
});

router.post("/payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreatePaymentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const [row] = await db
    .insert(paymentsTable)
    .values({
      date: d.date,
      amount: String(d.amount),
      craftsmanId: d.craftsmanId ?? null,
      payeeUserId: d.payeeUserId ?? null,
      projectId: d.projectId ?? null,
      notes: d.notes ?? null,
      createdBy: req.user!.id,
    })
    .returning();
  await addLog(req.user!.id, "create", "payment", row!.id, `دفعة بقيمة ${d.amount} د.أ`);
  const names = await lookupNames();
  res.status(201).json(toApiPayment(row!, names));
});

router.patch("/payments/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdatePaymentBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.amount !== undefined) update["amount"] = String(d.amount);
  if (d.craftsmanId !== undefined) update["craftsmanId"] = d.craftsmanId;
  if (d.payeeUserId !== undefined) update["payeeUserId"] = d.payeeUserId;
  if (d.projectId !== undefined) update["projectId"] = d.projectId;
  if (d.notes !== undefined) update["notes"] = d.notes;
  const [row] = await db.update(paymentsTable).set(update).where(eq(paymentsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "payment", id, `تعديل دفعة (${Number(row.amount)} د.أ)`);
  const names = await lookupNames();
  res.json(toApiPayment(row, names));
});

router.delete("/payments/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [row] = await db.delete(paymentsTable).where(eq(paymentsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "payment", id, `حذف دفعة (${Number(row.amount)} د.أ)`);
  res.json({ ok: true });
});

export default router;
