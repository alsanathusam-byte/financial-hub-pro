import { Router, type IRouter, type Response } from "express";
import { and, eq, gte, lte, desc, type SQL } from "drizzle-orm";
import {
  db,
  formworkEntriesTable,
  pourEntriesTable,
  craftsmenTable,
  projectsTable,
  usersTable,
  costsTable,
} from "@workspace/db";
import {
  CreateFormworkEntryBody,
  UpdateFormworkEntryBody,
  CreatePourEntryBody,
  UpdatePourEntryBody,
} from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();

function formatEntryAmount(amount: number): string {
  return `${amount.toFixed(2)} د.أ`;
}

function formworkAmount(days: number | string, dailyWage: number | string, extraAmount: number | string = 0): number {
  return Number(days) * Number(dailyWage) + Number(extraAmount);
}

function entryLogDescription(label: string, amount: number, description?: string | null): string {
  const trimmedDescription = description?.trim();
  return `${label} (${formatEntryAmount(amount)})${trimmedDescription ? ` — الوصف: ${trimmedDescription}` : ""}`;
}

export async function lookupNames(): Promise<{
  projects: Map<number, string>;
  craftsmen: Map<number, string>;
  users: Map<number, string>;
}> {
  const [projects, craftsmen, users] = await Promise.all([
    db.select().from(projectsTable),
    db.select().from(craftsmenTable),
    db.select().from(usersTable),
  ]);
  return {
    projects: new Map(projects.map((p) => [p.id, p.name])),
    craftsmen: new Map(craftsmen.map((c) => [c.id, c.name])),
    users: new Map(users.map((u) => [u.id, u.name])),
  };
}

export function toApiFormwork(
  e: typeof formworkEntriesTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
): Record<string, unknown> {
  return {
    id: e.id,
    date: e.date,
    projectId: e.projectId,
    projectName: names.projects.get(e.projectId) ?? "",
    craftsmanId: e.craftsmanId,
    craftsmanName: names.craftsmen.get(e.craftsmanId) ?? "",
    days: Number(e.days),
    dailyWage: Number(e.dailyWage),
    extraAmount: Number(e.extraAmount),
    notes: e.notes,
    status: e.status,
    movedToCosts: e.movedToCosts,
    createdBy: e.createdBy,
    createdByName: names.users.get(e.createdBy) ?? "",
    createdAt: e.createdAt.toISOString(),
  };
}

export function toApiPour(
  e: typeof pourEntriesTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
): Record<string, unknown> {
  return {
    id: e.id,
    date: e.date,
    projectId: e.projectId,
    projectName: names.projects.get(e.projectId) ?? "",
    numDays: Number(e.numDays),
    numWorkers: Number(e.numWorkers),
    cost: Number(e.cost),
    description: e.description,
    status: e.status,
    movedToCosts: e.movedToCosts,
    createdBy: e.createdBy,
    createdByName: names.users.get(e.createdBy) ?? "",
    createdAt: e.createdAt.toISOString(),
  };
}

function dateFilters(
  req: AuthedRequest,
  table: typeof formworkEntriesTable | typeof pourEntriesTable,
): SQL[] {
  const conditions: SQL[] = [];
  const from = typeof req.query["from"] === "string" ? req.query["from"] : undefined;
  const to = typeof req.query["to"] === "string" ? req.query["to"] : undefined;
  const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
  if (from) conditions.push(gte(table.date, from));
  if (to) conditions.push(lte(table.date, to));
  if (projectId) conditions.push(eq(table.projectId, projectId));
  return conditions;
}

router.use("/formwork-entries", requireAuth, requireRole("manager", "formwork_supervisor"));
router.use("/pour-entries", requireAuth, requireRole("manager", "pour_supervisor"));

router.get("/formwork-entries", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = dateFilters(req, formworkEntriesTable);
  const rows = await db
    .select()
    .from(formworkEntriesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(formworkEntriesTable.date), desc(formworkEntriesTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiFormwork(r, names)));
});

router.post("/formwork-entries", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateFormworkEntryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const [row] = await db
    .insert(formworkEntriesTable)
    .values({
      date: d.date,
      projectId: d.projectId,
      craftsmanId: d.craftsmanId,
      days: String(d.days),
      dailyWage: String(d.dailyWage),
      extraAmount: String(d.extraAmount ?? 0),
      notes: d.notes ?? null,
      status: d.status ?? "submitted",
      createdBy: req.user!.id,
    })
    .returning();
  await addLog(
    req.user!.id,
    "create",
    "formwork_entry",
    row!.id,
    entryLogDescription(
      `إدخال يوميات طوبار بتاريخ ${d.date}`,
      formworkAmount(d.days, d.dailyWage, d.extraAmount ?? 0),
      d.notes,
    ),
  );
  const names = await lookupNames();
  res.status(201).json(toApiFormwork(row!, names));
});

router.patch("/formwork-entries/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateFormworkEntryBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.projectId !== undefined) update["projectId"] = d.projectId;
  if (d.craftsmanId !== undefined) update["craftsmanId"] = d.craftsmanId;
  if (d.days !== undefined) update["days"] = String(d.days);
  if (d.dailyWage !== undefined) update["dailyWage"] = String(d.dailyWage);
  if (d.extraAmount !== undefined) update["extraAmount"] = String(d.extraAmount);
  if (d.notes !== undefined) update["notes"] = d.notes;
  if (d.status !== undefined) update["status"] = d.status;
  const [row] = await db
    .update(formworkEntriesTable)
    .set(update)
    .where(and(eq(formworkEntriesTable.id, id), eq(formworkEntriesTable.movedToCosts, false)))
    .returning();
  if (!row) {
    const [existing] = await db
      .select({ movedToCosts: formworkEntriesTable.movedToCosts })
      .from(formworkEntriesTable)
      .where(eq(formworkEntriesTable.id, id));
    res.status(existing ? 409 : 404).json({
      message: existing ? "لا يمكن تعديل يومية تم نقلها إلى المصاريف والفواتير" : "غير موجود",
    });
    return;
  }
  await addLog(
    req.user!.id,
    "update",
    "formwork_entry",
    id,
    entryLogDescription(
      `تعديل يوميات طوبار بتاريخ ${row.date}`,
      formworkAmount(row.days, row.dailyWage, row.extraAmount),
      row.notes,
    ),
  );
  const names = await lookupNames();
  res.json(toApiFormwork(row, names));
});

/** حذف جميع إدخالات يوم كامل (عمال + مبالغ مشرف) في معاملة واحدة */
router.delete("/formwork-entries/by-date/:date", async (req: AuthedRequest, res: Response): Promise<void> => {
  const date = String(req.params["date"]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ message: "تاريخ غير صالح" });
    return;
  }
  const userId = req.user!.id;
  const transferredDayError = "TRANSFERRED_FORMWORK_DAY";
  let result: { deletedEntries: number; deletedCosts: number };
  try {
    result = await db.transaction(async (tx) => {
      const [transferredEntry] = await tx
        .select({ id: formworkEntriesTable.id })
        .from(formworkEntriesTable)
        .where(
          and(
            eq(formworkEntriesTable.date, date),
            eq(formworkEntriesTable.createdBy, userId),
            eq(formworkEntriesTable.movedToCosts, true),
          ),
        );
      if (transferredEntry) throw new Error(transferredDayError);
      const deletedEntries = await tx
        .delete(formworkEntriesTable)
        .where(
          and(
            eq(formworkEntriesTable.date, date),
            eq(formworkEntriesTable.createdBy, userId),
            eq(formworkEntriesTable.movedToCosts, false),
          ),
        )
        .returning({ id: formworkEntriesTable.id });
      const deletedCosts = await tx
        .delete(costsTable)
        .where(and(eq(costsTable.date, date), eq(costsTable.createdBy, userId), eq(costsTable.movedToCosts, false)))
        .returning({ id: costsTable.id });
      const [transferredAfterDelete] = await tx
        .select({ id: formworkEntriesTable.id })
        .from(formworkEntriesTable)
        .where(
          and(
            eq(formworkEntriesTable.date, date),
            eq(formworkEntriesTable.createdBy, userId),
            eq(formworkEntriesTable.movedToCosts, true),
          ),
        );
      if (transferredAfterDelete) throw new Error(transferredDayError);
      return { deletedEntries: deletedEntries.length, deletedCosts: deletedCosts.length };
    });
  } catch (error) {
    if (error instanceof Error && error.message === transferredDayError) {
      res.status(409).json({ message: "لا يمكن حذف يوم يحتوي على سجل تم نقله إلى المصاريف والفواتير" });
      return;
    }
    throw error;
  }
  if (!result) {
    res.status(409).json({ message: "لا يمكن حذف يوم يحتوي على سجل تم نقله إلى المصاريف والفواتير" });
    return;
  }
  await addLog(userId, "delete", "formwork_entry", 0, `حذف يومية طوبار كاملة بتاريخ ${date} (${result.deletedEntries} إدخال، ${result.deletedCosts} مبلغ)`);
  res.json({ ok: true, ...result });
});

router.delete("/formwork-entries/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [row] = await db
    .delete(formworkEntriesTable)
    .where(and(eq(formworkEntriesTable.id, id), eq(formworkEntriesTable.movedToCosts, false)))
    .returning();
  if (!row) {
    const [existing] = await db
      .select({ movedToCosts: formworkEntriesTable.movedToCosts })
      .from(formworkEntriesTable)
      .where(eq(formworkEntriesTable.id, id));
    res.status(existing ? 409 : 404).json({
      message: existing ? "لا يمكن حذف يومية تم نقلها إلى المصاريف والفواتير" : "غير موجود",
    });
    return;
  }
  await addLog(
    req.user!.id,
    "delete",
    "formwork_entry",
    id,
    entryLogDescription(
      `حذف يوميات طوبار بتاريخ ${row.date}`,
      formworkAmount(row.days, row.dailyWage, row.extraAmount),
      row.notes,
    ),
  );
  res.json({ ok: true });
});

router.get("/pour-entries", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = dateFilters(req, pourEntriesTable);
  const rows = await db
    .select()
    .from(pourEntriesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(pourEntriesTable.date), desc(pourEntriesTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiPour(r, names)));
});

router.post("/pour-entries", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreatePourEntryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const [row] = await db
    .insert(pourEntriesTable)
    .values({
      date: d.date,
      projectId: d.projectId,
      numDays: String(d.numDays),
      numWorkers: String(d.numWorkers),
      cost: String(d.cost),
      description: d.description,
      status: d.status ?? "submitted",
      createdBy: req.user!.id,
    })
    .returning();
  await addLog(
    req.user!.id,
    "create",
    "pour_entry",
    row!.id,
    entryLogDescription(`إدخال أعمال صب بتاريخ ${d.date}`, Number(d.cost), d.description),
  );
  const names = await lookupNames();
  res.status(201).json(toApiPour(row!, names));
});

router.patch("/pour-entries/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdatePourEntryBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.projectId !== undefined) update["projectId"] = d.projectId;
  if (d.numDays !== undefined) update["numDays"] = String(d.numDays);
  if (d.numWorkers !== undefined) update["numWorkers"] = String(d.numWorkers);
  if (d.cost !== undefined) update["cost"] = String(d.cost);
  if (d.description !== undefined) update["description"] = d.description;
  if (d.status !== undefined) update["status"] = d.status;
  const [row] = await db
    .update(pourEntriesTable)
    .set(update)
    .where(and(eq(pourEntriesTable.id, id), eq(pourEntriesTable.movedToCosts, false)))
    .returning();
  if (!row) {
    const [existing] = await db
      .select({ movedToCosts: pourEntriesTable.movedToCosts })
      .from(pourEntriesTable)
      .where(eq(pourEntriesTable.id, id));
    res.status(existing ? 409 : 404).json({
      message: existing ? "لا يمكن تعديل إدخال صب تم نقله إلى المصاريف والفواتير" : "غير موجود",
    });
    return;
  }
  await addLog(
    req.user!.id,
    "update",
    "pour_entry",
    id,
    entryLogDescription(`تعديل أعمال صب بتاريخ ${row.date}`, Number(row.cost), row.description),
  );
  const names = await lookupNames();
  res.json(toApiPour(row, names));
});

router.delete("/pour-entries/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [row] = await db
    .delete(pourEntriesTable)
    .where(and(eq(pourEntriesTable.id, id), eq(pourEntriesTable.movedToCosts, false)))
    .returning();
  if (!row) {
    const [existing] = await db
      .select({ movedToCosts: pourEntriesTable.movedToCosts })
      .from(pourEntriesTable)
      .where(eq(pourEntriesTable.id, id));
    res.status(existing ? 409 : 404).json({
      message: existing ? "لا يمكن حذف إدخال صب تم نقله إلى المصاريف والفواتير" : "غير موجود",
    });
    return;
  }
  await addLog(
    req.user!.id,
    "delete",
    "pour_entry",
    id,
    entryLogDescription(`حذف أعمال صب بتاريخ ${row.date}`, Number(row.cost), row.description),
  );
  res.json({ ok: true });
});

export default router;
