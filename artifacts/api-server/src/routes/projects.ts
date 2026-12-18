import { Router, type IRouter, type Response } from "express";
import { and, asc, eq, inArray, max, sql, sum } from "drizzle-orm";
import {
  db,
  projectsTable,
  costsTable,
  formworkEntriesTable,
  pourEntriesTable,
  usersTable,
} from "@workspace/db";
import { CreateProjectBody, ReorderProjectsBody, UpdateProjectBody } from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";
import { signedCostAmount } from "./finance";

const router: IRouter = Router();
const PROJECT_ORDER_LOCK = 49149;

export async function projectTotals(): Promise<Map<number, number>> {
  const totals = new Map<number, number>();
  const add = (projectId: number, amount: number) =>
    totals.set(projectId, (totals.get(projectId) ?? 0) + amount);
  // Aggregate in PostgreSQL rather than downloading every historical invoice
  // and attachment description on each dashboard request.
  const [costs, fw, pours] = await Promise.all([
    db.select({
      projectId: costsTable.projectId,
      total: sql<string>`sum(case when ${costsTable.isReturned} then -${costsTable.amount} else ${costsTable.amount} end)`,
    }).from(costsTable).groupBy(costsTable.projectId),
    db.select({
      projectId: formworkEntriesTable.projectId,
      total: sql<string>`sum(${formworkEntriesTable.days} * ${formworkEntriesTable.dailyWage} + ${formworkEntriesTable.extraAmount})`,
    }).from(formworkEntriesTable)
      .where(and(eq(formworkEntriesTable.status, "submitted"), eq(formworkEntriesTable.movedToCosts, false)))
      .groupBy(formworkEntriesTable.projectId),
    db
    .select({ projectId: pourEntriesTable.projectId, total: sum(pourEntriesTable.cost) })
    .from(pourEntriesTable)
    .where(eq(pourEntriesTable.movedToCosts, false))
    .groupBy(pourEntriesTable.projectId),
  ]);
  for (const c of costs) add(c.projectId, Number(c.total ?? 0));
  for (const e of fw) add(e.projectId, Number(e.total ?? 0));
  for (const p of pours) add(p.projectId, Number(p.total ?? 0));
  return totals;
}

export async function projectExpenseTotals(): Promise<Map<number, number>> {
  const totals = new Map<number, number>();
  const formworkSupervisorRows = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.role, "formwork_supervisor"));
  const formworkSupervisorIds = new Set(formworkSupervisorRows.map((user) => user.id));
  const costs = await db.select().from(costsTable);
  for (const cost of costs) {
    const visible = cost.movedToCosts
      || (cost.category !== "labor" && !formworkSupervisorIds.has(cost.createdBy));
    if (visible) {
      totals.set(cost.projectId, (totals.get(cost.projectId) ?? 0) + signedCostAmount(cost));
    }
  }
  return totals;
}

export function toApiProject(
  p: typeof projectsTable.$inferSelect,
  totals: Map<number, number>,
  profitMargin = 0,
): Record<string, unknown> {
  const totalCosts = totals.get(p.id) ?? 0;
  return {
    id: p.id,
    name: p.name,
    location: p.location,
    status: p.status,
    displayOrder: p.displayOrder,
    totalCosts,
    profitMargin,
    totalWithMargin: totalCosts + (totalCosts * profitMargin) / 100,
    createdAt: p.createdAt.toISOString(),
  };
}

const PROJECT_RESTRICTED_ROLES = ["owner", "formwork_supervisor", "pour_supervisor", "accountant", "warehouse_keeper", "site_engineer", "supplier"];

router.get("/projects", requireAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  let projects = await db
    .select()
    .from(projectsTable)
    .orderBy(asc(projectsTable.displayOrder), asc(projectsTable.id));
  if (PROJECT_RESTRICTED_ROLES.includes(req.user!.role)) {
    const ids = await getUserProjectIds(req.user!.id);
    projects = ids.length
      ? await db
          .select()
          .from(projectsTable)
          .where(inArray(projectsTable.id, ids))
          .orderBy(asc(projectsTable.displayOrder), asc(projectsTable.id))
      : [];
  }
  if (req.user!.role !== "manager") {
    projects = projects.filter((project) => project.status !== "archived");
  }
  // Cost totals are financial data: only manager and owners (own projects) see them.
  const showTotals = req.user!.role === "manager" || req.user!.role === "owner";
  const totals = showTotals
    ? req.user!.role === "owner" ? await projectExpenseTotals() : await projectTotals()
    : new Map<number, number>();
  const profitMargin = req.user!.role === "owner" ? Number(req.user!.profitMargin ?? 0) : 0;
  res.json(projects.map((p) => toApiProject(p, totals, profitMargin)));
});

router.post(
  "/projects",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = CreateProjectBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "بيانات غير صالحة" });
      return;
    }
    const project = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${PROJECT_ORDER_LOCK})`);
      const [lastProject] = await tx
        .select({ maxOrder: max(projectsTable.displayOrder) })
        .from(projectsTable);
      const [createdProject] = await tx
        .insert(projectsTable)
        .values({ ...parsed.data, displayOrder: Number(lastProject?.maxOrder ?? -1) + 1 })
        .returning();
      return createdProject!;
    });
    await addLog(req.user!.id, "create", "project", project.id, `إضافة مشروع: ${project.name}`);
    res.status(201).json(toApiProject(project, new Map()));
  },
);

router.patch(
  "/projects/reorder",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = ReorderProjectsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "قائمة ترتيب غير صالحة" });
      return;
    }

    const requestedIds = parsed.data.projectIds;
    const reorderedProjects = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${PROJECT_ORDER_LOCK})`);
      const allProjects = await tx.select({ id: projectsTable.id }).from(projectsTable);
      const actualIds = allProjects.map((project) => project.id);
      const actualSet = new Set(actualIds);
      const isCompletePermutation =
        requestedIds.length === actualIds.length &&
        requestedIds.every((id) => actualSet.has(id)) &&
        new Set(requestedIds).size === actualSet.size;
      if (!isCompletePermutation) return null;

      for (const [displayOrder, projectId] of requestedIds.entries()) {
        await tx
          .update(projectsTable)
          .set({ displayOrder })
          .where(eq(projectsTable.id, projectId));
      }
      return tx
        .select()
        .from(projectsTable)
        .orderBy(asc(projectsTable.displayOrder), asc(projectsTable.id));
    });
    if (!reorderedProjects) {
      res.status(400).json({ message: "يجب أن تحتوي القائمة على جميع المشاريع مرة واحدة فقط" });
      return;
    }
    await addLog(req.user!.id, "update", "project", 0, "إعادة ترتيب المشاريع");

    const totals = await projectTotals();
    res.json(reorderedProjects.map((project) => toApiProject(project, totals)));
  },
);

router.patch(
  "/projects/:id",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(String(req.params["id"]), 10);
    const parsed = UpdateProjectBody.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ message: "بيانات غير صالحة" });
      return;
    }
    const [project] = await db
      .update(projectsTable)
      .set(parsed.data)
      .where(eq(projectsTable.id, id))
      .returning();
    if (!project) {
      res.status(404).json({ message: "المشروع غير موجود" });
      return;
    }
    await addLog(req.user!.id, "update", "project", id, `تعديل مشروع: ${project.name}`);
    const totals = await projectTotals();
    res.json(toApiProject(project, totals));
  },
);

export default router;
