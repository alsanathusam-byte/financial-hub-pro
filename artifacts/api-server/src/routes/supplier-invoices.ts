import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import {
  costsTable,
  db,
  projectsTable,
  supplierInvoiceMessagesTable,
  supplierInvoiceNegotiationsTable,
  supplierInvoiceSubmissionsTable,
  suppliersTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";
import {
  AcceptSupplierInvoiceCounterofferBody,
  CreateSupplierPortalInvoiceBody,
  RequestSupplierInvoicePriceChangeBody,
  RespondToSupplierInvoicePriceChangeBody,
  SaveSupplierAccountBody,
} from "@workspace/api-zod";
import { hashPassword, getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";
import { lookupNames } from "./entries";
import { toApiCost } from "./finance";
import {
  emptySupplierInvoiceActionCounts,
  getSupplierInvoiceActionCounts,
  type SupplierInvoiceActionCounts,
} from "../lib/supplier-invoice-actions";

const router: IRouter = Router();
const MAX_COST_AMOUNT = 999_999_999.999;
const PRICE_MISMATCH_TOLERANCE = 0.01;

type StoredInvoiceItem = {
  itemName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  printedTotal: number | null;
  calculatedTotal: number;
  difference: number | null;
  hasMismatch: boolean;
};

type StoredInvoiceGroup = {
  invoiceIndex: number;
  invoicePhotoUrl: string | null;
  invoiceTotal: number | null;
  items: StoredInvoiceItem[];
  subtotal: number;
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function makeInvoiceGroups(
  inputGroups: Array<{
    invoiceTotal?: number | null;
    items: Array<{
      itemName: string;
      quantity: number;
      unitPrice: number;
      printedTotal?: number | null;
    }>;
  }>,
  photoUrls: string[],
): StoredInvoiceGroup[] {
  return inputGroups.map((group, groupIndex) => {
    const items = group.items.map((item) => {
      const totalPrice = roundMoney(item.quantity * item.unitPrice);
      const printedTotal = item.printedTotal ?? null;
      const difference = printedTotal === null ? null : roundMoney(printedTotal - totalPrice);
      return {
        itemName: item.itemName.trim(),
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice,
        printedTotal,
        calculatedTotal: totalPrice,
        difference,
        hasMismatch: difference !== null && Math.abs(difference) > PRICE_MISMATCH_TOLERANCE,
      };
    });
    return {
      invoiceIndex: groupIndex,
      invoicePhotoUrl: photoUrls[groupIndex] ?? null,
      invoiceTotal: group.invoiceTotal ?? null,
      items,
      subtotal: roundMoney(items.reduce((sum, item) => sum + item.totalPrice, 0)),
    };
  });
}

function groupsTotal(groups: StoredInvoiceGroup[]): number {
  return roundMoney(groups.reduce((sum, group) => sum + group.subtotal, 0));
}

function updateGroupsWithAgreedPrices(
  groups: StoredInvoiceGroup[],
  negotiations: Array<typeof supplierInvoiceNegotiationsTable.$inferSelect>,
): StoredInvoiceGroup[] {
  const agreedPrices = new Map(
    negotiations
      .filter((negotiation) => negotiation.status === "agreed" && negotiation.agreedUnitPrice !== null)
      .map((negotiation) => [
        `${negotiation.groupIndex}:${negotiation.itemIndex}`,
        Number(negotiation.agreedUnitPrice),
      ]),
  );
  return groups.map((group, groupIndex) => {
    const items = group.items.map((item, itemIndex) => {
      const agreedPrice = agreedPrices.get(`${groupIndex}:${itemIndex}`);
      if (agreedPrice === undefined) return item;
      const calculatedTotal = roundMoney(item.quantity * agreedPrice);
      const difference = item.printedTotal === null
        ? null
        : roundMoney(item.printedTotal - calculatedTotal);
      return {
        ...item,
        unitPrice: agreedPrice,
        totalPrice: calculatedTotal,
        calculatedTotal,
        difference,
        hasMismatch: difference !== null && Math.abs(difference) > PRICE_MISMATCH_TOLERANCE,
      };
    });
    return {
      ...group,
      items,
      subtotal: roundMoney(items.reduce((sum, item) => sum + item.totalPrice, 0)),
    };
  });
}

export function toApiSupplierInvoiceSummary(
  row: typeof supplierInvoiceSubmissionsTable.$inferSelect,
  supplierName: string,
  projectName: string,
  actions: SupplierInvoiceActionCounts = emptySupplierInvoiceActionCounts(),
): Record<string, unknown> {
  return {
    id: row.id,
    supplierId: row.supplierId,
    supplierName,
    projectId: row.projectId,
    projectName,
    date: row.date,
    description: row.description,
    amount: Number(row.amount),
    status: row.status,
    costId: row.costId ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    ...actions,
  };
}

async function invoiceDetail(id: number): Promise<Record<string, unknown> | null> {
  const [row] = await db
    .select()
    .from(supplierInvoiceSubmissionsTable)
    .where(eq(supplierInvoiceSubmissionsTable.id, id));
  if (!row) return null;
  const [[supplier], [project], negotiationRows, actionCounts] = await Promise.all([
    db.select({ id: suppliersTable.id, name: suppliersTable.name }).from(suppliersTable)
      .where(eq(suppliersTable.id, row.supplierId)),
    db.select({ id: projectsTable.id, name: projectsTable.name }).from(projectsTable)
      .where(eq(projectsTable.id, row.projectId)),
    db.select().from(supplierInvoiceNegotiationsTable)
      .where(eq(supplierInvoiceNegotiationsTable.submissionId, id))
      .orderBy(asc(supplierInvoiceNegotiationsTable.groupIndex), asc(supplierInvoiceNegotiationsTable.itemIndex)),
    getSupplierInvoiceActionCounts([row]),
  ]);
  const negotiationIds = negotiationRows.map((negotiation) => negotiation.id);
  const messages = negotiationIds.length
    ? await db.select().from(supplierInvoiceMessagesTable)
        .where(inArray(supplierInvoiceMessagesTable.negotiationId, negotiationIds))
        .orderBy(asc(supplierInvoiceMessagesTable.createdAt), asc(supplierInvoiceMessagesTable.id))
    : [];
  const senderIds = [...new Set(messages.map((message) => message.senderId))];
  const senders = senderIds.length
    ? await db.select({ id: usersTable.id, name: usersTable.name }).from(usersTable)
        .where(inArray(usersTable.id, senderIds))
    : [];
  const senderNames = new Map(senders.map((sender) => [sender.id, sender.name]));
  const messagesByNegotiation = new Map<number, typeof messages>();
  for (const message of messages) {
    const current = messagesByNegotiation.get(message.negotiationId) ?? [];
    current.push(message);
    messagesByNegotiation.set(message.negotiationId, current);
  }
  return {
    ...toApiSupplierInvoiceSummary(
      row,
      supplier?.name ?? "",
      project?.name ?? "",
      actionCounts.get(row.id),
    ),
    invoiceGroups: parseJson<StoredInvoiceGroup[]>(row.invoiceGroups, []),
    invoicePhotoUrls: parseJson<string[]>(row.invoicePhotoUrls, []),
    negotiations: negotiationRows.map((negotiation) => ({
      id: negotiation.id,
      groupIndex: negotiation.groupIndex,
      itemIndex: negotiation.itemIndex,
      status: negotiation.status,
      requestedUnitPrice: negotiation.requestedUnitPrice === null ? null : Number(negotiation.requestedUnitPrice),
      proposedUnitPrice: negotiation.proposedUnitPrice === null ? null : Number(negotiation.proposedUnitPrice),
      agreedUnitPrice: negotiation.agreedUnitPrice === null ? null : Number(negotiation.agreedUnitPrice),
      messages: (messagesByNegotiation.get(negotiation.id) ?? []).map((message) => ({
        id: message.id,
        senderId: message.senderId,
        senderName: senderNames.get(message.senderId) ?? "",
        action: message.action,
        body: message.body,
        unitPrice: message.unitPrice === null ? null : Number(message.unitPrice),
        createdAt: message.createdAt.toISOString(),
      })),
    })),
  };
}

function invoiceIdFromRequest(req: AuthedRequest): number | null {
  return parseId(req.params["id"]);
}

async function currentSupplier(req: AuthedRequest) {
  const supplierId = req.user?.supplierId;
  if (!supplierId || req.user?.role !== "supplier") return null;
  const [supplier] = await db.select().from(suppliersTable)
    .where(and(eq(suppliersTable.id, supplierId), eq(suppliersTable.active, true)));
  return supplier ?? null;
}

async function canReadInvoice(req: AuthedRequest, supplierId: number): Promise<boolean> {
  if (req.user?.role === "manager") return true;
  return req.user?.role === "supplier" && req.user.supplierId === supplierId;
}

async function getAccount(user: typeof usersTable.$inferSelect) {
  return {
    id: user.id,
    username: user.username,
    active: user.active,
    projectIds: await getUserProjectIds(user.id),
  };
}

router.get(
  "/suppliers/:id/account",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const supplierId = parseId(req.params["id"]);
    if (!supplierId) {
      res.status(400).json({ message: "معرف المورد غير صالح" });
      return;
    }
    const [supplier] = await db.select({ id: suppliersTable.id }).from(suppliersTable)
      .where(eq(suppliersTable.id, supplierId));
    if (!supplier) {
      res.status(404).json({ message: "المورد غير موجود" });
      return;
    }
    const [user] = await db.select().from(usersTable).where(eq(usersTable.supplierId, supplierId));
    res.json({ account: user ? await getAccount(user) : null });
  },
);

router.put(
  "/suppliers/:id/account",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const supplierId = parseId(req.params["id"]);
    const parsed = SaveSupplierAccountBody.safeParse(req.body);
    if (!supplierId || !parsed.success || !parsed.data.username.trim()) {
      res.status(400).json({ message: "بيانات حساب المورد غير صالحة" });
      return;
    }
    const username = parsed.data.username.trim();
    const projectIds = parsed.data.projectIds;
    if (projectIds.length) {
      const activeProjects = await db.select({ id: projectsTable.id }).from(projectsTable)
        .where(and(inArray(projectsTable.id, projectIds), eq(projectsTable.status, "active")));
      if (activeProjects.length !== projectIds.length) {
        res.status(400).json({ message: "اختر مشاريع نشطة موجودة فقط" });
        return;
      }
    }
    if (parsed.data.password !== undefined && parsed.data.password.length < 6) {
      res.status(400).json({ message: "كلمة المرور يجب ألا تقل عن 6 خانات" });
      return;
    }

    let result: {
      user: typeof usersTable.$inferSelect;
      created: boolean;
    } | { error: string; status: number };
    try {
      result = await db.transaction(async (tx) => {
        const [supplier] = await tx.select().from(suppliersTable)
          .where(eq(suppliersTable.id, supplierId))
          .for("update");
        if (!supplier) return { error: "المورد غير موجود", status: 404 };
        if (!supplier.active) return { error: "فعّل المورد أولاً قبل إعداد حسابه", status: 409 };
        const [existing] = await tx.select().from(usersTable)
          .where(eq(usersTable.supplierId, supplierId))
          .for("update");
        const usernameWhere = existing
          ? and(eq(usersTable.username, username), ne(usersTable.id, existing.id))
          : eq(usersTable.username, username);
        const [usernameOwner] = await tx.select({ id: usersTable.id }).from(usersTable).where(usernameWhere);
        if (usernameOwner) return { error: "اسم المستخدم مستخدم بالفعل", status: 409 };
        if (!existing && !parsed.data.password) {
          return { error: "أدخل كلمة مرور لإنشاء حساب المورد", status: 400 };
        }

        let user: typeof usersTable.$inferSelect;
        let created = false;
        if (existing) {
          const update: Partial<typeof usersTable.$inferInsert> = {
            username,
            name: supplier.name,
            role: "supplier",
            supplierId,
            active: parsed.data.active ?? existing.active,
          };
          if (parsed.data.password) update.passwordHash = hashPassword(parsed.data.password);
          const [updated] = await tx.update(usersTable).set(update)
            .where(eq(usersTable.id, existing.id)).returning();
          if (!updated) throw new Error("تعذر تحديث حساب المورد");
          user = updated;
        } else {
          const [createdUser] = await tx.insert(usersTable).values({
            username,
            passwordHash: hashPassword(parsed.data.password!),
            name: supplier.name,
            role: "supplier",
            supplierId,
            active: parsed.data.active ?? true,
          }).returning();
          if (!createdUser) throw new Error("تعذر إنشاء حساب المورد");
          user = createdUser;
          created = true;
        }
        await tx.delete(userProjectsTable).where(eq(userProjectsTable.userId, user.id));
        if (projectIds.length) {
          await tx.insert(userProjectsTable).values(projectIds.map((projectId) => ({
            userId: user.id,
            projectId,
          })));
        }
        return { user, created };
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        res.status(409).json({ message: "اسم المستخدم مستخدم بالفعل" });
        return;
      }
      throw error;
    }
    if ("error" in result) {
      res.status("status" in result && typeof result.status === "number" ? result.status : 400)
        .json({ message: result.error });
      return;
    }
    await addLog(
      req.user!.id,
      result.created ? "create" : "update",
      "supplier_account",
      result.user.id,
      `${result.created ? "إنشاء" : "تعديل"} حساب دخول للمورد`,
    );
    res.status(result.created ? 201 : 200).json(await getAccount(result.user));
  },
);

router.get(
  "/supplier-portal/projects",
  requireAuth,
  requireRole("supplier"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const supplier = await currentSupplier(req);
    if (!supplier) {
      res.status(403).json({ message: "حساب المورد غير مرتبط بمورد نشط" });
      return;
    }
    const projectIds = await getUserProjectIds(req.user!.id);
    if (!projectIds.length) {
      res.json([]);
      return;
    }
    const projects = await db.select({
      id: projectsTable.id,
      name: projectsTable.name,
      status: projectsTable.status,
    }).from(projectsTable)
      .where(and(inArray(projectsTable.id, projectIds), eq(projectsTable.status, "active")))
      .orderBy(asc(projectsTable.displayOrder), asc(projectsTable.id));
    res.json(projects);
  },
);

router.get(
  "/supplier-portal/invoices",
  requireAuth,
  requireRole("supplier"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const supplier = await currentSupplier(req);
    if (!supplier) {
      res.status(403).json({ message: "حساب المورد غير مرتبط بمورد نشط" });
      return;
    }
    const rows = await db.select().from(supplierInvoiceSubmissionsTable)
      .where(eq(supplierInvoiceSubmissionsTable.supplierId, supplier.id))
      .orderBy(desc(supplierInvoiceSubmissionsTable.createdAt), desc(supplierInvoiceSubmissionsTable.id));
    const projectIds = [...new Set(rows.map((row) => row.projectId))];
    const projects = projectIds.length
      ? await db.select({ id: projectsTable.id, name: projectsTable.name }).from(projectsTable)
          .where(inArray(projectsTable.id, projectIds))
      : [];
    const projectNames = new Map(projects.map((project) => [project.id, project.name]));
    const actionCounts = await getSupplierInvoiceActionCounts(rows);
    res.json(rows.map((row) => toApiSupplierInvoiceSummary(
      row,
      supplier.name,
      projectNames.get(row.projectId) ?? "",
      actionCounts.get(row.id),
    )));
  },
);

router.post(
  "/supplier-portal/invoices",
  requireAuth,
  requireRole("supplier"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = CreateSupplierPortalInvoiceBody.safeParse(req.body);
    if (!parsed.success || !parseDate(parsed.data.date) || !parsed.data.description.trim()) {
      res.status(400).json({ message: "بيانات الفاتورة غير صالحة" });
      return;
    }
    const supplierId = req.user?.supplierId;
    if (!supplierId) {
      res.status(403).json({ message: "حساب المورد غير مرتبط بمورد نشط" });
      return;
    }
    const projectId = parsed.data.projectId;
    const photoUrls = (parsed.data.invoicePhotoUrls ?? []).map((url) => url.trim()).filter(Boolean);
    const groups = makeInvoiceGroups(parsed.data.invoiceGroups, photoUrls);
    const amount = groupsTotal(groups);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_COST_AMOUNT) {
      res.status(400).json({ message: "إجمالي الفاتورة غير صالح" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      // Keep the same lock order as supplier-account updates. This makes project
      // assignment changes and supplier deactivation atomic with invoice creation.
      const [supplier] = await tx.select().from(suppliersTable)
        .where(and(eq(suppliersTable.id, supplierId), eq(suppliersTable.active, true)))
        .for("update");
      if (!supplier) return { error: "حساب المورد غير مرتبط بمورد نشط", status: 403 } as const;
      const [user] = await tx.select().from(usersTable)
        .where(eq(usersTable.id, req.user!.id))
        .for("update");
      if (!user || !user.active || user.role !== "supplier" || user.supplierId !== supplier.id) {
        return { error: "حساب المورد غير نشط", status: 403 } as const;
      }
      const [project] = await tx.select({ id: projectsTable.id, status: projectsTable.status })
        .from(projectsTable)
        .where(eq(projectsTable.id, projectId))
        .for("update");
      if (!project || project.status !== "active") {
        return { error: "هذا المشروع غير متاح لحساب المورد", status: 403 } as const;
      }
      const [assignment] = await tx.select({ id: userProjectsTable.id }).from(userProjectsTable)
        .where(and(eq(userProjectsTable.userId, user.id), eq(userProjectsTable.projectId, projectId)));
      if (!assignment) return { error: "هذا المشروع غير متاح لحساب المورد", status: 403 } as const;
      const [row] = await tx.insert(supplierInvoiceSubmissionsTable).values({
        supplierId: supplier.id,
        projectId,
        date: parsed.data.date,
        description: parsed.data.description.trim(),
        amount: String(amount),
        invoiceGroups: JSON.stringify(groups),
        invoicePhotoUrls: JSON.stringify(photoUrls),
        status: "pending",
        createdBy: user.id,
      }).returning();
      if (!row) throw new Error("تعذر حفظ الفاتورة");
      return { row, supplier } as const;
    });
    if ("error" in result) {
      res.status("status" in result && typeof result.status === "number" ? result.status : 400)
        .json({ message: result.error });
      return;
    }
    await addLog(req.user!.id, "create", "supplier_invoice", result.row.id, `تقديم فاتورة للمشروع (${amount} د.أ)`);
    const detail = await invoiceDetail(result.row.id);
    res.status(201).json(detail);
  },
);

router.get(
  "/supplier-invoices/:id",
  requireAuth,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = invoiceIdFromRequest(req);
    if (!id) {
      res.status(400).json({ message: "معرف الفاتورة غير صالح" });
      return;
    }
    const [row] = await db.select().from(supplierInvoiceSubmissionsTable)
      .where(eq(supplierInvoiceSubmissionsTable.id, id));
    if (!row) {
      res.status(404).json({ message: "الفاتورة غير موجودة" });
      return;
    }
    if (!await canReadInvoice(req, row.supplierId)) {
      res.status(403).json({ message: "لا تملك صلاحية عرض هذه الفاتورة" });
      return;
    }
    res.json(await invoiceDetail(id));
  },
);

router.post(
  "/supplier-invoices/:id/negotiations",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = invoiceIdFromRequest(req);
    const parsed = RequestSupplierInvoicePriceChangeBody.safeParse(req.body);
    if (!id || !parsed.success || !parsed.data.message.trim()) {
      res.status(400).json({ message: "بيانات طلب تعديل السعر غير صالحة" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [submission] = await tx.select().from(supplierInvoiceSubmissionsTable)
        .where(eq(supplierInvoiceSubmissionsTable.id, id)).for("update");
      if (!submission) return { error: "الفاتورة غير موجودة", status: 404 } as const;
      if (submission.status !== "pending") return { error: "لا يمكن تعديل سعر فاتورة معتمدة", status: 409 } as const;
      const groups = parseJson<StoredInvoiceGroup[]>(submission.invoiceGroups, []);
      const item = groups[parsed.data.groupIndex]?.items[parsed.data.itemIndex];
      if (!item) return { error: "بند الفاتورة غير موجود", status: 404 } as const;
      const requestedTotal = item.quantity * parsed.data.requestedUnitPrice;
      if (!Number.isFinite(requestedTotal) || requestedTotal > MAX_COST_AMOUNT) {
        return { error: "السعر المطلوب أعلى من الحد المسموح", status: 400 } as const;
      }
      const [existing] = await tx.select().from(supplierInvoiceNegotiationsTable)
        .where(and(
          eq(supplierInvoiceNegotiationsTable.submissionId, id),
          eq(supplierInvoiceNegotiationsTable.groupIndex, parsed.data.groupIndex),
          eq(supplierInvoiceNegotiationsTable.itemIndex, parsed.data.itemIndex),
        )).for("update");
      let negotiationId: number;
      if (existing) {
        const [updated] = await tx.update(supplierInvoiceNegotiationsTable).set({
          status: "awaiting_supplier",
          requestedUnitPrice: String(parsed.data.requestedUnitPrice),
          proposedUnitPrice: null,
          agreedUnitPrice: null,
          updatedAt: new Date(),
        }).where(eq(supplierInvoiceNegotiationsTable.id, existing.id)).returning();
        if (!updated) throw new Error("تعذر تحديث طلب تعديل السعر");
        negotiationId = updated.id;
      } else {
        const [created] = await tx.insert(supplierInvoiceNegotiationsTable).values({
          submissionId: id,
          groupIndex: parsed.data.groupIndex,
          itemIndex: parsed.data.itemIndex,
          status: "awaiting_supplier",
          requestedUnitPrice: String(parsed.data.requestedUnitPrice),
        }).returning();
        if (!created) throw new Error("تعذر إنشاء طلب تعديل السعر");
        negotiationId = created.id;
      }
      await tx.insert(supplierInvoiceMessagesTable).values({
        negotiationId,
        senderId: req.user!.id,
        action: "price_request",
        body: parsed.data.message.trim(),
        unitPrice: String(parsed.data.requestedUnitPrice),
      });
      return { error: null } as const;
    });
    if (result.error) {
      res.status("status" in result ? result.status : 400).json({ message: result.error });
      return;
    }
    await addLog(req.user!.id, "update", "supplier_invoice", id, "طلب المدير تعديل سعر بند في فاتورة مورد");
    res.json(await invoiceDetail(id));
  },
);

router.post(
  "/supplier-invoice-negotiations/:id/respond",
  requireAuth,
  requireRole("supplier"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const negotiationId = parseId(req.params["id"]);
    const parsed = RespondToSupplierInvoicePriceChangeBody.safeParse(req.body);
    if (!negotiationId || !parsed.success || !parsed.data.message.trim()
      || !["accept", "counteroffer"].includes(parsed.data.action)
      || (parsed.data.action === "counteroffer" && parsed.data.proposedUnitPrice === undefined)) {
      res.status(400).json({ message: "حدد قبول السعر أو أدخل سعراً بديلاً ورسالة" });
      return;
    }
    const supplier = await currentSupplier(req);
    if (!supplier) {
      res.status(403).json({ message: "حساب المورد غير مرتبط بمورد نشط" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [observedNegotiation] = await tx.select({
        submissionId: supplierInvoiceNegotiationsTable.submissionId,
      }).from(supplierInvoiceNegotiationsTable)
        .where(eq(supplierInvoiceNegotiationsTable.id, negotiationId));
      if (!observedNegotiation) return { error: "طلب تعديل السعر غير موجود", status: 404 } as const;
      const [submission] = await tx.select().from(supplierInvoiceSubmissionsTable)
        .where(eq(supplierInvoiceSubmissionsTable.id, observedNegotiation.submissionId)).for("update");
      if (!submission || submission.supplierId !== supplier.id) {
        return { error: "لا تملك صلاحية الرد على هذا الطلب", status: 403 } as const;
      }
      const [negotiation] = await tx.select().from(supplierInvoiceNegotiationsTable)
        .where(and(
          eq(supplierInvoiceNegotiationsTable.id, negotiationId),
          eq(supplierInvoiceNegotiationsTable.submissionId, submission.id),
        )).for("update");
      if (!negotiation) return { error: "طلب تعديل السعر غير موجود", status: 404 } as const;
      if (submission.status !== "pending" || negotiation.status !== "awaiting_supplier"
        || negotiation.requestedUnitPrice === null) {
        return { error: "هذا الطلب لا ينتظر رد المورد", status: 409 } as const;
      }
      const proposedPrice = parsed.data.action === "accept"
        ? Number(negotiation.requestedUnitPrice)
        : parsed.data.proposedUnitPrice!;
      const groups = parseJson<StoredInvoiceGroup[]>(submission.invoiceGroups, []);
      const item = groups[negotiation.groupIndex]?.items[negotiation.itemIndex];
      if (!item || !Number.isFinite(item.quantity * proposedPrice)
        || item.quantity * proposedPrice > MAX_COST_AMOUNT) {
        return { error: "السعر البديل غير صالح", status: 400 } as const;
      }
      const [updated] = await tx.update(supplierInvoiceNegotiationsTable).set({
        status: parsed.data.action === "accept" ? "agreed" : "awaiting_manager",
        proposedUnitPrice: parsed.data.action === "counteroffer" ? String(proposedPrice) : null,
        agreedUnitPrice: parsed.data.action === "accept" ? String(proposedPrice) : null,
        updatedAt: new Date(),
      }).where(eq(supplierInvoiceNegotiationsTable.id, negotiationId)).returning();
      if (!updated) throw new Error("تعذر حفظ رد المورد");
      await tx.insert(supplierInvoiceMessagesTable).values({
        negotiationId,
        senderId: req.user!.id,
        action: parsed.data.action === "accept" ? "accepted" : "counteroffer",
        body: parsed.data.message.trim(),
        unitPrice: String(proposedPrice),
      });
      return { submissionId: submission.id } as const;
    });
    if ("error" in result) {
      const status = "status" in result && typeof result.status === "number" ? result.status : 400;
      res.status(status).json({ message: result.error });
      return;
    }
    await addLog(req.user!.id, "update", "supplier_invoice", result.submissionId, "رد المورد على طلب تعديل السعر");
    res.json(await invoiceDetail(result.submissionId));
  },
);

router.post(
  "/supplier-invoice-negotiations/:id/accept-counteroffer",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const negotiationId = parseId(req.params["id"]);
    const parsed = AcceptSupplierInvoiceCounterofferBody.safeParse(req.body ?? {});
    if (!negotiationId || !parsed.success) {
      res.status(400).json({ message: "بيانات قبول السعر البديل غير صالحة" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [observedNegotiation] = await tx.select({
        submissionId: supplierInvoiceNegotiationsTable.submissionId,
      }).from(supplierInvoiceNegotiationsTable)
        .where(eq(supplierInvoiceNegotiationsTable.id, negotiationId));
      if (!observedNegotiation) return { error: "طلب تعديل السعر غير موجود", status: 404 } as const;
      const [submission] = await tx.select().from(supplierInvoiceSubmissionsTable)
        .where(eq(supplierInvoiceSubmissionsTable.id, observedNegotiation.submissionId)).for("update");
      if (!submission) return { error: "الفاتورة غير موجودة", status: 404 } as const;
      const [negotiation] = await tx.select().from(supplierInvoiceNegotiationsTable)
        .where(and(
          eq(supplierInvoiceNegotiationsTable.id, negotiationId),
          eq(supplierInvoiceNegotiationsTable.submissionId, submission.id),
        )).for("update");
      if (!negotiation) return { error: "طلب تعديل السعر غير موجود", status: 404 } as const;
      if (submission.status !== "pending" || negotiation.status !== "awaiting_manager"
        || negotiation.proposedUnitPrice === null) {
        return { error: "لا يوجد سعر بديل بانتظار اعتماد المدير", status: 409 } as const;
      }
      const [updated] = await tx.update(supplierInvoiceNegotiationsTable).set({
        status: "agreed",
        agreedUnitPrice: negotiation.proposedUnitPrice,
        updatedAt: new Date(),
      }).where(eq(supplierInvoiceNegotiationsTable.id, negotiationId)).returning();
      if (!updated) throw new Error("تعذر اعتماد السعر البديل");
      if (parsed.data.message?.trim()) {
        await tx.insert(supplierInvoiceMessagesTable).values({
          negotiationId,
          senderId: req.user!.id,
          action: "counteroffer_accepted",
          body: parsed.data.message.trim(),
          unitPrice: negotiation.proposedUnitPrice,
        });
      } else {
        await tx.insert(supplierInvoiceMessagesTable).values({
          negotiationId,
          senderId: req.user!.id,
          action: "counteroffer_accepted",
          body: "تم قبول السعر البديل",
          unitPrice: negotiation.proposedUnitPrice,
        });
      }
      return { submissionId: submission.id } as const;
    });
    if ("error" in result) {
      res.status("status" in result && typeof result.status === "number" ? result.status : 400)
        .json({ message: result.error });
      return;
    }
    await addLog(req.user!.id, "update", "supplier_invoice", result.submissionId, "اعتماد المدير للسعر البديل");
    res.json(await invoiceDetail(result.submissionId));
  },
);

router.post(
  "/supplier-invoices/:id",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = invoiceIdFromRequest(req);
    if (!id) {
      res.status(400).json({ message: "معرف الفاتورة غير صالح" });
      return;
    }
    const result = await db.transaction(async (tx) => {
      const [submission] = await tx.select().from(supplierInvoiceSubmissionsTable)
        .where(eq(supplierInvoiceSubmissionsTable.id, id)).for("update");
      if (!submission) return { error: "الفاتورة غير موجودة", status: 404 } as const;
      if (submission.status === "approved" && submission.costId !== null) {
        return { costId: submission.costId, created: false } as const;
      }
      if (submission.status !== "pending") {
        return { error: "حالة الفاتورة لا تسمح بالاعتماد", status: 409 } as const;
      }
      const negotiations = await tx.select().from(supplierInvoiceNegotiationsTable)
        .where(eq(supplierInvoiceNegotiationsTable.submissionId, id));
      if (negotiations.some((negotiation) => negotiation.status !== "agreed")) {
        return { error: "يجب إنهاء جميع مفاوضات الأسعار قبل اعتماد الفاتورة", status: 409 } as const;
      }
      const groups = parseJson<StoredInvoiceGroup[]>(submission.invoiceGroups, []);
      const approvedGroups = updateGroupsWithAgreedPrices(groups, negotiations);
      const amount = groupsTotal(approvedGroups);
      if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_COST_AMOUNT) {
        return { error: "إجمالي الفاتورة المعتمد غير صالح", status: 400 } as const;
      }
      const [supplier] = await tx.select({ name: suppliersTable.name }).from(suppliersTable)
        .where(eq(suppliersTable.id, submission.supplierId));
      if (!supplier) return { error: "المورد غير موجود", status: 404 } as const;
      const groupsJson = JSON.stringify(approvedGroups);
      const photoUrls = parseJson<string[]>(submission.invoicePhotoUrls, []);
      const [cost] = await tx.insert(costsTable).values({
        date: submission.date,
        projectId: submission.projectId,
        amount: String(amount),
        description: submission.description,
        category: "invoice",
        supplierId: submission.supplierId,
        supplierName: supplier.name,
        invoiceItems: groupsJson,
        invoiceGroups: groupsJson,
        invoicePhotoUrl: JSON.stringify(photoUrls),
        isReturned: false,
        movedToCosts: false,
        createdBy: submission.createdBy,
      }).returning();
      if (!cost) throw new Error("تعذر تسجيل الفاتورة في المصاريف");
      const [updated] = await tx.update(supplierInvoiceSubmissionsTable).set({
        status: "approved",
        amount: String(amount),
        costId: cost.id,
        updatedAt: new Date(),
      }).where(and(
        eq(supplierInvoiceSubmissionsTable.id, id),
        eq(supplierInvoiceSubmissionsTable.status, "pending"),
      )).returning();
      if (!updated) throw new Error("تعذر تثبيت اعتماد الفاتورة");
      return { costId: cost.id, created: true } as const;
    });
    if ("error" in result) {
      res.status("status" in result && typeof result.status === "number" ? result.status : 400)
        .json({ message: result.error });
      return;
    }
    if (result.created) {
      await addLog(req.user!.id, "create", "cost", result.costId, "اعتماد فاتورة مورد وإضافتها إلى مصاريف المشروع");
    }
    res.status(result.created ? 201 : 200).json(await invoiceDetail(id));
  },
);

router.get(
  "/projects/:id/supplier-invoices",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = parseId(req.params["id"]);
    if (!projectId) {
      res.status(400).json({ message: "معرف المشروع غير صالح" });
      return;
    }
    const [project] = await db.select({ id: projectsTable.id, name: projectsTable.name }).from(projectsTable)
      .where(eq(projectsTable.id, projectId));
    if (!project) {
      res.status(404).json({ message: "المشروع غير موجود" });
      return;
    }
    const rows = await db.select().from(supplierInvoiceSubmissionsTable)
      .where(and(
        eq(supplierInvoiceSubmissionsTable.projectId, projectId),
        eq(supplierInvoiceSubmissionsTable.status, "pending"),
      ))
      .orderBy(desc(supplierInvoiceSubmissionsTable.createdAt), desc(supplierInvoiceSubmissionsTable.id));
    const supplierIds = [...new Set(rows.map((row) => row.supplierId))];
    const suppliers = supplierIds.length
      ? await db.select({ id: suppliersTable.id, name: suppliersTable.name }).from(suppliersTable)
          .where(inArray(suppliersTable.id, supplierIds))
      : [];
    const supplierNames = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
    const actionCounts = await getSupplierInvoiceActionCounts(rows);
    res.json(rows.map((row) => toApiSupplierInvoiceSummary(
      row,
      supplierNames.get(row.supplierId) ?? "",
      project.name,
      actionCounts.get(row.id),
    )));
  },
);

export default router;
