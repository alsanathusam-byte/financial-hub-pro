import { Router, type IRouter, type Response } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  costsTable,
  projectsTable,
  warehouseIssueItemsTable,
  warehouseIssuesTable,
  warehouseMaterialsTable,
  warehouseReceiptItemsTable,
  warehouseReceiptsTable,
} from "@workspace/db";
import {
  CreateWarehouseIssueBody,
  CreateWarehouseReceiptBody,
  UpdateWarehouseIssueBody,
  UpdateWarehouseReceiptBody,
} from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";
import { WAREHOUSE_LOCK } from "../lib/warehouse";

const router: IRouter = Router();
const MISMATCH_TOLERANCE = 0.01;

type MaterialSummary = {
  id: number;
  name: string;
  unitPrice: number;
  totalReceived: number;
  totalIssued: number;
  available: number;
  threshold: number;
  lowStock: boolean;
  active: boolean;
  updatedAt: string;
};

type WarehouseMovementItem = {
  itemName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
};

type WarehouseMovement = {
  id: number;
  type: "receipt" | "issue";
  date: string;
  amount: number;
  label: string;
  supplierName: string | null;
  projectId: number | null;
  projectName: string | null;
  itemCount: number;
  items: WarehouseMovementItem[];
  createdAt: string;
};

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function materialSummary(
  material: typeof warehouseMaterialsTable.$inferSelect,
  totalReceived: number,
  totalIssued: number,
): MaterialSummary {
  const received = round(totalReceived);
  const issued = round(totalIssued);
  const available = round(received - issued);
  const threshold = round(received * 0.1);
  return {
    id: material.id,
    name: material.name,
    unitPrice: Number(material.unitPrice),
    totalReceived: received,
    totalIssued: issued,
    available,
    threshold,
    lowStock: received > 0 && available <= threshold,
    active: material.active,
    updatedAt: material.updatedAt.toISOString(),
  };
}

async function getMaterialSummaries(client: any): Promise<MaterialSummary[]> {
  const materials = await client
    .select()
    .from(warehouseMaterialsTable)
    .where(eq(warehouseMaterialsTable.active, true))
    .orderBy(asc(warehouseMaterialsTable.name));
  const receipts = await client.select().from(warehouseReceiptItemsTable);
  const issues = await client.select().from(warehouseIssueItemsTable);
  const receivedByMaterial = new Map<number, number>();
  const issuedByMaterial = new Map<number, number>();
  for (const item of receipts) {
    receivedByMaterial.set(item.materialId, (receivedByMaterial.get(item.materialId) ?? 0) + Number(item.quantity));
  }
  for (const item of issues) {
    issuedByMaterial.set(item.materialId, (issuedByMaterial.get(item.materialId) ?? 0) + Number(item.quantity));
  }
  return materials.map((material: typeof warehouseMaterialsTable.$inferSelect) =>
    materialSummary(material, receivedByMaterial.get(material.id) ?? 0, issuedByMaterial.get(material.id) ?? 0),
  );
}

export async function getWarehouseMovements(client: any): Promise<{
  movements: WarehouseMovement[];
  totalReceivedAmount: number;
  totalIssuedAmount: number;
}> {
  const [receipts, receiptItems, issues, issueItems] = await Promise.all([
    client.select().from(warehouseReceiptsTable),
    client.select().from(warehouseReceiptItemsTable),
    client
      .select({
        issue: warehouseIssuesTable,
        projectName: projectsTable.name,
      })
      .from(warehouseIssuesTable)
      .leftJoin(projectsTable, eq(projectsTable.id, warehouseIssuesTable.projectId)),
    client.select().from(warehouseIssueItemsTable),
  ]);
  const receiptItemsByReceipt = new Map<number, typeof warehouseReceiptItemsTable.$inferSelect[]>();
  for (const item of receiptItems) {
    const current = receiptItemsByReceipt.get(item.receiptId) ?? [];
    current.push(item);
    receiptItemsByReceipt.set(item.receiptId, current);
  }
  const issueItemsByIssue = new Map<number, typeof warehouseIssueItemsTable.$inferSelect[]>();
  for (const item of issueItems) {
    const current = issueItemsByIssue.get(item.issueId) ?? [];
    current.push(item);
    issueItemsByIssue.set(item.issueId, current);
  }

  const receiptMovements: WarehouseMovement[] = receipts.map((receipt: typeof warehouseReceiptsTable.$inferSelect) => {
    const items = receiptItemsByReceipt.get(receipt.id) ?? [];
    return {
      id: receipt.id,
      type: "receipt",
      date: receipt.date,
      amount: round(items.reduce((total, item) => total + Number(item.calculatedTotal ?? 0), 0)),
      label: receipt.receiptType === "supplier_order" ? "طلبية مورد" : "توريد فاتورة",
      supplierName: receipt.supplierName,
      projectId: null,
      projectName: null,
      itemCount: items.length,
      items: items.map((item) => ({
        itemName: item.itemName,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        totalAmount: Number(item.calculatedTotal ?? 0),
      })),
      createdAt: receipt.createdAt.toISOString(),
    };
  });
  const issueMovements: WarehouseMovement[] = issues.map((row: {
    issue: typeof warehouseIssuesTable.$inferSelect;
    projectName: string | null;
  }) => {
    const items = issueItemsByIssue.get(row.issue.id) ?? [];
    return {
      id: row.issue.id,
      type: "issue",
      date: row.issue.date,
      amount: Number(row.issue.totalAmount),
      label: "صرف إلى مشروع",
      supplierName: null,
      projectId: row.issue.projectId,
      projectName: row.projectName,
      itemCount: items.length,
      items: items.map((item) => ({
        itemName: item.itemName,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        totalAmount: Number(item.totalPrice),
      })),
      createdAt: row.issue.createdAt.toISOString(),
    };
  });
  const movements = [...receiptMovements, ...issueMovements]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, 100);
  return {
    movements,
    totalReceivedAmount: round(receiptMovements.reduce((total, movement) => total + movement.amount, 0)),
    totalIssuedAmount: round(issueMovements.reduce((total, movement) => total + movement.amount, 0)),
  };
}

function issueResponse(
  issue: typeof warehouseIssuesTable.$inferSelect,
  costId: number,
  projectName: string,
  items: Array<typeof warehouseIssueItemsTable.$inferSelect>,
) {
  return {
    id: issue.id,
    projectId: issue.projectId,
    projectName,
    date: issue.date,
    totalAmount: Number(issue.totalAmount),
    costId,
    items: items.map((item) => ({
      id: item.id,
      materialId: item.materialId,
      itemName: item.itemName,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      totalPrice: Number(item.totalPrice),
    })),
    createdBy: issue.createdBy,
    createdAt: issue.createdAt.toISOString(),
  };
}

type NormalizedReceiptItem = {
  itemName: string;
  normalizedName: string;
  quantity: number;
  unitPrice: number;
  printedTotal: number | null;
  calculatedTotal: number;
  difference: number | null;
  hasMismatch: boolean;
};

function normalizeReceiptItems(
  items: Array<{
    itemName: string;
    quantity: number;
    unitPrice: number;
    printedTotal?: number | null;
  }>,
): NormalizedReceiptItem[] {
  return items.map((item) => {
    const calculatedTotal = round(item.quantity * item.unitPrice);
    const printedTotal = item.printedTotal ?? null;
    const difference = printedTotal === null ? null : round(printedTotal - calculatedTotal);
    return {
      itemName: item.itemName.trim(),
      normalizedName: normalizeName(item.itemName),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      printedTotal,
      calculatedTotal,
      difference,
      hasMismatch: difference !== null && Math.abs(difference) > MISMATCH_TOLERANCE,
    };
  });
}

function insufficientStock(
  receiptItems: Array<{ materialId: number; quantity: string | number }>,
  issueItems: Array<{ materialId: number; quantity: string | number }>,
  materialNames: Map<number, string>,
) {
  const received = new Map<number, number>();
  const issued = new Map<number, number>();
  for (const item of receiptItems) {
    received.set(item.materialId, (received.get(item.materialId) ?? 0) + Number(item.quantity));
  }
  for (const item of issueItems) {
    issued.set(item.materialId, (issued.get(item.materialId) ?? 0) + Number(item.quantity));
  }
  for (const [materialId, quantity] of issued) {
    const available = round((received.get(materialId) ?? 0) - quantity);
    if (available < -MISMATCH_TOLERANCE) {
      return {
        itemName: materialNames.get(materialId) ?? "مادة غير معروفة",
        available: round(received.get(materialId) ?? 0),
        requested: round(quantity),
      };
    }
  }
  return null;
}

async function ensureReceiptMaterials(
  tx: any,
  items: NormalizedReceiptItem[],
) {
  const materialByName = new Map<string, typeof warehouseMaterialsTable.$inferSelect>();
  for (const item of items) {
    let material = materialByName.get(item.normalizedName);
    if (!material) {
      [material] = await tx
        .select()
        .from(warehouseMaterialsTable)
        .where(eq(warehouseMaterialsTable.normalizedName, item.normalizedName));
    }
    if (!material) {
      [material] = await tx
        .insert(warehouseMaterialsTable)
        .values({
          name: item.itemName,
          normalizedName: item.normalizedName,
          unitPrice: String(item.unitPrice),
        })
        .returning();
    } else {
      await tx
        .update(warehouseMaterialsTable)
        .set({ name: item.itemName, unitPrice: String(item.unitPrice), active: true, updatedAt: new Date() })
        .where(eq(warehouseMaterialsTable.id, material.id));
    }
    if (!material) throw new Error("تعذر إنشاء مادة المستودع");
    materialByName.set(item.normalizedName, material);
  }
  return items.map((item) => ({
    ...item,
    materialId: materialByName.get(item.normalizedName)!.id,
  }));
}

router.use(
  "/warehouse",
  requireAuth,
  requireRole("manager", "warehouse_keeper"),
);

router.get("/warehouse/summary", async (_req: AuthedRequest, res: Response): Promise<void> => {
  const [materials, movementSummary] = await Promise.all([
    getMaterialSummaries(db),
    getWarehouseMovements(db),
  ]);
  res.json({
    materials,
    lowStockCount: materials.filter((material) => material.lowStock).length,
    ...movementSummary,
    differenceAmount: round(movementSummary.totalReceivedAmount - movementSummary.totalIssuedAmount),
  });
});

router.delete(
  "/warehouse/materials/:id",
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(String(req.params["id"]), 10);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "معرف المادة غير صالح" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
      const [material] = await tx
        .select()
        .from(warehouseMaterialsTable)
        .where(eq(warehouseMaterialsTable.id, id));
      if (!material) return { status: "not_found" as const };
      if (!material.active) return { status: "archived" as const, material };
      const [receiptItems, issueItems] = await Promise.all([
        tx.select().from(warehouseReceiptItemsTable).where(eq(warehouseReceiptItemsTable.materialId, id)),
        tx.select().from(warehouseIssueItemsTable).where(eq(warehouseIssueItemsTable.materialId, id)),
      ]);
      const received = receiptItems.reduce((sum, item) => sum + Number(item.quantity), 0);
      const issued = issueItems.reduce((sum, item) => sum + Number(item.quantity), 0);
      const available = round(received - issued);
      if (available > MISMATCH_TOLERANCE) {
        return { status: "has_stock" as const, materialName: material.name, available };
      }
      const [archived] = await tx
        .update(warehouseMaterialsTable)
        .set({ active: false, updatedAt: new Date() })
        .where(eq(warehouseMaterialsTable.id, id))
        .returning();
      return { status: "archived" as const, material: archived! };
    });
    if (result.status === "not_found") {
      res.status(404).json({ message: "المادة غير موجودة" });
      return;
    }
    if (result.status === "has_stock") {
      res.status(409).json({
        message: `لا يمكن أرشفة المادة ${result.materialName} قبل تصريف الكمية المتبقية`,
        available: result.available,
      });
      return;
    }
    if (result.status === "archived" && result.material.active === false) {
      await addLog(req.user!.id, "update", "warehouse_material", id, `أرشفة مادة مستودع: ${result.material.name}`);
    }
    res.json({ ok: true });
  },
);

router.post("/warehouse/receipts", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateWarehouseReceiptBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات التوريد غير صالحة" });
    return;
  }

  const data = parsed.data;
  const normalizedItems = data.items.map((item) => {
    const calculatedTotal = round(item.quantity * item.unitPrice);
    const printedTotal = item.printedTotal ?? null;
    const difference = printedTotal === null ? null : round(printedTotal - calculatedTotal);
    return {
      ...item,
      itemName: item.itemName.trim(),
      normalizedName: normalizeName(item.itemName),
      calculatedTotal,
      difference,
      hasMismatch: difference !== null && Math.abs(difference) > MISMATCH_TOLERANCE,
    };
  });

  if (normalizedItems.some((item) => !item.itemName || !item.normalizedName)) {
    res.status(400).json({ message: "اسم المادة مطلوب" });
    return;
  }
  if (req.user?.role !== "manager" && normalizedItems.some((item) => item.updateMaterialPrice === true)) {
    res.status(403).json({ message: "اعتماد تغيير سعر المادة متاح للمدير فقط" });
    return;
  }
  const requestedMaterialIds = [...new Set(normalizedItems
    .map((item) => item.mergeIntoMaterialId)
    .filter((id): id is number => id !== undefined))];
  if (requestedMaterialIds.length > 0) {
    const validMaterials = await db
      .select({ id: warehouseMaterialsTable.id })
      .from(warehouseMaterialsTable)
      .where(and(inArray(warehouseMaterialsTable.id, requestedMaterialIds), eq(warehouseMaterialsTable.active, true)));
    if (validMaterials.length !== requestedMaterialIds.length) {
      res.status(400).json({ message: "المادة المحددة للدمج غير موجودة أو غير مفعّلة" });
      return;
    }
  }
  const mismatches = normalizedItems.filter((item) => item.hasMismatch);
  if (mismatches.length > 0 && !data.confirmed) {
    res.status(409).json({
      message: "توجد فروقات بين الإجمالي المطبوع والمحسوب، اطلب تأكيد المستخدم قبل الحفظ",
      requiresConfirmation: true,
      items: mismatches,
    });
    return;
  }

  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
    const [receipt] = await tx
      .insert(warehouseReceiptsTable)
      .values({
        receiptType: data.receiptType ?? "invoice",
        date: data.date,
        supplierName: data.supplierName?.trim() || null,
        invoicePhotoUrl: data.invoicePhotoUrl ?? null,
        printedTotal: data.printedTotal == null ? null : String(data.printedTotal),
        notes: data.notes?.trim() || null,
        analysisSnapshot: data.analysisSnapshot ?? null,
        createdBy: req.user!.id,
      })
      .returning();
    if (!receipt) throw new Error("تعذر حفظ سجل التوريد");

    const savedItems: Array<typeof warehouseReceiptItemsTable.$inferSelect> = [];
    for (const item of normalizedItems) {
      let [material] = item.mergeIntoMaterialId
        ? await tx
          .select()
          .from(warehouseMaterialsTable)
          .where(and(eq(warehouseMaterialsTable.id, item.mergeIntoMaterialId), eq(warehouseMaterialsTable.active, true)))
        : await tx
          .select()
          .from(warehouseMaterialsTable)
          .where(eq(warehouseMaterialsTable.normalizedName, item.normalizedName));
      if (item.mergeIntoMaterialId && !material) {
        throw new Error("المادة المحددة للدمج غير موجودة أو غير مفعّلة");
      }
      if (!material) {
        await tx.insert(warehouseMaterialsTable).values({
          name: item.itemName,
          normalizedName: item.normalizedName,
          unitPrice: String(item.unitPrice),
        });
        [material] = await tx
          .select()
          .from(warehouseMaterialsTable)
          .where(eq(warehouseMaterialsTable.normalizedName, item.normalizedName));
      } else if (item.updateMaterialPrice === true) {
        await tx
          .update(warehouseMaterialsTable)
          .set({
            unitPrice: String(item.unitPrice),
            updatedAt: new Date(),
          })
          .where(eq(warehouseMaterialsTable.id, material.id));
      }
      if (!material) throw new Error("تعذر إنشاء مادة المستودع");

      const [savedItem] = await tx
        .insert(warehouseReceiptItemsTable)
        .values({
          receiptId: receipt.id,
          materialId: material.id,
          itemName: item.itemName,
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          printedTotal: item.printedTotal == null ? null : String(item.printedTotal),
          calculatedTotal: String(item.calculatedTotal),
          difference: item.difference == null ? null : String(item.difference),
          hasMismatch: item.hasMismatch,
        })
        .returning();
      if (!savedItem) throw new Error("تعذر حفظ بند التوريد");
      savedItems.push(savedItem);
    }
    return { receipt, items: savedItems };
  });

  const totalAmount = round(saved.items.reduce((sum, item) => sum + Number(item.calculatedTotal), 0));
  await addLog(req.user!.id, "create", "warehouse_receipt", saved.receipt.id, `إضافة توريد مستودع (${totalAmount} د.أ)`);
  res.status(201).json({
    id: saved.receipt.id,
    receiptType: saved.receipt.receiptType,
    date: saved.receipt.date,
    supplierName: saved.receipt.supplierName,
    invoicePhotoUrl: saved.receipt.invoicePhotoUrl,
    printedTotal: saved.receipt.printedTotal == null ? null : Number(saved.receipt.printedTotal),
    totalAmount,
    items: saved.items.map((item) => ({
      id: item.id,
      materialId: item.materialId,
      itemName: item.itemName,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      printedTotal: item.printedTotal == null ? null : Number(item.printedTotal),
      calculatedTotal: Number(item.calculatedTotal),
      difference: item.difference == null ? null : Number(item.difference),
      hasMismatch: item.hasMismatch,
    })),
    createdBy: saved.receipt.createdBy,
    createdAt: saved.receipt.createdAt.toISOString(),
  });
});

router.patch("/warehouse/receipts/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateWarehouseReceiptBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات تعديل التوريد غير صالحة" });
    return;
  }
  const data = parsed.data;
  const normalizedItems = normalizeReceiptItems(data.items);
  if (normalizedItems.some((item) => !item.itemName || !item.normalizedName)) {
    res.status(400).json({ message: "اسم المادة مطلوب" });
    return;
  }
  const mismatches = normalizedItems.filter((item) => item.hasMismatch);
  if (mismatches.length > 0 && !data.confirmed) {
    res.status(409).json({
      message: "توجد فروقات بين الإجمالي المطبوع والمحسوب، اطلب تأكيد المستخدم قبل الحفظ",
      requiresConfirmation: true,
      items: mismatches,
    });
    return;
  }

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
    const [existing] = await tx.select().from(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, id));
    if (!existing) return { status: "not_found" as const };

    const [allReceiptItems, allIssueItems, materials] = await Promise.all([
      tx.select().from(warehouseReceiptItemsTable),
      tx.select().from(warehouseIssueItemsTable),
      tx.select().from(warehouseMaterialsTable),
    ]);
    const materialByName = new Map(materials.map((material) => [material.normalizedName, material]));
    const candidateItems = normalizedItems.map((item) => ({
      materialId: materialByName.get(item.normalizedName)?.id ?? -item.normalizedName.length,
      quantity: item.quantity,
    }));
    const receiptItems = [
      ...allReceiptItems.filter((item) => item.receiptId !== id),
      ...candidateItems,
    ];
    const materialNames = new Map(materials.map((material) => [material.id, material.name]));
    for (const item of normalizedItems) {
      const material = materialByName.get(item.normalizedName);
      if (material) materialNames.set(material.id, item.itemName);
    }
    const deficit = insufficientStock(receiptItems, allIssueItems, materialNames);
    if (deficit) return { status: "insufficient" as const, ...deficit };

    const savedItems = await ensureReceiptMaterials(tx, normalizedItems);
    const [receipt] = await tx
      .update(warehouseReceiptsTable)
      .set({
        receiptType: data.receiptType ?? existing.receiptType,
        date: data.date,
        supplierName: data.supplierName === undefined ? existing.supplierName : data.supplierName?.trim() || null,
        invoicePhotoUrl: data.invoicePhotoUrl === undefined ? existing.invoicePhotoUrl : data.invoicePhotoUrl,
        printedTotal: data.printedTotal === undefined
          ? existing.printedTotal
          : data.printedTotal == null ? null : String(data.printedTotal),
        notes: data.notes === undefined ? existing.notes : data.notes?.trim() || null,
        analysisSnapshot: data.analysisSnapshot === undefined ? existing.analysisSnapshot : data.analysisSnapshot,
      })
      .where(eq(warehouseReceiptsTable.id, id))
      .returning();
    if (!receipt) throw new Error("تعذر تعديل سجل التوريد");
    await tx.delete(warehouseReceiptItemsTable).where(eq(warehouseReceiptItemsTable.receiptId, id));
    const insertedItems: Array<typeof warehouseReceiptItemsTable.$inferSelect> = [];
    for (const item of savedItems) {
      const [inserted] = await tx.insert(warehouseReceiptItemsTable).values({
        receiptId: id,
        materialId: item.materialId,
        itemName: item.itemName,
        quantity: String(item.quantity),
        unitPrice: String(item.unitPrice),
        printedTotal: item.printedTotal == null ? null : String(item.printedTotal),
        calculatedTotal: String(item.calculatedTotal),
        difference: item.difference == null ? null : String(item.difference),
        hasMismatch: item.hasMismatch,
      }).returning();
      if (!inserted) throw new Error("تعذر حفظ بنود التوريد");
      insertedItems.push(inserted);
    }
    return { status: "updated" as const, receipt, items: insertedItems };
  });

  if (result.status === "not_found") {
    res.status(404).json({ message: "التوريد غير موجود" });
    return;
  }
  if (result.status === "insufficient") {
    res.status(409).json({
      message: `لا يمكن تعديل التوريد؛ سيصبح الرصيد سالبًا للمادة: ${result.itemName}`,
      available: result.available,
      requested: result.requested,
      itemName: result.itemName,
    });
    return;
  }
  const totalAmount = round(result.items.reduce((sum, item) => sum + Number(item.calculatedTotal ?? 0), 0));
  await addLog(req.user!.id, "update", "warehouse_receipt", id, `تعديل توريد مستودع (${totalAmount} د.أ)`);
  res.json({
    id: result.receipt.id,
    receiptType: result.receipt.receiptType,
    date: result.receipt.date,
    supplierName: result.receipt.supplierName,
    invoicePhotoUrl: result.receipt.invoicePhotoUrl,
    printedTotal: result.receipt.printedTotal == null ? null : Number(result.receipt.printedTotal),
    totalAmount,
    items: result.items.map((item) => ({
      id: item.id,
      materialId: item.materialId,
      itemName: item.itemName,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      printedTotal: item.printedTotal == null ? null : Number(item.printedTotal),
      calculatedTotal: Number(item.calculatedTotal),
      difference: item.difference == null ? null : Number(item.difference),
      hasMismatch: item.hasMismatch,
    })),
    createdBy: result.receipt.createdBy,
    createdAt: result.receipt.createdAt.toISOString(),
  });
});

router.delete("/warehouse/receipts/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
    const [receipt] = await tx.select().from(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, id));
    if (!receipt) return { status: "not_found" as const };
    const [receiptItems, issueItems, materials] = await Promise.all([
      tx.select().from(warehouseReceiptItemsTable),
      tx.select().from(warehouseIssueItemsTable),
      tx.select().from(warehouseMaterialsTable),
    ]);
    const remainingReceiptItems = receiptItems.filter((item) => item.receiptId !== id);
    const materialNames = new Map(materials.map((material) => [material.id, material.name]));
    const deficit = insufficientStock(
      remainingReceiptItems,
      issueItems,
      materialNames,
    );
    if (deficit) return { status: "insufficient" as const, ...deficit };
    await tx.delete(warehouseReceiptItemsTable).where(eq(warehouseReceiptItemsTable.receiptId, id));
    await tx.delete(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, id));
    return { status: "deleted" as const, receipt };
  });
  if (result.status === "not_found") {
    res.status(404).json({ message: "التوريد غير موجود" });
    return;
  }
  if (result.status === "insufficient") {
    res.status(409).json({
      message: `لا يمكن حذف التوريد؛ سيصبح الرصيد سالبًا للمادة: ${result.itemName}`,
      available: result.available,
      requested: result.requested,
      itemName: result.itemName,
    });
    return;
  }
  await addLog(req.user!.id, "delete", "warehouse_receipt", id, `حذف توريد مستودع ${result.receipt.supplierName ?? ""}`.trim());
  res.json({ ok: true });
});

router.post("/warehouse/issues", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateWarehouseIssueBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات الصرف غير صالحة" });
    return;
  }
  const data = parsed.data;
  const [project] = await db
    .select()
    .from(projectsTable)
    .where(and(eq(projectsTable.id, data.projectId), eq(projectsTable.status, "active")));
  if (!project) {
    res.status(400).json({ message: "المشروع غير موجود أو غير نشط" });
    return;
  }
  if (req.user!.role === "warehouse_keeper") {
    const allowedProjects = await getUserProjectIds(req.user!.id);
    if (!allowedProjects.includes(data.projectId)) {
      res.status(403).json({ message: "هذا المشروع غير مسند إلى أمين المستودع" });
      return;
    }
  }

  const requested = new Map<number, number>();
  for (const item of data.items) {
    requested.set(item.materialId, (requested.get(item.materialId) ?? 0) + item.quantity);
  }

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
    const materialIds = [...requested.keys()];
    const materials = await tx
      .select()
      .from(warehouseMaterialsTable)
      .where(and(inArray(warehouseMaterialsTable.id, materialIds), eq(warehouseMaterialsTable.active, true)));
    if (materials.length !== materialIds.length) {
      return { status: "missing_material" as const };
    }
    const receiptItems = await tx.select().from(warehouseReceiptItemsTable);
    const issueItems = await tx.select().from(warehouseIssueItemsTable);
    const receivedByMaterial = new Map<number, number>();
    const issuedByMaterial = new Map<number, number>();
    for (const item of receiptItems) {
      receivedByMaterial.set(item.materialId, (receivedByMaterial.get(item.materialId) ?? 0) + Number(item.quantity));
    }
    for (const item of issueItems) {
      issuedByMaterial.set(item.materialId, (issuedByMaterial.get(item.materialId) ?? 0) + Number(item.quantity));
    }
    const materialById = new Map(materials.map((material) => [material.id, material]));
    const issueRows: Array<{
      materialId: number;
      itemName: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }> = [];
    for (const [materialId, quantity] of requested) {
      const material = materialById.get(materialId)!;
      const available = round(
        (receivedByMaterial.get(materialId) ?? 0) - (issuedByMaterial.get(materialId) ?? 0),
      );
      if (quantity > available + MISMATCH_TOLERANCE) {
        return {
          status: "insufficient" as const,
          itemName: material.name,
          available,
          requested: round(quantity),
        };
      }
      const unitPrice = Number(material.unitPrice);
      issueRows.push({
        materialId,
        itemName: material.name,
        quantity: round(quantity),
        unitPrice,
        totalPrice: round(quantity * unitPrice),
      });
    }

    const totalAmount = round(issueRows.reduce((sum, item) => sum + item.totalPrice, 0));
    const [issue] = await tx
      .insert(warehouseIssuesTable)
      .values({
        projectId: data.projectId,
        date: data.date,
        totalAmount: String(totalAmount),
        createdBy: req.user!.id,
      })
      .returning();
    if (!issue) throw new Error("تعذر حفظ حركة الصرف");

    const insertedItems: Array<typeof warehouseIssueItemsTable.$inferSelect> = [];
    for (const item of issueRows) {
      const [inserted] = await tx
        .insert(warehouseIssueItemsTable)
        .values({
          issueId: issue.id,
          materialId: item.materialId,
          itemName: item.itemName,
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          totalPrice: String(item.totalPrice),
        })
        .returning();
      if (!inserted) throw new Error("تعذر حفظ بند الصرف");
      insertedItems.push(inserted);
    }

    const description = [
      "توريد من المستودع",
      issueRows.map((item) => `${item.itemName} (${item.quantity} × ${item.unitPrice} د.أ)`).join("، "),
      data.notes?.trim() ? `ملاحظات: ${data.notes.trim()}` : null,
    ].filter(Boolean).join(" — ");
    const [cost] = await tx
      .insert(costsTable)
      .values({
        date: data.date,
        projectId: data.projectId,
        amount: String(totalAmount),
        description,
        category: "materials",
        invoiceItems: JSON.stringify(issueRows),
        movedToCosts: true,
        warehouseIssueId: issue.id,
        createdBy: req.user!.id,
      })
      .returning();
    if (!cost) throw new Error("تعذر تسجيل تكلفة المشروع");
    return { status: "created" as const, issue, cost, items: insertedItems };
  });

  if (result.status === "missing_material") {
    res.status(400).json({ message: "إحدى مواد الصرف غير موجودة أو غير نشطة" });
    return;
  }
  if (result.status === "insufficient") {
    res.status(409).json({
      message: `الرصيد غير كافٍ للمادة: ${result.itemName}. المتاح ${result.available}، المطلوب ${result.requested}`,
      available: result.available,
      requested: result.requested,
      itemName: result.itemName,
    });
    return;
  }

  await addLog(req.user!.id, "create", "warehouse_issue", result.issue.id, `صرف مواد إلى مشروع ${project.name}`);
  res.status(201).json(issueResponse(result.issue, result.cost.id, project.name, result.items));
});

router.patch("/warehouse/issues/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateWarehouseIssueBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات تعديل الصرف غير صالحة" });
    return;
  }
  const data = parsed.data;
  const [project] = await db
    .select()
    .from(projectsTable)
    .where(and(eq(projectsTable.id, data.projectId), eq(projectsTable.status, "active")));
  if (!project) {
    res.status(400).json({ message: "المشروع غير موجود أو غير نشط" });
    return;
  }
  if (req.user!.role === "warehouse_keeper") {
    const allowedProjects = await getUserProjectIds(req.user!.id);
    if (!allowedProjects.includes(data.projectId)) {
      res.status(403).json({ message: "هذا المشروع غير مسند إلى أمين المستودع" });
      return;
    }
  }
  const requested = new Map<number, number>();
  for (const item of data.items) {
    requested.set(item.materialId, (requested.get(item.materialId) ?? 0) + item.quantity);
  }

  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
    const [existing] = await tx.select().from(warehouseIssuesTable).where(eq(warehouseIssuesTable.id, id));
    if (!existing) return { status: "not_found" as const };
    const materials = await tx
      .select()
      .from(warehouseMaterialsTable)
      .where(inArray(warehouseMaterialsTable.id, [...requested.keys()]));
    if (materials.length !== requested.size) return { status: "missing_material" as const };
    const [allReceiptItems, allIssueItems] = await Promise.all([
      tx.select().from(warehouseReceiptItemsTable),
      tx.select().from(warehouseIssueItemsTable),
    ]);
    const materialById = new Map(materials.map((material) => [material.id, material]));
    const existingIssueItems = allIssueItems.filter((candidate) => candidate.issueId === id);
    const existingMaterialIds = new Set(existingIssueItems.map((item) => item.materialId));
    if (materials.some((material) => !material.active && !existingMaterialIds.has(material.id))) {
      return { status: "missing_material" as const };
    }
    const historicalPriceTotals = new Map<number, { quantity: number; totalPrice: number; itemName: string }>();
    for (const item of existingIssueItems) {
      const current = historicalPriceTotals.get(item.materialId) ?? { quantity: 0, totalPrice: 0, itemName: "" };
      current.quantity += Number(item.quantity);
      current.totalPrice += Number(item.totalPrice);
      current.itemName ||= item.itemName;
      historicalPriceTotals.set(item.materialId, current);
    }
    const issueRows = [...requested.entries()].map(([materialId, quantity]) => {
      const material = materialById.get(materialId)!;
      const roundedQuantity = round(quantity);
      const historicalPrice = historicalPriceTotals.get(materialId);
      if (!material.active && (!historicalPrice || Math.abs(roundedQuantity - historicalPrice.quantity) > MISMATCH_TOLERANCE)) {
        return null;
      }
      const unitPrice = historicalPrice && historicalPrice.quantity > 0
        ? round(historicalPrice.totalPrice / historicalPrice.quantity)
        : Number(material.unitPrice);
      return {
        materialId,
        itemName: historicalPrice?.itemName ?? material.name,
        quantity: roundedQuantity,
        unitPrice,
        totalPrice: round(roundedQuantity * unitPrice),
      };
    });
    if (issueRows.some((item) => item === null)) return { status: "archived_material" as const };
    const validIssueRows = issueRows as NonNullable<(typeof issueRows)[number]>[];
    const otherIssueItems = allIssueItems.filter((item) => item.issueId !== id);
    const deficit = insufficientStock(
      allReceiptItems,
      [...otherIssueItems, ...validIssueRows],
      new Map(materials.map((material) => [
        material.id,
        historicalPriceTotals.get(material.id)?.itemName ?? material.name,
      ])),
    );
    if (deficit) return { status: "insufficient" as const, ...deficit };

    const totalAmount = round(validIssueRows.reduce((sum, item) => sum + item.totalPrice, 0));
    const description = [
      "توريد من المستودع",
      validIssueRows.map((item) => `${item.itemName} (${item.quantity} × ${item.unitPrice} د.أ)`).join("، "),
      data.notes?.trim() ? `ملاحظات: ${data.notes.trim()}` : null,
    ].filter(Boolean).join(" — ");
    const [issue] = await tx
      .update(warehouseIssuesTable)
      .set({ projectId: data.projectId, date: data.date, totalAmount: String(totalAmount) })
      .where(eq(warehouseIssuesTable.id, id))
      .returning();
    if (!issue) throw new Error("تعذر تعديل حركة الصرف");
    await tx.delete(warehouseIssueItemsTable).where(eq(warehouseIssueItemsTable.issueId, id));
    const insertedItems: Array<typeof warehouseIssueItemsTable.$inferSelect> = [];
    for (const item of validIssueRows) {
      const [inserted] = await tx.insert(warehouseIssueItemsTable).values({
        issueId: id,
        materialId: item.materialId,
        itemName: item.itemName,
        quantity: String(item.quantity),
        unitPrice: String(item.unitPrice),
        totalPrice: String(item.totalPrice),
      }).returning();
      if (!inserted) throw new Error("تعذر حفظ بنود الصرف");
      insertedItems.push(inserted);
    }
    const [cost] = await tx
      .update(costsTable)
      .set({
        date: data.date,
        projectId: data.projectId,
        amount: String(totalAmount),
        description,
        category: "materials",
        invoiceItems: JSON.stringify(validIssueRows),
        movedToCosts: true,
      })
      .where(eq(costsTable.warehouseIssueId, id))
      .returning();
    if (!cost) throw new Error("تعذر تحديث تكلفة المشروع المرتبطة بالصرف");
    return { status: "updated" as const, issue, cost, items: insertedItems };
  });

  if (result.status === "not_found") {
    res.status(404).json({ message: "حركة الصرف غير موجودة" });
    return;
  }
  if (result.status === "missing_material") {
    res.status(400).json({ message: "إحدى مواد الصرف غير موجودة أو غير نشطة" });
    return;
  }
  if (result.status === "archived_material") {
    res.status(409).json({ message: "لا يمكن تغيير كمية مادة مؤرشفة؛ أبقِ كمية الصرف السابقة كما هي" });
    return;
  }
  if (result.status === "insufficient") {
    res.status(409).json({
      message: `الرصيد غير كافٍ للمادة: ${result.itemName}. المتاح ${result.available}، المطلوب ${result.requested}`,
      available: result.available,
      requested: result.requested,
      itemName: result.itemName,
    });
    return;
  }
  await addLog(req.user!.id, "update", "warehouse_issue", id, `تعديل صرف مواد إلى مشروع ${project.name}`);
  await addLog(req.user!.id, "update", "cost", result.cost.id, `تعديل تكلفة صرف مواد: ${project.name}`);
  res.json(issueResponse(result.issue, result.cost.id, project.name, result.items));
});

router.delete("/warehouse/issues/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
    const [issue] = await tx.select().from(warehouseIssuesTable).where(eq(warehouseIssuesTable.id, id));
    if (!issue) return { status: "not_found" as const };
    const [cost] = await tx.select().from(costsTable).where(eq(costsTable.warehouseIssueId, id));
    await tx.delete(costsTable).where(eq(costsTable.warehouseIssueId, id));
    await tx.delete(warehouseIssueItemsTable).where(eq(warehouseIssueItemsTable.issueId, id));
    await tx.delete(warehouseIssuesTable).where(eq(warehouseIssuesTable.id, id));
    return { status: "deleted" as const, issue, cost };
  });
  if (result.status === "not_found") {
    res.status(404).json({ message: "حركة الصرف غير موجودة" });
    return;
  }
  await addLog(req.user!.id, "delete", "warehouse_issue", id, `حذف صرف مواد من المشروع ${result.issue.projectId}`);
  if (result.cost) {
    await addLog(req.user!.id, "delete", "cost", result.cost.id, `حذف تكلفة صرف مواد من المشروع ${result.issue.projectId}`);
  }
  res.json({ ok: true });
});

export default router;