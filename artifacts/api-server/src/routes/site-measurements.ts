import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  costsTable,
  craftsmenTable,
  db,
  projectsTable,
  siteMeasurementsTable,
  type LegacySiteMeasurementRoom,
  type SiteMeasurementItem,
  type SiteMeasurementMethod,
} from "@workspace/db";
import {
  CreateSiteMeasurementBody,
  ManagerUpdateSiteMeasurementBody,
  PriceSiteMeasurementBody,
  UpdateSiteMeasurementBody,
} from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();
const MAX_FINANCIAL_VALUE = 999_999_999;

type MeasurementInput = {
  date: Date;
  trade: string;
  title: string;
  items: Array<{
    name: string;
    method: SiteMeasurementMethod;
    length?: number | null;
    width?: number | null;
    height?: number | null;
    quantity?: number | null;
    repeat?: number;
    deduction?: number;
    unitPrice: number;
  }>;
  extras?: Array<{ description: string; amount: number }>;
  notes?: string | null;
  craftsmanId?: number | null;
  addToProjectCosts?: boolean;
};

type CalculatedMeasurement = {
  items: SiteMeasurementItem[];
  itemsTotal: number;
  totalQuantity: number;
  sharedUnit: string;
  sharedUnitPrice: number;
  extras: Array<{ description: string; amount: number }>;
  extrasTotal: number;
  total: number;
};

const METHOD_UNITS: Record<SiteMeasurementMethod, string> = {
  room_walls: "m2",
  facade: "m2",
  area: "m2",
  floor_skirting: "m2",
  wet_room: "m2",
  volume: "m3",
  linear: "linear_meter",
  count: "piece",
  lump_sum: "lump_sum",
  bone_terrace: "m2",
  stair_steps: "linear_meter",
};

/** Which dimensions each method needs. Unused dimensions must be empty. */
const METHOD_DIMENSIONS: Record<SiteMeasurementMethod, { length: boolean; width: boolean; height: boolean; quantity: boolean }> = {
  room_walls: { length: true, width: true, height: true, quantity: false },
  facade: { length: true, width: false, height: true, quantity: false },
  area: { length: true, width: true, height: false, quantity: false },
  floor_skirting: { length: true, width: true, height: false, quantity: false },
  wet_room: { length: true, width: true, height: true, quantity: false },
  volume: { length: true, width: true, height: true, quantity: false },
  linear: { length: true, width: false, height: false, quantity: false },
  count: { length: false, width: false, height: false, quantity: true },
  lump_sum: { length: false, width: false, height: false, quantity: true },
  bone_terrace: { length: true, width: true, height: false, quantity: false },
  stair_steps: { length: true, width: false, height: false, quantity: true },
};

/** Floors of rooms without wall tiles are paid at 1.5 × the area, replacing skirting work. */
export const FLOOR_SKIRTING_FACTOR = 1.5;

function round3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function baseQuantity(method: SiteMeasurementMethod, l: number, w: number, h: number, q: number): number {
  switch (method) {
    case "room_walls": return 2 * (l + w) * h;
    case "facade": return l * h;
    case "area": return l * w;
    case "floor_skirting": return l * w * FLOOR_SKIRTING_FACTOR;
    case "wet_room": return l * w + 2 * (l + w) * h;
    case "bone_terrace": return (2 / 3) * l * w;
    case "stair_steps": return l * q;
    case "volume": return l * w * h;
    case "linear": return l;
    case "count":
    case "lump_sum": return q;
  }
}

function calculate(input: MeasurementInput): CalculatedMeasurement | null {
  const items: SiteMeasurementItem[] = [];
  for (const raw of input.items) {
    const name = raw.name.trim();
    if (!name) return null;
    const needs = METHOD_DIMENSIONS[raw.method];
    if (!needs) return null;
    const dims = {
      length: raw.length ?? null,
      width: raw.width ?? null,
      height: raw.height ?? null,
      quantity: raw.quantity ?? null,
    };
    for (const key of ["length", "width", "height", "quantity"] as const) {
      const value = dims[key];
      if (needs[key]) {
        if (value === null || !Number.isFinite(value) || value <= 0) return null;
      } else {
        dims[key] = null;
      }
    }
    const usesRepeat = raw.method !== "count" && raw.method !== "lump_sum"
      && raw.method !== "bone_terrace" && raw.method !== "stair_steps";
    const repeat = usesRepeat ? raw.repeat ?? 1 : 1;
    const deduction = METHOD_UNITS[raw.method] === "m2" ? raw.deduction ?? 0 : 0;
    if (!Number.isFinite(repeat) || repeat <= 0 || !Number.isFinite(deduction) || deduction < 0) return null;
    const unitPrice = raw.unitPrice;
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > MAX_FINANCIAL_VALUE) return null;

    const quantity = baseQuantity(
      raw.method,
      dims.length ?? 0,
      dims.width ?? 0,
      dims.height ?? 0,
      dims.quantity ?? 0,
    ) * repeat - deduction;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_FINANCIAL_VALUE) return null;
    const calculatedQuantity = round3(quantity);
    const amount = round3(calculatedQuantity * unitPrice);
    if (amount > MAX_FINANCIAL_VALUE) return null;
    items.push({
      name,
      method: raw.method,
      ...dims,
      repeat: round3(repeat),
      deduction: round3(deduction),
      unit: METHOD_UNITS[raw.method],
      calculatedQuantity,
      unitPrice: round3(unitPrice),
      amount,
    });
  }
  if (items.length === 0) return null;

  const extras = (input.extras ?? []).map((extra) => ({
    description: extra.description.trim(),
    amount: round3(extra.amount),
  }));
  if (extras.some((extra) => !extra.description || !Number.isFinite(extra.amount) || extra.amount < 0)) return null;
  const itemsTotal = round3(items.reduce((sum, item) => sum + item.amount, 0));
  const extrasTotal = round3(extras.reduce((sum, extra) => sum + extra.amount, 0));
  const total = round3(itemsTotal + extrasTotal);
  if (total > MAX_FINANCIAL_VALUE) return null;
  const units = new Set(items.map((item) => item.unit));
  const prices = new Set(items.map((item) => item.unitPrice));
  return {
    items,
    itemsTotal,
    totalQuantity: round3(items.reduce((sum, item) => sum + item.calculatedQuantity, 0)),
    sharedUnit: units.size === 1 ? items[0]!.unit : "mixed",
    sharedUnitPrice: prices.size === 1 ? items[0]!.unitPrice : 0,
    extras,
    extrasTotal,
    total,
  };
}

const LEGACY_METHODS: Record<string, SiteMeasurementMethod> = {
  m2: "area",
  linear_meter: "linear",
  piece: "count",
  lump_sum: "lump_sum",
};

function isLegacyRoom(value: SiteMeasurementItem | LegacySiteMeasurementRoom): value is LegacySiteMeasurementRoom {
  return "roomName" in value;
}

/** Older measurements stored one unit/price per record; present them in the item shape without rewriting them. */
function normalizeItems(row: typeof siteMeasurementsTable.$inferSelect): SiteMeasurementItem[] {
  const unitPrice = Number(row.unitPrice);
  return row.rooms.map((entry) => {
    if (!isLegacyRoom(entry)) return entry;
    const method = LEGACY_METHODS[row.unit] ?? "lump_sum";
    return {
      name: entry.roomName,
      method,
      length: entry.length,
      width: entry.width,
      height: null,
      quantity: entry.quantity,
      repeat: 1,
      deduction: 0,
      unit: METHOD_UNITS[method],
      calculatedQuantity: entry.calculatedQuantity,
      unitPrice,
      amount: round3(entry.calculatedQuantity * unitPrice),
    };
  });
}

async function canAccessProject(user: NonNullable<AuthedRequest["user"]>, projectId: number): Promise<boolean> {
  if (user.role === "manager") return true;
  if (user.role !== "site_engineer") return false;
  return (await getUserProjectIds(user.id)).includes(projectId);
}

async function toApiMeasurements(rows: Array<typeof siteMeasurementsTable.$inferSelect>): Promise<Array<Record<string, unknown>>> {
  if (rows.length === 0) return [];
  const projectIds = [...new Set(rows.map((row) => row.projectId))];
  const craftsmanIds = [...new Set(rows.map((row) => row.craftsmanId).filter((id): id is number => id !== null))];
  const [projects, craftsmen] = await Promise.all([
    db.select({ id: projectsTable.id, name: projectsTable.name }).from(projectsTable).where(inArray(projectsTable.id, projectIds)),
    craftsmanIds.length
      ? db.select({ id: craftsmenTable.id, name: craftsmenTable.name }).from(craftsmenTable).where(inArray(craftsmenTable.id, craftsmanIds))
      : Promise.resolve([] as Array<{ id: number; name: string }>),
  ]);
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const craftsmanNames = new Map(craftsmen.map((craftsman) => [craftsman.id, craftsman.name]));
  return rows.map((row) => {
    const items = normalizeItems(row);
    const extrasTotal = Number(row.extrasTotal);
    return {
      id: row.id,
      projectId: row.projectId,
      projectName: projectNames.get(row.projectId) ?? "مشروع",
      date: row.date,
      trade: row.trade,
      title: row.title,
      items,
      extras: row.extras,
      notes: row.notes,
      itemsTotal: round3(Number(row.total) - extrasTotal),
      extrasTotal,
      total: Number(row.total),
      craftsmanId: row.craftsmanId,
      craftsmanName: row.craftsmanId === null ? null : craftsmanNames.get(row.craftsmanId) ?? null,
      costId: row.costId,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

async function toApiMeasurement(row: typeof siteMeasurementsTable.$inferSelect): Promise<Record<string, unknown>> {
  return (await toApiMeasurements([row]))[0]!;
}

async function craftsmanIsUsable(craftsmanId: number | null | undefined): Promise<boolean> {
  if (craftsmanId == null) return true;
  const [craftsman] = await db.select({ active: craftsmenTable.active })
    .from(craftsmenTable).where(eq(craftsmenTable.id, craftsmanId));
  return Boolean(craftsman?.active);
}

function measurementColumns(body: MeasurementInput, calculated: CalculatedMeasurement) {
  return {
    date: body.date.toISOString().slice(0, 10),
    trade: body.trade.trim(),
    title: body.title.trim(),
    unit: calculated.sharedUnit,
    unitPrice: String(calculated.sharedUnitPrice),
    rooms: calculated.items,
    extras: calculated.extras,
    notes: body.notes?.trim() || null,
    totalQuantity: String(calculated.totalQuantity),
    extrasTotal: String(calculated.extrasTotal),
    total: String(calculated.total),
    craftsmanId: body.craftsmanId ?? null,
  };
}

/** Posts the measurement total once: to the craftsman's account when one is chosen, and always to project costs. */
function costValues(measurement: typeof siteMeasurementsTable.$inferSelect, userId: number) {
  const hasCraftsman = measurement.craftsmanId !== null;
  return {
    date: measurement.date,
    projectId: measurement.projectId,
    amount: measurement.total,
    description: `كيل ${measurement.trade} — ${measurement.title}`,
    category: hasCraftsman ? "other_craftsman" : "other",
    craftsmanId: measurement.craftsmanId,
    movedToCosts: true,
    transferSourceType: "site_measurement",
    transferSourceId: measurement.id,
    createdBy: userId,
  };
}

const INVALID_VALUES_MESSAGE = "تحقق من الأبعاد والكميات؛ يجب أن تكون القيم موجبة وأن تكون الكمية بعد الخصم أكبر من صفر";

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
    res.json(await toApiMeasurements(rows));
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
      res.status(400).json({ message: "بيانات الكيل غير صالحة" });
      return;
    }
    if (!(await canAccessProject(req.user!, projectId))) {
      res.status(403).json({ message: "هذا المشروع غير مخصص لك" });
      return;
    }
    const [project] = await db.select({ status: projectsTable.status })
      .from(projectsTable).where(eq(projectsTable.id, projectId));
    if (!project || project.status !== "active") {
      res.status(400).json({ message: "يمكن إدخال الأكيال على المشاريع النشطة فقط" });
      return;
    }
    if (!(await craftsmanIsUsable(parsed.data.craftsmanId))) {
      res.status(400).json({ message: "الصنايعي المختار غير موجود أو غير فعال" });
      return;
    }
    const engineerInput: MeasurementInput = {
      ...parsed.data,
      items: parsed.data.items.map((item) => ({ ...item, unitPrice: 0 })),
      addToProjectCosts: false,
    };
    const calculated = calculate(engineerInput);
    if (!calculated) {
      res.status(400).json({ message: INVALID_VALUES_MESSAGE });
      return;
    }
    const saved = await db.transaction(async (tx) => {
      const [measurement] = await tx.insert(siteMeasurementsTable).values({
        projectId,
        ...measurementColumns(engineerInput, calculated),
        createdBy: req.user!.id,
      }).returning();
      if (!measurement) throw new Error("تعذر حفظ الكيل");
      return measurement;
    });
    await addLog(req.user!.id, "create", "site_measurement", saved.id, `كيل ${saved.trade}: ${saved.title}`);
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
      res.status(400).json({ message: "بيانات الكيل غير صالحة" });
      return;
    }
    const [existing] = await db.select().from(siteMeasurementsTable).where(eq(siteMeasurementsTable.id, id));
    if (!existing) {
      res.status(404).json({ message: "الكيل غير موجود" });
      return;
    }
    if (existing.createdBy !== req.user!.id || !(await canAccessProject(req.user!, existing.projectId))) {
      res.status(403).json({ message: "يمكنك تعديل أكيالك في المشاريع المخصصة لك فقط" });
      return;
    }
    if (existing.costId !== null) {
      res.status(409).json({ message: "لا يمكن تعديل كيل رُحّل بالفعل إلى المصاريف أو حساب الصنايعي" });
      return;
    }
    if (!(await craftsmanIsUsable(parsed.data.craftsmanId))) {
      res.status(400).json({ message: "الصنايعي المختار غير موجود أو غير فعال" });
      return;
    }
    const existingItems = normalizeItems(existing);
    const engineerInput: MeasurementInput = {
      ...parsed.data,
      items: parsed.data.items.map((item) => ({
        ...item,
        unitPrice: existingItems.find((prior) => prior.name === item.name && prior.method === item.method)?.unitPrice ?? 0,
      })),
      addToProjectCosts: false,
    };
    const calculated = calculate(engineerInput);
    if (!calculated) {
      res.status(400).json({ message: INVALID_VALUES_MESSAGE });
      return;
    }
    const updated = await db.transaction(async (tx) => {
      const [measurement] = await tx.update(siteMeasurementsTable).set({
        ...measurementColumns(engineerInput, calculated),
        updatedAt: new Date(),
      }).where(and(eq(siteMeasurementsTable.id, id), isNull(siteMeasurementsTable.costId))).returning();
      if (!measurement) return null;
      return measurement;
    });
    if (!updated) {
      res.status(409).json({ message: "تغير الكيل أو رُحّل أثناء التعديل؛ حدّث القائمة وحاول مجددًا" });
      return;
    }
    await addLog(req.user!.id, "update", "site_measurement", id, `تعديل كيل: ${updated.title}`);
    res.json(await toApiMeasurement(updated));
  },
);

router.patch(
  "/site-measurements/:id/manager",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    const parsed = ManagerUpdateSiteMeasurementBody.safeParse(req.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ message: "بيانات تعديل الكيل غير صالحة" });
      return;
    }
    if (parsed.data.craftsmanId !== undefined && !(await craftsmanIsUsable(parsed.data.craftsmanId))) {
      res.status(400).json({ message: "الصنايعي المختار غير موجود أو غير فعال" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(siteMeasurementsTable)
        .where(eq(siteMeasurementsTable.id, id))
        .for("update");
      if (!existing) return { error: "not_found" as const };

      let linkedCost: typeof costsTable.$inferSelect | null = null;
      if (existing.costId !== null) {
        const [cost] = await tx.select().from(costsTable)
          .where(and(
            eq(costsTable.id, existing.costId),
            eq(costsTable.transferSourceType, "site_measurement"),
            eq(costsTable.transferSourceId, id),
          ))
          .for("update");
        if (!cost) return { error: "linked_cost_missing" as const };
        linkedCost = cost;
      }

      const submitted = parsed.data;
      const managerInput: MeasurementInput = {
        ...submitted,
        craftsmanId: submitted.craftsmanId === undefined ? existing.craftsmanId : submitted.craftsmanId,
        items: submitted.items.map((item) => ({
          ...item,
          // A pending measurement remains unpriced until the manager explicitly uses pricing.
          unitPrice: existing.costId === null ? 0 : item.unitPrice,
        })),
        addToProjectCosts: false,
      };
      if (existing.costId !== null && managerInput.items.some((item) =>
        !Number.isFinite(item.unitPrice) || item.unitPrice <= 0 || item.unitPrice > MAX_FINANCIAL_VALUE
      )) {
        return { error: "invalid_price" as const };
      }
      const calculated = calculate(managerInput);
      if (!calculated) return { error: "invalid_values" as const };
      if (existing.costId !== null && (calculated.total <= 0 || calculated.total > MAX_FINANCIAL_VALUE)) {
        return { error: "invalid_total" as const };
      }

      const [updated] = await tx.update(siteMeasurementsTable)
        .set({
          ...measurementColumns(managerInput, calculated),
          craftsmanId: managerInput.craftsmanId ?? null,
          updatedAt: new Date(),
        })
        .where(eq(siteMeasurementsTable.id, id))
        .returning();
      if (!updated) return { error: "conflict" as const };

      if (linkedCost) {
        const [costUpdated] = await tx.update(costsTable)
          .set({
            date: updated.date,
            amount: String(calculated.total),
            description: `كيل ${updated.trade} — ${updated.title}`,
            category: updated.craftsmanId === null ? "other" : "other_craftsman",
            craftsmanId: updated.craftsmanId,
          })
          .where(and(
            eq(costsTable.id, linkedCost.id),
            eq(costsTable.transferSourceType, "site_measurement"),
            eq(costsTable.transferSourceId, id),
          ))
          .returning({ id: costsTable.id });
        if (!costUpdated) throw new Error("تعذر تحديث المصروف المرتبط بالكيل");
      }
      return { measurement: updated, costId: linkedCost?.id ?? null };
    });

    if ("error" in result) {
      if (result.error === "not_found") {
        res.status(404).json({ message: "الكيل غير موجود" });
        return;
      }
      if (result.error === "linked_cost_missing") {
        res.status(409).json({ message: "تعذر العثور على المصروف المرتبط؛ لم يتم حفظ أي تعديل" });
        return;
      }
      if (result.error === "invalid_price" || result.error === "invalid_total") {
        res.status(400).json({ message: "تأكد من إدخال سعر أكبر من صفر لكل بند مرحّل وأن الإجمالي ضمن الحد المسموح" });
        return;
      }
      if (result.error === "invalid_values") {
        res.status(400).json({ message: INVALID_VALUES_MESSAGE });
        return;
      }
      res.status(409).json({ message: "تغير الكيل أثناء التعديل؛ حدّث القائمة وحاول مجددًا" });
      return;
    }

    await addLog(req.user!.id, "update", "site_measurement", id, `تعديل المدير للكيل: ${result.measurement.title}`);
    if (result.costId !== null) {
      await addLog(req.user!.id, "update", "cost", result.costId, `تحديث المصروف المرتبط بالكيل: ${result.measurement.title}`);
    }
    res.json(await toApiMeasurement(result.measurement));
  },
);

router.patch(
  "/site-measurements/:id/pricing",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    const parsed = PriceSiteMeasurementBody.safeParse(req.body);
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ message: "بيانات أسعار الكيل غير صالحة" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(siteMeasurementsTable)
        .where(eq(siteMeasurementsTable.id, id))
        .for("update");
      if (!existing) return { error: "not_found" as const };
      if (existing.costId !== null) return { error: "already_posted" as const };

      const currentItems = normalizeItems(existing);
      if (parsed.data.unitPrices.length !== currentItems.length) return { error: "price_count" as const };
      if (parsed.data.unitPrices.some((price) => !Number.isFinite(price) || price <= 0 || price > MAX_FINANCIAL_VALUE)) {
        return { error: "invalid_price" as const };
      }

      const pricedItems = currentItems.map((item, index) => {
        const unitPrice = round3(parsed.data.unitPrices[index]!);
        return {
          ...item,
          unitPrice,
          amount: round3(item.calculatedQuantity * unitPrice),
        };
      });
      const total = round3(pricedItems.reduce((sum, item) => sum + item.amount, 0) + Number(existing.extrasTotal));
      if (!Number.isFinite(total) || total <= 0 || total > MAX_FINANCIAL_VALUE) {
        return { error: "invalid_total" as const };
      }
      const units = new Set(pricedItems.map((item) => item.unit));
      const prices = new Set(pricedItems.map((item) => item.unitPrice));
      const [priced] = await tx.update(siteMeasurementsTable).set({
        rooms: pricedItems,
        unit: units.size === 1 ? pricedItems[0]!.unit : "mixed",
        unitPrice: prices.size === 1 ? String(pricedItems[0]!.unitPrice) : "0",
        total: String(total),
        updatedAt: new Date(),
      }).where(and(eq(siteMeasurementsTable.id, id), isNull(siteMeasurementsTable.costId))).returning();
      if (!priced) return { error: "already_posted" as const };

      const [cost] = await tx.insert(costsTable).values(costValues(priced, req.user!.id)).returning();
      if (!cost) throw new Error("تعذر ترحيل قيمة الكيل");
      const [linked] = await tx.update(siteMeasurementsTable)
        .set({ costId: cost.id, updatedAt: new Date() })
        .where(and(eq(siteMeasurementsTable.id, id), isNull(siteMeasurementsTable.costId)))
        .returning();
      if (!linked) throw new Error("تغير الكيل أثناء التسعير");
      return { measurement: linked, costId: cost.id };
    });

    if ("error" in result) {
      if (result.error === "not_found") {
        res.status(404).json({ message: "الكيل غير موجود" });
        return;
      }
      if (result.error === "already_posted") {
        res.status(409).json({ message: "تم تسعير هذا الكيل وترحيله مسبقًا" });
        return;
      }
      if (result.error === "price_count") {
        res.status(400).json({ message: "أدخل سعرًا إفراديًا لكل بند في الكيل" });
        return;
      }
      res.status(400).json({ message: "يجب أن تكون الأسعار أكبر من صفر وأن يكون إجمالي الكيل ضمن الحد المسموح" });
      return;
    }

    await addLog(req.user!.id, "update", "site_measurement", id, `تسعير وترحيل كيل: ${result.measurement.title}`);
    await addLog(req.user!.id, "create", "cost", result.costId, `ترحيل كيل ${result.measurement.trade}: ${result.measurement.title}`);
    res.json(await toApiMeasurement(result.measurement));
  },
);

router.delete(
  "/site-measurements/:id",
  requireAuth,
  requireRole("site_engineer"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ message: "معرف الكيل غير صالح" });
      return;
    }
    const [existing] = await db.select().from(siteMeasurementsTable).where(eq(siteMeasurementsTable.id, id));
    if (!existing) {
      res.status(404).json({ message: "الكيل غير موجود" });
      return;
    }
    if (existing.createdBy !== req.user!.id || !(await canAccessProject(req.user!, existing.projectId))) {
      res.status(403).json({ message: "يمكنك حذف أكيالك في المشاريع المخصصة لك فقط" });
      return;
    }
    if (existing.costId !== null) {
      res.status(409).json({ message: "لا يمكن حذف كيل رُحّل بالفعل إلى المصاريف أو حساب الصنايعي" });
      return;
    }
    const [deleted] = await db.delete(siteMeasurementsTable)
      .where(and(eq(siteMeasurementsTable.id, id), isNull(siteMeasurementsTable.costId)))
      .returning({ id: siteMeasurementsTable.id });
    if (!deleted) {
      res.status(409).json({ message: "رُحّل الكيل أثناء الحذف؛ حدّث القائمة" });
      return;
    }
    await addLog(req.user!.id, "delete", "site_measurement", id, `حذف كيل: ${existing.title}`);
    res.json({ ok: true });
  },
);

export default router;
