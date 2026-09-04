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
    messages: messages.map((message) => ({
      id: message.id,
      inquiryId: message.inquiryId,
      senderId: message.senderId,
      senderName: names.users.get(message.senderId) ?? "",
      body: message.body,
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
    if (inquiries.length > 0) {
      const inquiryIds = inquiries.map((inquiry) => inquiry.id);
      await db
        .update(costInquiryMessagesTable)
        .set({ readAt: new Date() })
        .where(and(
          inArray(costInquiryMessagesTable.inquiryId, inquiryIds),
          ne(costInquiryMessagesTable.senderId, req.user!.id),
          isNull(costInquiryMessagesTable.readAt),
        ));
    }
    const names = await lookupNames();
    res.json(await Promise.all(inquiries.map((inquiry) => serializeInquiry(inquiry, names))));
  },
);

router.post(
  "/projects/:id/cost-inquiries",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = parseInt(String(req.params["id"]), 10);
    const parsed = CreateCostInquiryBody.safeParse(req.body);
    if (!Number.isInteger(projectId) || !parsed.success || !parsed.data.message.trim()) {
      res.status(400).json({ message: "بيانات الاستفسار غير صالحة" });
      return;
    }
    if (!(await isManagerVisibleCost(projectId, parsed.data.costId))) {
      res.status(404).json({ message: "المصروف غير موجود ضمن قائمة المدير" });
      return;
    }
    const owner = await projectOwner(projectId);
    if (!owner) {
      res.status(400).json({ message: "لا يوجد مالك مرتبط بهذا المشروع" });
      return;
    }

    const inquiry = await db.transaction(async (tx) => {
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
      await tx.insert(costInquiryMessagesTable).values({
        inquiryId: createdInquiry.id,
        senderId: req.user!.id,
        body: parsed.data.message.trim(),
      });
      return createdInquiry;
    });
    const names = await lookupNames();
    res.status(201).json(await serializeInquiry(inquiry, names));
  },
);

router.post(
  "/cost-inquiries/:id/messages",
  requireAuth,
  requireRole("manager", "owner"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const inquiryId = parseInt(String(req.params["id"]), 10);
    const parsed = CreateCostInquiryMessageBody.safeParse(req.body);
    if (!Number.isInteger(inquiryId) || !parsed.success || !parsed.data.message.trim()) {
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
        body: parsed.data.message.trim(),
      });
      await tx
        .update(costInquiriesTable)
        .set({ updatedAt: new Date() })
        .where(eq(costInquiriesTable.id, inquiryId));
    });
    const [updatedInquiry] = await db
      .select()
      .from(costInquiriesTable)
      .where(eq(costInquiriesTable.id, inquiryId));
    const names = await lookupNames();
    res.status(201).json(await serializeInquiry(updatedInquiry!, names));
  },
);

export default router;