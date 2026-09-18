import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import {
  costInquiriesTable,
  costInquiryMessagesTable,
  costsTable,
  db,
  userProjectsTable,
  usersTable,
} from "@workspace/db";
import { CreateCostInquiryMessageBody, CreateCostInquiryBody } from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { lookupNames } from "./entries";
import { addLog } from "../lib/audit";

const router: IRouter = Router();

async function projectOwner(projectId: number) {
  const [owner] = await db
    .select({ id: usersTable.id, name: usersTable.name })
    .from(usersTable)
    .innerJoin(userProjectsTable, eq(userProjectsTable.userId, usersTable.id))
    .where(and(
      eq(userProjectsTable.projectId, projectId),
      eq(usersTable.role, "owner"),
      eq(usersTable.active, true),
    ))
    .orderBy(asc(usersTable.id))
    .limit(1);
  return owner;
}

async function isManagerVisibleCost(projectId: number, costId: number): Promise<boolean> {
  const [cost] = await db
    .select({
      id: costsTable.id,
      movedToCosts: costsTable.movedToCosts,
      category: costsTable.category,
      creatorRole: usersTable.role,
    })
    .from(costsTable)
    .innerJoin(usersTable, eq(usersTable.id, costsTable.createdBy))
    .where(and(eq(costsTable.id, costId), eq(costsTable.projectId, projectId)));
  if (!cost) return false;
  return cost.movedToCosts || (cost.category !== "labor" && cost.creatorRole !== "formwork_supervisor");
}

async function serializeInquiry(
  inquiry: typeof costInquiriesTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
  viewerId?: number,
) {
  const [cost] = await db.select().from(costsTable).where(eq(costsTable.id, inquiry.costId));
  const messages = await db
    .select()
    .from(costInquiryMessagesTable)
    .where(eq(costInquiryMessagesTable.inquiryId, inquiry.id))
    .orderBy(asc(costInquiryMessagesTable.createdAt), asc(costInquiryMessagesTable.id));
  return {
    id: inquiry.id,
    projectId: inquiry.projectId,
    costId: inquiry.costId,
    costDescription: cost?.description ?? "",
    costAmount: cost ? Number(cost.amount) : 0,
    ownerId: inquiry.ownerId,
    ownerName: names.users.get(inquiry.ownerId) ?? "",
    createdBy: inquiry.createdBy,
    createdByName: names.users.get(inquiry.createdBy) ?? "",
    createdAt: inquiry.createdAt.toISOString(),
    updatedAt: inquiry.updatedAt.toISOString(),
    unreadCount: viewerId === undefined
      ? 0
      : messages.filter((message) => message.senderId !== viewerId && message.readAt === null).length,
    messages: messages.map((message) => ({
      id: message.id,
      inquiryId: message.inquiryId,
      senderId: message.senderId,
      senderName: names.users.get(message.senderId) ?? "",
      body: message.body,
        audioUrl: message.audioUrl ?? null,
      readAt: message.readAt?.toISOString() ?? null,
      createdAt: message.createdAt.toISOString(),
    })),
  };
}

router.get(
  "/projects/:id/cost-inquiries",
  requireAuth,
  requireRole("manager", "owner"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = parseInt(String(req.params["id"]), 10);
    if (!Number.isInteger(projectId)) {
      res.status(400).json({ message: "معرف غير صالح" });
      return;
    }
    if (req.user!.role === "owner") {
      const assignedProjects = await db
        .select({ projectId: userProjectsTable.projectId })
        .from(userProjectsTable)
        .where(and(eq(userProjectsTable.userId, req.user!.id), eq(userProjectsTable.projectId, projectId)));
      if (assignedProjects.length === 0) {
        res.status(403).json({ message: "لا تملك صلاحية لهذا المشروع" });
        return;
      }
    }

    const conditions = [eq(costInquiriesTable.projectId, projectId)];
    if (req.user!.role === "owner") {
      conditions.push(eq(costInquiriesTable.ownerId, req.user!.id));
    }
    const inquiries = await db
      .select()
      .from(costInquiriesTable)
      .where(and(...conditions))
      .orderBy(desc(costInquiriesTable.updatedAt));
    if (req.user!.role === "manager" && inquiries.length > 0) {
      await db
        .update(costInquiryMessagesTable)
        .set({ readAt: new Date() })
        .where(and(
          inArray(costInquiryMessagesTable.inquiryId, inquiries.map((inquiry) => inquiry.id)),
          ne(costInquiryMessagesTable.senderId, req.user!.id),
          isNull(costInquiryMessagesTable.readAt),
        ));
    }
    const names = await lookupNames();
    res.json(await Promise.all(inquiries.map((inquiry) => serializeInquiry(inquiry, names, req.user!.id))));
  },
);

router.post(
  "/projects/:id/cost-inquiries",
  requireAuth,
  requireRole("manager", "owner"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = parseInt(String(req.params["id"]), 10);
    const parsed = CreateCostInquiryBody.safeParse(req.body);
    const message = parsed.success ? parsed.data.message?.trim() ?? "" : "";
    const audioUrl = parsed.success ? parsed.data.audioUrl?.trim() || null : null;
    if (!Number.isInteger(projectId) || !parsed.success || (!message && !audioUrl)) {
      res.status(400).json({ message: "بيانات الاستفسار غير صالحة" });
      return;
    }
    if (req.user!.role === "owner") {
      const assigned = await db
        .select({ projectId: userProjectsTable.projectId })
        .from(userProjectsTable)
        .where(and(eq(userProjectsTable.userId, req.user!.id), eq(userProjectsTable.projectId, projectId)));
      if (assigned.length === 0) {
        res.status(403).json({ message: "لا تملك صلاحية لهذا المشروع" });
        return;
      }
    }
    if (!(await isManagerVisibleCost(projectId, parsed.data.costId))) {
      res.status(404).json({ message: "المصروف غير موجود ضمن قائمة المدير" });
      return;
    }
    const owner = req.user!.role === "owner"
      ? { id: req.user!.id, name: req.user!.name }
      : await projectOwner(projectId);
    if (!owner) {
      res.status(400).json({ message: "لا يوجد مالك مرتبط بهذا المشروع" });
      return;
    }

    let wasCreated = false;
    const inquiry = await db.transaction(async (tx) => {
      if (req.user!.role === "owner") {
        const [existing] = await tx
          .select()
          .from(costInquiriesTable)
          .where(and(
            eq(costInquiriesTable.projectId, projectId),
            eq(costInquiriesTable.costId, parsed.data.costId),
            eq(costInquiriesTable.ownerId, owner.id),
          ));
        if (existing) {
          await tx.insert(costInquiryMessagesTable).values({
            inquiryId: existing.id,
            senderId: req.user!.id,
            body: message,
            audioUrl,
          });
          await tx
            .update(costInquiriesTable)
            .set({ updatedAt: new Date() })
            .where(eq(costInquiriesTable.id, existing.id));
          return existing;
        }
      }
      const [createdInquiry] = await tx
        .insert(costInquiriesTable)
        .values({
          projectId,
          costId: parsed.data.costId,
          ownerId: owner.id,
          createdBy: req.user!.id,
        })
        .returning();
      if (!createdInquiry) throw new Error("تعذر إنشاء الاستفسار");
      wasCreated = true;
      await tx.insert(costInquiryMessagesTable).values({
        inquiryId: createdInquiry.id,
        senderId: req.user!.id,
        body: message,
        audioUrl,
      });
      return createdInquiry;
    });
    await addLog(
      req.user!.id,
      wasCreated ? "create" : "update",
      "cost_inquiry",
      inquiry.id,
      wasCreated
        ? `إضافة استفسار مالك عن المصروف: ${inquiry.costId} للمشروع #${inquiry.projectId}`
        : `إضافة رسالة إلى استفسار المصروف: ${inquiry.costId} للمشروع #${inquiry.projectId}`,
    );
    const names = await lookupNames();
     res.status(201).json(await serializeInquiry(inquiry, names, req.user!.id));
  },
);

router.post(
  "/cost-inquiries/:id/messages",
  requireAuth,
  requireRole("manager", "owner"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const inquiryId = parseInt(String(req.params["id"]), 10);
    const parsed = CreateCostInquiryMessageBody.safeParse(req.body);
    const message = parsed.success ? parsed.data.message?.trim() ?? "" : "";
    const audioUrl = parsed.success ? parsed.data.audioUrl?.trim() || null : null;
    if (!Number.isInteger(inquiryId) || !parsed.success || (!message && !audioUrl)) {
      res.status(400).json({ message: "بيانات الرد غير صالحة" });
      return;
    }
    const [inquiry] = await db
      .select()
      .from(costInquiriesTable)
      .where(eq(costInquiriesTable.id, inquiryId));
    if (!inquiry) {
      res.status(404).json({ message: "الاستفسار غير موجود" });
      return;
    }
    if (req.user!.role === "owner") {
      const assigned = await db
        .select({ projectId: userProjectsTable.projectId })
        .from(userProjectsTable)
        .where(and(eq(userProjectsTable.userId, req.user!.id), eq(userProjectsTable.projectId, inquiry.projectId)));
      if (inquiry.ownerId !== req.user!.id || assigned.length === 0) {
        res.status(403).json({ message: "لا تملك صلاحية لهذا الاستفسار" });
        return;
      }
    }
    await db.transaction(async (tx) => {
      await tx.insert(costInquiryMessagesTable).values({
        inquiryId,
        senderId: req.user!.id,
        body: message,
        audioUrl,
      });
      await tx
        .update(costInquiriesTable)
        .set({ updatedAt: new Date() })
        .where(eq(costInquiriesTable.id, inquiryId));
    });
    await addLog(
      req.user!.id,
      "update",
      "cost_inquiry",
      inquiryId,
      `إضافة رد إلى استفسار المصروف: ${inquiry.costId} للمشروع #${inquiry.projectId}`,
    );
    const [updatedInquiry] = await db
      .select()
      .from(costInquiriesTable)
      .where(eq(costInquiriesTable.id, inquiryId));
    const names = await lookupNames();
     res.status(201).json(await serializeInquiry(updatedInquiry!, names, req.user!.id));
  },
);

router.post(
  "/cost-inquiries/:id/read",
  requireAuth,
  requireRole("manager", "owner"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const inquiryId = parseInt(String(req.params["id"]), 10);
    if (!Number.isInteger(inquiryId)) {
      res.status(400).json({ message: "معرف غير صالح" });
      return;
    }

    const [inquiry] = await db
      .select()
      .from(costInquiriesTable)
      .where(eq(costInquiriesTable.id, inquiryId));
    if (!inquiry) {
      res.status(404).json({ message: "الاستفسار غير موجود" });
      return;
    }

    if (req.user!.role === "owner") {
      const assigned = await db
        .select({ projectId: userProjectsTable.projectId })
        .from(userProjectsTable)
        .where(and(
          eq(userProjectsTable.userId, req.user!.id),
          eq(userProjectsTable.projectId, inquiry.projectId),
        ));
      if (inquiry.ownerId !== req.user!.id || assigned.length === 0) {
        res.status(403).json({ message: "لا تملك صلاحية لهذا الاستفسار" });
        return;
      }
    }

    await db
      .update(costInquiryMessagesTable)
      .set({ readAt: new Date() })
      .where(and(
        eq(costInquiryMessagesTable.inquiryId, inquiryId),
        ne(costInquiryMessagesTable.senderId, req.user!.id),
        isNull(costInquiryMessagesTable.readAt),
      ));
    res.status(204).send();
  },
);

router.delete(
  "/cost-inquiries/:id",
  requireAuth,
  requireRole("owner"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const inquiryId = parseInt(String(req.params["id"]), 10);
    if (!Number.isInteger(inquiryId)) {
      res.status(400).json({ message: "معرف غير صالح" });
      return;
    }

    const [inquiry] = await db
      .select()
      .from(costInquiriesTable)
      .where(eq(costInquiriesTable.id, inquiryId));
    if (!inquiry) {
      res.status(404).json({ message: "الاستفسار غير موجود" });
      return;
    }

    const assigned = await db
      .select({ projectId: userProjectsTable.projectId })
      .from(userProjectsTable)
      .where(and(
        eq(userProjectsTable.userId, req.user!.id),
        eq(userProjectsTable.projectId, inquiry.projectId),
      ));
    if (inquiry.ownerId !== req.user!.id || assigned.length === 0) {
      res.status(403).json({ message: "لا تملك صلاحية لهذا الاستفسار" });
      return;
    }

    const [cost] = await db
      .select({ description: costsTable.description })
      .from(costsTable)
      .where(eq(costsTable.id, inquiry.costId));

    await db.transaction(async (tx) => {
      await tx
        .delete(costInquiryMessagesTable)
        .where(eq(costInquiryMessagesTable.inquiryId, inquiryId));
      await tx
        .delete(costInquiriesTable)
        .where(eq(costInquiriesTable.id, inquiryId));
    });
    await addLog(
      req.user!.id,
      "delete",
      "cost_inquiry",
      inquiryId,
      `حذف استفسار المالك عن المصروف: ${cost?.description ?? inquiry.costId} للمشروع #${inquiry.projectId}`,
    );
    res.status(204).send();
  },
);

export default router;