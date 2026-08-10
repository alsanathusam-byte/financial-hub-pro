import { Router, type IRouter, type Response } from "express";
import { and, eq } from "drizzle-orm";
import { db, craftsmenTable } from "@workspace/db";
import { CreateCraftsmanBody, UpdateCraftsmanBody } from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();

// Category managed by the formwork supervisor (matches app UI category chips).
const FORMWORK_CATEGORY = "طوبار";

function toApi(c: typeof craftsmenTable.$inferSelect): Record<string, unknown> {
  return {
    id: c.id,
    name: c.name,
    category: c.category,
    phone: c.phone,
    defaultDailyWage: c.defaultDailyWage == null ? null : Number(c.defaultDailyWage),
    active: c.active,
    createdAt: c.createdAt.toISOString(),
  };
}

router.use("/craftsmen", requireAuth, requireRole("manager", "formwork_supervisor", "pour_supervisor", "accountant"));

// Mutations: manager and formwork supervisor (manages his own workers); others read-only.
router.use("/craftsmen", (req, res, next) => {
  if (req.method === "GET") {
    next();
    return;
  }
  requireRole("manager", "formwork_supervisor")(req as AuthedRequest, res, next);
});

router.get("/craftsmen", async (req: AuthedRequest, res: Response): Promise<void> => {
  const category = typeof req.query["category"] === "string" ? req.query["category"] : undefined;
  const conditions = [eq(craftsmenTable.active, true)];
  if (category) conditions.push(eq(craftsmenTable.category, category));
  const rows = await db
    .select()
    .from(craftsmenTable)
    .where(and(...conditions))
    .orderBy(craftsmenTable.name);
  res.json(rows.map(toApi));
});

router.post("/craftsmen", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateCraftsmanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const { defaultDailyWage, ...rest } = parsed.data;
  // Formwork supervisor may only create formwork (طوبار) workers.
  if (req.user!.role === "formwork_supervisor" && rest.category !== FORMWORK_CATEGORY) {
    res.status(403).json({ message: "يمكنك إضافة عمال الطوبار فقط" });
    return;
  }
  const [row] = await db
    .insert(craftsmenTable)
    .values({ ...rest, defaultDailyWage: defaultDailyWage == null ? null : String(defaultDailyWage) })
    .returning();
  await addLog(req.user!.id, "create", "craftsman", row!.id, `إضافة صنايعي: ${row!.name}`);
  res.status(201).json(toApi(row!));
});

router.patch("/craftsmen/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateCraftsmanBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const { defaultDailyWage, ...rest } = parsed.data;
  if (req.user!.role === "formwork_supervisor") {
    const [existing] = await db.select().from(craftsmenTable).where(eq(craftsmenTable.id, id));
    if (!existing || existing.category !== FORMWORK_CATEGORY) {
      res.status(403).json({ message: "يمكنك تعديل عمال الطوبار فقط" });
      return;
    }
    if (rest.category && rest.category !== FORMWORK_CATEGORY) {
      res.status(403).json({ message: "لا يمكنك تغيير تصنيف العامل" });
      return;
    }
  }
  const update: Record<string, unknown> = { ...rest };
  if (defaultDailyWage != null) update["defaultDailyWage"] = String(defaultDailyWage);
  const [row] = await db
    .update(craftsmenTable)
    .set(update)
    .where(eq(craftsmenTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "craftsman", id, `تعديل صنايعي: ${row.name}`);
  res.json(toApi(row));
});

router.delete("/craftsmen/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  if (req.user!.role === "formwork_supervisor") {
    const [existing] = await db.select().from(craftsmenTable).where(eq(craftsmenTable.id, id));
    if (!existing || existing.category !== FORMWORK_CATEGORY) {
      res.status(403).json({ message: "يمكنك حذف عمال الطوبار فقط" });
      return;
    }
  }
  const [row] = await db
    .update(craftsmenTable)
    .set({ active: false })
    .where(eq(craftsmenTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "craftsman", id, `حذف صنايعي: ${row.name}`);
  res.json({ ok: true });
});

export default router;
