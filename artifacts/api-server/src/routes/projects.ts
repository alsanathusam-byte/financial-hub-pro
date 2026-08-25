import { Router, type IRouter, type Response } from "express";
import { and, eq, inArray, sum } from "drizzle-orm";
import {
  db,
  projectsTable,
  costsTable,
  formworkEntriesTable,
  pourEntriesTable,
} from "@workspace/db";
import { CreateProjectBody, UpdateProjectBody } from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();

export async function projectTotals(): Promise<Map<number, number>> {
  const totals = new Map<number, number>();
  const add = (projectId: number, amount: number) =>
    totals.set(projectId, (totals.get(projectId) ?? 0) + amount);
  const costs = await db
    .select({ projectId: costsTable.projectId, total: sum(costsTable.amount) })
    .from(costsTable)
    .groupBy(costsTable.projectId);
  for (const c of costs) add(c.projectId, Number(c.total ?? 0));
  const fw = await db
    .select()
    .from(formworkEntriesTable)
    .where(and(eq(formworkEntriesTable.status, "submitted"), eq(formworkEntriesTable.movedToCosts, false)));
  for (const e of fw) add(e.projectId, Number(e.days) * Number(e.dailyWage) + Number(e.extraAmount));
  const pours = await db
    .select({ projectId: pourEntriesTable.projectId, total: sum(pourEntriesTable.cost) })
    .from(pourEntriesTable)
    .where(eq(pourEntriesTable.movedToCosts, false))
    .groupBy(pourEntriesTable.projectId);
  for (const p of pours) add(p.projectId, Number(p.total ?? 0));
  return totals;
}

export function toApiProject(
  p: typeof projectsTable.$inferSelect,
  totals: Map<number, number>,
): Record<string, unknown> {
  return {
    id: p.id,
    name: p.name,
    location: p.location,
    status: p.status,
    totalCosts: totals.get(p.id) ?? 0,
    createdAt: p.createdAt.toISOString(),
  };
}

const PROJECT_RESTRICTED_ROLES = ["owner", "formwork_supervisor", "pour_supervisor", "accountant"];

router.get("/projects", requireAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  let projects = await db.select().from(projectsTable).orderBy(projectsTable.id);
  if (PROJECT_RESTRICTED_ROLES.includes(req.user!.role)) {
    const ids = await getUserProjectIds(req.user!.id);
    projects = ids.length ? await db.select().from(projectsTable).where(inArray(projectsTable.id, ids)) : [];
  }
  // Cost totals are financial data: only manager and owners (own projects) see them.
  const showTotals = req.user!.role === "manager" || req.user!.role === "owner";
  const totals = showTotals ? await projectTotals() : new Map<number, number>();
  res.json(projects.map((p) => toApiProject(p, totals)));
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
    const [project] = await db.insert(projectsTable).values(parsed.data).returning();
    await addLog(req.user!.id, "create", "project", project!.id, `إضافة مشروع: ${project!.name}`);
    res.status(201).json(toApiProject(project!, new Map()));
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
