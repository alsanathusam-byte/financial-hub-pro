import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  costsTable,
  db,
  projectsTable,
  siteMeasurementsTable,
  type SiteMeasurementRoom,
} from "@workspace/db";
import { CreateSiteMeasurementBody, UpdateSiteMeasurementBody } from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();
const MAX_FINANCIAL_VALUE = 999_999_999;

type CalculatedMeasurement = {
  rooms: SiteMeasurementRoom[];
  totalQuantity: number;
  extras: Array<{ description: string; amount: number }>;
  extrasTotal: number;
  total: number;
};

function round3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function calculate(input: {
  unit: string;
  unitPrice: number;
  rooms: Array<{
    roomName: string;
    length?: number | null;
    width?: number | null;
    quantity?: number | null;
  }>;
  extras?: Array<{ description: string; amount: number }>;
}): CalculatedMeasurement | null {
  const rooms: SiteMeasurementRoom[] = [];
  for (const room of input.rooms) {
    const length = room.length ?? null;
    const width = room.width ?? null;
    if (!room.roomName.trim()) return null;
    let calculatedQuantity: number;
    if (input.unit === "m2") {
      if (length === null || width === null || length <= 0 || width <= 0) return null;
      calculatedQuantity = length * width;
    } else if (input.unit === "linear_meter") {
      if (length === null || length <= 0 || width !== null) return null;
      calculatedQuantity = length;
    } else {
      if (length !== null || width !== null) return null;
      calculatedQuantity = room.quantity ?? 0;
    }
    if (!Number.isFinite(calculatedQuantity) || calculatedQuantity <= 0 || calculatedQuantity > MAX_FINANCIAL_VALUE) {
      return null;
    }
    rooms.push({
      roomName: room.roomName.trim(),
      length,
      width,
      quantity: room.quantity ?? null,
      calculatedQuantity: round3(calculatedQuantity),
    });
  }

  const extras = (input.extras ?? []).map((extra) => ({
    description: extra.description.trim(),
    amount: round3(extra.amount),
  }));
  if (extras.some((extra) => !extra.description)) return null;
  const totalQuantity = round3(rooms.reduce((sum, room) => sum + room.calculatedQuantity, 0));
  const extrasTotal = round3(extras.reduce((sum, extra) => sum + extra.amount, 0));
  const total = round3(totalQuantity * input.unitPrice + extrasTotal);
  if (
    !Number.isFinite(input.unitPrice) ||
    input.unitPrice < 0 ||
    input.unitPrice > MAX_FINANCIAL_VALUE ||
    total > MAX_FINANCIAL_VALUE
  ) return null;
  return { rooms, totalQuantity, extras, extrasTotal, total };
}

async function canAccessProject(user: NonNullable<AuthedRequest["user"]>, projectId: number): Promise<boolean> {
  if (user.role === "manager") return true;
  if (user.role !== "site_engineer") return false;
  return (await getUserProjectIds(user.id)).includes(projectId);
}

async function toApiMeasurement(row: typeof siteMeasurementsTable.$inferSelect): Promise<Record<string, unknown>> {
  const [project] = await db
    .select({ name: projectsTable.name })
    .from(projectsTable)
    .where(eq(projectsTable.id, row.projectId));
  return {
    id: row.id,
    projectId: row.projectId,
    projectName: project?.name ?? "مشروع",
    date: row.date,
    trade: row.trade,
    title: row.title,
    unit: row.unit,
    unitPrice: Number(row.unitPrice),
    rooms: row.rooms,
    extras: row.extras,
    notes: row.notes,
    totalQuantity: Number(row.totalQuantity),
    extrasTotal: Number(row.extrasTotal),
    total: Number(row.total),
    costId: row.costId,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

async function saveMeasurement(
  projectId: number,
  userId: number,
  body: {
    date: Date;
    trade: string;
    title: string;
    unit: string;
    unitPrice: number;
    rooms: Array<{
      roomName: string;
      length?: number | null;
      width?: number | null;
      quantity?: number | null;
    }>;
    extras?: Array<{ description: string; amount: number }>;
    notes?: string | null;
    addToProjectCosts?: boolean;
  },
) {
  const calculated = calculate(body);
  if (!calculated) return null;
  return db.transaction(async (tx) => {
    const [measurement] = await tx.insert(siteMeasurementsTable).values({
      projectId,
      date: body.date.toISOString().slice(0, 10),
      trade: body.trade.trim(),
      title: body.title.trim(),
      unit: body.unit,
      unitPrice: String(round3(body.unitPrice)),
      rooms: calculated.rooms,
      extras: calculated.extras,
      notes: body.notes?.trim() || null,
      totalQuantity: String(calculated.totalQuantity),
      extrasTotal: String(calculated.extrasTotal),
      total: String(calculated.total),
      createdBy: userId,
    }).returning();
    if (!measurement) throw new Error("تعذر حفظ القياس");
    if (!body.addToProjectCosts) return measurement;

    const [cost] = await tx.insert(costsTable).values({
      date: measurement.date,
      projectId,
      amount: String(calculated.total),
      description: `قياس ${measurement.trade} — ${measurement.title}`,
      category: "other",
      movedToCosts: true,
      transferSourceType: "site_measurement",
      transferSourceId: measurement.id,
      createdBy: userId,
    }).returning();
    if (!cost) throw new Error("تعذر إضافة قيمة القياس إلى مصاريف المشروع");
    const [linkedMeasurement] = await tx.update(siteMeasurementsTable)
      .set({ costId: cost.id, updatedAt: new Date() })
      .where(eq(siteMeasurementsTable.id, measurement.id))
      .returning();
    return linkedMeasurement!;
  });
}

router.get(
  "/projects/:id/site-measurements",
  requireAuth,
  requireRole("manager", "site_engineer"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = Number(req.params["id"]);
    if (!Number.isInteger(projectId) || projectId <= 0 || !(await canAccessProject(req.user!, projectId))) {
      res.status(403).json({ message: "لا تملك صلاحية الاطلاع على قياسات هذا المشروع" });
      return;
    }
    const rows = await db.select()
      .from(siteMeasurementsTable)
      .where(eq(siteMeasurementsTable.projectId, projectId))
      .orderBy(desc(siteMeasurementsTable.date), desc(siteMeasurementsTable.id));
    res.json(await Promise.all(rows.map(toApiMeasurement)));
  },
);

router.post(
  "/projects/:id/site-measurements",
  requireAuth,
  requireRole("site_engineer"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = Number(req.params["id"]);
    const parsed = CreateSiteMeasurementBody.safeParse(req.body);
    if (!Number.isInteger(projectId) || projectId <= 0 || !parsed.success) {
      res.status(400).json({ message: "بيانات القياس غير صالحة" });
      return;
    }
    if (!(await canAccessProject(req.user!, projectId))) {
      res.status(403).json({ message: "هذا المشروع غير مخصص لك" });
      return;
    }
    const [project] = await db.select({ status: projectsTable.status })
      .from(projectsTable).where(eq(projectsTable.id, projectId));
    if (!project || project.status !== "active") {
      res.status(400).json({ message: "يمكن إدخال القياسات على المشاريع النشطة فقط" });
      return;
    }
    const saved = await saveMeasurement(projectId, req.user!.id, parsed.data);
    if (!saved) {
      res.status(400).json({ message: "تحقق من الأبعاد والكميات والأسعار؛ يجب أن تكون القيم موجبة وصالحة" });
      return;
    }
    await addLog(req.user!.id, "create", "site_measurement", saved.id, `قياس ${saved.trade}: ${saved.title}`);
    if (saved.costId) {
      await addLog(req.user!.id, "create", "cost", saved.costId, `إضافة تكلفة من قياس ${saved.trade}: ${saved.title}`);
    }
    res.status(201).json(await toApiMeasurement(saved));
  },
);

router.patch(
  "/site-measurements/:id",
  requireAuth,
  requireRole("site_engineer"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    const parsed = UpdateSiteMeasurementBody.safeParse(req.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ message: "بيانات القياس غير صالحة" });
      return;
    }
    const [existing] = await db.select().from(siteMeasurementsTable).where(eq(siteMeasurementsTable.id, id));
    if (!existing) {
      res.status(404).json({ message: "القياس غير موجود" });
      return;
    }
    if (existing.createdBy !== req.user!.id || !(await canAccessProject(req.user!, existing.projectId))) {
      res.status(403).json({ message: "يمكنك تعديل قياساتك في المشاريع المخصصة لك فقط" });
      return;
    }
    if (existing.costId !== null) {
      res.status(409).json({ message: "لا يمكن تعديل قياس أضيف بالفعل إلى مصاريف المشروع" });
      return;
    }
    const calculated = calculate(parsed.data);
    if (!calculated) {
      res.status(400).json({ message: "تحقق من الأبعاد والكميات والأسعار؛ يجب أن تكون القيم موجبة وصالحة" });
      return;
    }
    const updated = await db.transaction(async (tx) => {
      const [measurement] = await tx.update(siteMeasurementsTable).set({
        date: parsed.data.date.toISOString().slice(0, 10),
        trade: parsed.data.trade.trim(),
        title: parsed.data.title.trim(),
        unit: parsed.data.unit,
        unitPrice: String(round3(parsed.data.unitPrice)),
        rooms: calculated.rooms,
        extras: calculated.extras,
        notes: parsed.data.notes?.trim() || null,
        totalQuantity: String(calculated.totalQuantity),
        extrasTotal: String(calculated.extrasTotal),
        total: String(calculated.total),
        updatedAt: new Date(),
      }).where(and(eq(siteMeasurementsTable.id, id), isNull(siteMeasurementsTable.costId))).returning();
      if (!measurement) return null;
      if (!parsed.data.addToProjectCosts) return measurement;
      const [cost] = await tx.insert(costsTable).values({
        date: measurement.date,
        projectId: measurement.projectId,
        amount: String(calculated.total),
        description: `قياس ${measurement.trade} — ${measurement.title}`,
        category: "other",
        movedToCosts: true,
        transferSourceType: "site_measurement",
        transferSourceId: measurement.id,
        createdBy: req.user!.id,
      }).returning();
      if (!cost) throw new Error("تعذر إضافة قيمة القياس إلى مصاريف المشروع");
      const [linked] = await tx.update(siteMeasurementsTable)
        .set({ costId: cost.id, updatedAt: new Date() })
        .where(and(eq(siteMeasurementsTable.id, measurement.id), isNull(siteMeasurementsTable.costId)))
        .returning();
      return linked ?? null;
    });
    if (!updated) {
      res.status(409).json({ message: "تغير القياس أو رُبط بمصروف أثناء التعديل؛ حدّث القائمة وحاول مجددًا" });
      return;
    }
    await addLog(req.user!.id, "update", "site_measurement", id, `تعديل قياس: ${updated.title}`);
    if (updated.costId) {
      await addLog(req.user!.id, "create", "cost", updated.costId, `إضافة تكلفة من قياس ${updated.trade}: ${updated.title}`);
    }
    res.json(await toApiMeasurement(updated));
  },
);

router.delete(
  "/site-measurements/:id",
  requireAuth,
  requireRole("site_engineer"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ message: "معرف القياس غير صالح" });
      return;
    }
    const [existing] = await db.select().from(siteMeasurementsTable).where(eq(siteMeasurementsTable.id, id));
    if (!existing) {
      res.status(404).json({ message: "القياس غير موجود" });
      return;
    }
    if (existing.createdBy !== req.user!.id || !(await canAccessProject(req.user!, existing.projectId))) {
      res.status(403).json({ message: "يمكنك حذف قياساتك في المشاريع المخصصة لك فقط" });
      return;
    }
    if (existing.costId !== null) {
      res.status(409).json({ message: "لا يمكن حذف قياس أضيف بالفعل إلى مصاريف المشروع" });
      return;
    }
    await db.delete(siteMeasurementsTable)
      .where(and(eq(siteMeasurementsTable.id, id), isNull(siteMeasurementsTable.costId)));
    await addLog(req.user!.id, "delete", "site_measurement", id, `حذف قياس: ${existing.title}`);
    res.json({ ok: true });
  },
);

export default router;
