import { Router, type IRouter, type Response } from "express";
import { and, eq, gte, inArray, lte, desc, type SQL } from "drizzle-orm";
import {
  db,
  formworkEntriesTable,
  pourEntriesTable,
  pourEntryWorkersTable,
  craftsmenTable,
  projectsTable,
  usersTable,
  costsTable,
  userProjectsTable,
} from "@workspace/db";
import {
  CreateFormworkEntryBody,
  UpdateFormworkEntryBody,
  CreatePourEntryBody,
  UpdatePourEntryBody,
} from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();
const POUR_WORKER_CATEGORY = "صب";

export interface PourEntryWorkerApi {
  id: number;
  craftsmanId: number;
  craftsmanName: string;
  dailyWage: number;
}

export async function loadPourEntryWorkers(entryIds: number[]): Promise<Map<number, PourEntryWorkerApi[]>> {
  if (entryIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: pourEntryWorkersTable.id,
      pourEntryId: pourEntryWorkersTable.pourEntryId,
      craftsmanId: pourEntryWorkersTable.craftsmanId,
      craftsmanName: craftsmenTable.name,
      dailyWage: pourEntryWorkersTable.dailyWage,
    })
    .from(pourEntryWorkersTable)
    .innerJoin(craftsmenTable, eq(pourEntryWorkersTable.craftsmanId, craftsmenTable.id))
    .where(inArray(pourEntryWorkersTable.pourEntryId, entryIds))
    .orderBy(pourEntryWorkersTable.id);

  const result = new Map<number, PourEntryWorkerApi[]>();
  for (const row of rows) {
    const workers = result.get(row.pourEntryId) ?? [];
    workers.push({
      id: row.id,
      craftsmanId: row.craftsmanId,
      craftsmanName: row.craftsmanName,
      dailyWage: Number(row.dailyWage),
    });
    result.set(row.pourEntryId, workers);
  }
  return result;
}

async function hasValidPourWorkers(
  workers: Array<{ craftsmanId: number; dailyWage: number }>,
): Promise<boolean> {
  const ids = workers.map((worker) => worker.craftsmanId);
  if (new Set(ids).size !== ids.length || workers.some((worker) => worker.dailyWage <= 0)) return false;
  const matchingWorkers = await db
    .select({ id: craftsmenTable.id })
    .from(craftsmenTable)
    .where(
      and(
        inArray(craftsmenTable.id, ids),
        eq(craftsmenTable.category, POUR_WORKER_CATEGORY),
        eq(craftsmenTable.active, true),
      ),
    );
  return matchingWorkers.length === ids.length;
}

export function calculatePourEntryCost(
  numDays: number,
  workers: Array<{ dailyWage: number | string }>,
  extraCost: number | string = 0,
): number {
  const dailyTotal = workers.reduce((sum, worker) => sum + Number(worker.dailyWage), 0);
  return Number((dailyTotal * numDays + Number(extraCost)).toFixed(3));
}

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

function pourEntryLogDescription(
  label: string,
  totalCost: number,
  description: string | null | undefined,
  extraCost: number | string,
  extraDescription: string | null | undefined,
): string {
  const base = entryLogDescription(label, totalCost, description);
  const trimmedExtraDescription = extraDescription?.trim();
  if (Number(extraCost) <= 0 && !trimmedExtraDescription) return base;
  return `${base} — مصروف إضافي (${formatEntryAmount(Number(extraCost))})${trimmedExtraDescription ? `: ${trimmedExtraDescription}` : ""}`;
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
  workers: PourEntryWorkerApi[] = [],
): Record<string, unknown> {
  return {
    id: e.id,
    date: e.date,
    projectId: e.projectId,
    projectName: names.projects.get(e.projectId) ?? "",
    numDays: Number(e.numDays),
    numWorkers: Number(e.numWorkers),
    cost: Number(e.cost),
    extraCost: Number(e.extraCost),
    extraDescription: e.extraDescription,
    workers,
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
  if (req.user!.role !== "manager") {
    conditions.push(inArray(table.projectId, db.select({ id: userProjectsTable.projectId })
      .from(userProjectsTable).where(eq(userProjectsTable.userId, req.user!.id))));
  }
  return conditions;
}

router.use("/formwork-entries", requireAuth, requireRole("manager", "formwork_supervisor"));
router.use("/pour-entries", requireAuth, requireRole("manager", "pour_supervisor", "formwork_supervisor"));

// Sharing project work does not grant permission to edit another user's records.
router.use(["/formwork-entries", "/pour-entries"], async (req: AuthedRequest, res, next) => {
  if (req.user!.role === "manager" || req.method === "GET") return next();
  if (req.path.startsWith("/by-date/")) return next(); // This route is scoped to createdBy below.
  if (req.method === "PATCH" || req.method === "DELETE") {
    const table = req.baseUrl.endsWith("/pour-entries") ? pourEntriesTable : formworkEntriesTable;
    const id = Number(req.path.slice(1));
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ message: "معرف غير صالح" });
      return;
    }
    const [entry] = await db.select({ createdBy: table.createdBy, projectId: table.projectId })
      .from(table).where(eq(table.id, id));
    if (!entry || entry.createdBy !== req.user!.id) {
      res.status(403).json({ message: "يمكنك تعديل أو حذف اليوميات التي أدخلتها فقط" });
      return;
    }
    const assigned = await getUserProjectIds(req.user!.id);
    if (!assigned.includes(entry.projectId)) {
      res.status(403).json({ message: "المشروع غير مخصص لك" });
      return;
    }
  }
  if (req.body?.projectId !== undefined) {
    const projectId = Number(req.body.projectId);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      res.status(400).json({ message: "معرف المشروع غير صالح" });
      return;
    }
    const assigned = await getUserProjectIds(req.user!.id);
    const [project] = await db.select({ status: projectsTable.status })
      .from(projectsTable).where(eq(projectsTable.id, projectId));
    if (!assigned.includes(projectId) || !project || project.status === "archived") {
      res.status(403).json({ message: "اختر مشروعًا نشطًا مخصصًا لك" });
      return;
    }
  }
  next();
});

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
      // A matching author/date does not prove that a cost belongs to this
      // day sheet. Preserve all costs; delete individual expenses explicitly.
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
      return { deletedEntries: deletedEntries.length, deletedCosts: 0 };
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
  const workersByEntry = await loadPourEntryWorkers(rows.map((r) => r.id));
  res.json(rows.map((r) => toApiPour(r, names, workersByEntry.get(r.id) ?? [])));
});

router.post("/pour-entries", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreatePourEntryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  if (!Number.isFinite(d.numDays) || d.numDays <= 0) {
    res.status(400).json({ message: "عدد الأيام يجب أن يكون أكبر من صفر" });
    return;
  }
  if (d.workers && !(await hasValidPourWorkers(d.workers))) {
    res.status(400).json({ message: "تأكد من اختيار عمال صب نشطين وأجرة صحيحة دون تكرار" });
    return;
  }
  if (!d.workers && (d.numWorkers == null || d.cost == null || d.numWorkers < 0 || d.cost < 0)) {
    res.status(400).json({ message: "أدخل عدد العمال والتكلفة للسجل القديم" });
    return;
  }

  const numWorkers = d.workers?.length ?? d.numWorkers!;
  const extraCost = d.extraCost ?? 0;
  const extraDescription = d.extraDescription?.trim() || null;
  const cost = d.workers
    ? calculatePourEntryCost(d.numDays, d.workers, extraCost)
    : Number((d.cost! + extraCost).toFixed(3));
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(pourEntriesTable)
      .values({
        date: d.date,
        projectId: d.projectId,
        numDays: String(d.numDays),
        numWorkers: String(numWorkers),
        cost: String(cost),
        extraCost: String(extraCost),
        extraDescription,
        description: d.description,
        status: d.status ?? "submitted",
        createdBy: req.user!.id,
      })
      .returning();
    if (d.workers) {
      await tx.insert(pourEntryWorkersTable).values(
        d.workers.map((worker) => ({
          pourEntryId: created!.id,
          craftsmanId: worker.craftsmanId,
          dailyWage: String(worker.dailyWage),
        })),
      );
    }
    return created!;
  });
  await addLog(
    req.user!.id,
    "create",
    "pour_entry",
    row!.id,
    pourEntryLogDescription(`إدخال أعمال صب بتاريخ ${d.date}`, cost, d.description, extraCost, extraDescription),
  );
  const names = await lookupNames();
  const workersByEntry = await loadPourEntryWorkers([row.id]);
  res.status(201).json(toApiPour(row, names, workersByEntry.get(row.id) ?? []));
});

router.patch("/pour-entries/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdatePourEntryBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  if (d.numDays !== undefined && (!Number.isFinite(d.numDays) || d.numDays <= 0)) {
    res.status(400).json({ message: "عدد الأيام يجب أن يكون أكبر من صفر" });
    return;
  }
  if (d.workers && !(await hasValidPourWorkers(d.workers))) {
    res.status(400).json({ message: "تأكد من اختيار عمال صب نشطين وأجرة صحيحة دون تكرار" });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(pourEntriesTable)
      .where(eq(pourEntriesTable.id, id))
      .for("update");
    if (!existing) return { kind: "missing" as const };
    if (existing.movedToCosts) return { kind: "transferred" as const };

    const existingWorkers = await tx
      .select()
      .from(pourEntryWorkersTable)
      .where(eq(pourEntryWorkersTable.pourEntryId, id));
    const usesWorkerWages = d.workers !== undefined || existingWorkers.length > 0;
    const nextWorkers = d.workers ?? existingWorkers;
    const nextNumDays = d.numDays ?? Number(existing.numDays);
    const nextNumWorkers = usesWorkerWages
      ? nextWorkers.length
      : d.numWorkers ?? Number(existing.numWorkers);
    const nextExtraCost = d.extraCost ?? Number(existing.extraCost);
    const nextCost = usesWorkerWages
      ? calculatePourEntryCost(nextNumDays, nextWorkers, nextExtraCost)
      : d.extraCost !== undefined && d.cost === undefined
        ? Number((Number(existing.cost) - Number(existing.extraCost) + nextExtraCost).toFixed(3))
      : d.cost ?? Number(existing.cost);
    const update: Record<string, unknown> = {
      numDays: String(nextNumDays),
      numWorkers: String(nextNumWorkers),
      cost: String(nextCost),
      extraCost: String(nextExtraCost),
    };
    if (d.date !== undefined) update["date"] = d.date;
    if (d.projectId !== undefined) update["projectId"] = d.projectId;
    if (d.description !== undefined) update["description"] = d.description;
    if (d.extraDescription !== undefined) update["extraDescription"] = d.extraDescription?.trim() || null;
    if (d.status !== undefined) update["status"] = d.status;
    const [updated] = await tx
      .update(pourEntriesTable)
      .set(update)
      .where(eq(pourEntriesTable.id, id))
      .returning();

    if (d.workers !== undefined) {
      await tx.delete(pourEntryWorkersTable).where(eq(pourEntryWorkersTable.pourEntryId, id));
      await tx.insert(pourEntryWorkersTable).values(
        d.workers.map((worker) => ({
          pourEntryId: id,
          craftsmanId: worker.craftsmanId,
          dailyWage: String(worker.dailyWage),
        })),
      );
    }
    return { kind: "ok" as const, row: updated! };
  });
  if (result.kind !== "ok") {
    res.status(result.kind === "transferred" ? 409 : 404).json({
      message: result.kind === "transferred"
        ? "لا يمكن تعديل إدخال صب تم نقله إلى المصاريف والفواتير"
        : "غير موجود",
    });
    return;
  }
  const row = result.row;
  await addLog(
    req.user!.id,
    "update",
    "pour_entry",
    id,
    pourEntryLogDescription(
      `تعديل أعمال صب بتاريخ ${row.date}`,
      Number(row.cost),
      row.description,
      row.extraCost,
      row.extraDescription,
    ),
  );
  const names = await lookupNames();
  const workersByEntry = await loadPourEntryWorkers([row.id]);
  res.json(toApiPour(row, names, workersByEntry.get(row.id) ?? []));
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
