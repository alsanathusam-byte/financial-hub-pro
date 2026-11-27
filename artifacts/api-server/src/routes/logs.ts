import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, gt, gte, inArray, like, lte, or, type SQL } from "drizzle-orm";
import {
  costsTable,
  costInquiriesTable,
  db,
  formworkEntriesTable,
  logsTable,
  paymentsTable,
  pourEntriesTable,
  supplierPaymentsTable,
  usersTable,
} from "@workspace/db";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { lookupNames } from "./entries";

const router: IRouter = Router();

export function toApiLog(
  l: typeof logsTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
  projectIdsByEntity: ReadonlyMap<string, number> = new Map(),
  inquiryDetailsById: ReadonlyMap<number, { ownerName: string | null; costDescription: string | null }> = new Map(),
): Record<string, unknown> {
  const mappedProjectId = projectIdsByEntity.get(`${l.entityType}:${l.entityId}`);
  const inferredInquiryProjectId = l.entityType === "cost_inquiry"
    ? Number(l.description.match(/للمشروع #(\d+)/)?.[1] ?? 0)
    : 0;
  const projectId = mappedProjectId ?? (inferredInquiryProjectId > 0 ? inferredInquiryProjectId : null);
  const inquiryDetails = l.entityType === "cost_inquiry"
    ? inquiryDetailsById.get(l.entityId)
    : undefined;
  return {
    id: l.id,
    userId: l.userId,
    userName: names.users.get(l.userId) ?? "",
    action: l.action,
    entityType: l.entityType,
    entityId: l.entityId,
    description: l.description,
    projectId,
    projectName: projectId ? (names.projects.get(projectId) ?? null) : null,
    inquiryOwnerName: inquiryDetails?.ownerName ?? null,
    inquiryCostDescription: inquiryDetails?.costDescription ?? null,
    createdAt: l.createdAt.toISOString(),
  };
}

router.get(
  "/activity-feed",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const rawAfterId = req.query["afterId"];
    const rawLimit = req.query["limit"];
    const afterId = typeof rawAfterId === "string" && /^\d+$/.test(rawAfterId)
      ? Number(rawAfterId)
      : undefined;
    const limit = rawLimit === undefined
      ? 50
      : typeof rawLimit === "string" && /^\d+$/.test(rawLimit)
        ? Number(rawLimit)
        : Number.NaN;

    if (
      (rawAfterId !== undefined && (afterId === undefined || !Number.isSafeInteger(afterId))) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      res.status(400).json({ error: "مؤشر النشاط أو عدد النتائج غير صالح" });
      return;
    }

    if (afterId === undefined) {
      const [latestLog] = await db
        .select({ id: logsTable.id })
        .from(logsTable)
        .orderBy(desc(logsTable.id))
        .limit(1);
      res.json({ events: [], cursor: latestLog?.id ?? 0, hasMore: false });
      return;
    }

    const rows = await db
      .select()
      .from(logsTable)
      .where(gt(logsTable.id, afterId))
      .orderBy(asc(logsTable.id))
      .limit(limit);
    const activityRows = rows.filter((row) => row.action === "create" || row.action === "update");
    const names = activityRows.length > 0 ? await lookupNames() : undefined;

    res.json({
      events: names ? activityRows.map((row) => toApiLog(row, names)) : [],
      cursor: rows.at(-1)?.id ?? afterId,
      hasMore: rows.length === limit,
    });
  },
);

router.get(
  "/logs",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const conditions: SQL[] = [];
    const from = typeof req.query["from"] === "string" ? req.query["from"] : undefined;
    const to = typeof req.query["to"] === "string" ? req.query["to"] : undefined;
    const entityType = typeof req.query["entityType"] === "string" ? req.query["entityType"] : undefined;
    const userId = req.query["userId"] ? Number(req.query["userId"]) : undefined;
    const userRole = typeof req.query["userRole"] === "string" ? req.query["userRole"] : undefined;
    const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
    if (from) conditions.push(gte(logsTable.createdAt, new Date(`${from}T00:00:00Z`)));
    if (to) conditions.push(lte(logsTable.createdAt, new Date(`${to}T23:59:59Z`)));
    if (entityType) conditions.push(eq(logsTable.entityType, entityType));
    if (userId) conditions.push(eq(logsTable.userId, userId));
    if (userRole && ["formwork_supervisor", "pour_supervisor", "accountant", "site_engineer"].includes(userRole)) {
      const usersWithRole = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.role, userRole as "formwork_supervisor" | "pour_supervisor" | "accountant" | "site_engineer"));
      conditions.push(
        usersWithRole.length > 0
          ? inArray(logsTable.userId, usersWithRole.map((user) => user.id))
          : eq(logsTable.userId, -1),
      );
    }
    if (Number.isInteger(projectId)) {
      const [
        costRows,
        formworkRows,
        pourRows,
        paymentRows,
        supplierPaymentRows,
        inquiryRows,
      ] = await Promise.all([
        db.select({ id: costsTable.id }).from(costsTable).where(eq(costsTable.projectId, projectId!)),
        db.select({ id: formworkEntriesTable.id }).from(formworkEntriesTable).where(eq(formworkEntriesTable.projectId, projectId!)),
        db.select({ id: pourEntriesTable.id }).from(pourEntriesTable).where(eq(pourEntriesTable.projectId, projectId!)),
        db.select({ id: paymentsTable.id }).from(paymentsTable).where(eq(paymentsTable.projectId, projectId!)),
        db.select({ id: supplierPaymentsTable.id }).from(supplierPaymentsTable).where(eq(supplierPaymentsTable.projectId, projectId!)),
        db.select({ id: costInquiriesTable.id }).from(costInquiriesTable).where(eq(costInquiriesTable.projectId, projectId!)),
      ]);
      const projectLogConditions: SQL[] = [
        and(eq(logsTable.entityType, "project"), eq(logsTable.entityId, projectId!))!,
      ];
      if (costRows.length > 0) {
        projectLogConditions.push(and(eq(logsTable.entityType, "cost"), inArray(logsTable.entityId, costRows.map((row) => row.id)))!);
      }
      if (formworkRows.length > 0) {
        projectLogConditions.push(and(eq(logsTable.entityType, "formwork_entry"), inArray(logsTable.entityId, formworkRows.map((row) => row.id)))!);
      }
      if (pourRows.length > 0) {
        projectLogConditions.push(and(eq(logsTable.entityType, "pour_entry"), inArray(logsTable.entityId, pourRows.map((row) => row.id)))!);
      }
      if (paymentRows.length > 0) {
        projectLogConditions.push(and(eq(logsTable.entityType, "payment"), inArray(logsTable.entityId, paymentRows.map((row) => row.id)))!);
      }
      if (supplierPaymentRows.length > 0) {
        projectLogConditions.push(and(eq(logsTable.entityType, "supplier_payment"), inArray(logsTable.entityId, supplierPaymentRows.map((row) => row.id)))!);
      }
      if (inquiryRows.length > 0) {
        projectLogConditions.push(and(eq(logsTable.entityType, "cost_inquiry"), inArray(logsTable.entityId, inquiryRows.map((row) => row.id)))!);
      }
      projectLogConditions.push(and(
        eq(logsTable.entityType, "cost_inquiry"),
        like(logsTable.description, `%للمشروع #${projectId}%`),
      )!);
      conditions.push(or(...projectLogConditions)!);
    }
    const rows = await db
      .select()
      .from(logsTable)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(logsTable.createdAt))
      .limit(500);
    const names = await lookupNames();
    const idsFor = (entityType: string) =>
      [...new Set(rows.filter((row) => row.entityType === entityType).map((row) => row.entityId))];
    const costIds = idsFor("cost");
    const formworkIds = idsFor("formwork_entry");
    const pourIds = idsFor("pour_entry");
    const paymentIds = idsFor("payment");
    const supplierPaymentIds = idsFor("supplier_payment");
    const inquiryIds = idsFor("cost_inquiry");
    const inquiryCostIds = [...new Set(inquiryIds.length
      ? (await db.select({ costId: costInquiriesTable.costId }).from(costInquiriesTable).where(inArray(costInquiriesTable.id, inquiryIds))).map((row) => row.costId)
      : [])];
    const [costRows, formworkRows, pourRows, paymentRows, supplierPaymentRows, inquiryRows, inquiryCostRows] = await Promise.all([
      (async () => costIds.length
        ? await db.select({ id: costsTable.id, projectId: costsTable.projectId }).from(costsTable).where(inArray(costsTable.id, costIds))
        : [])(),
      (async () => formworkIds.length
        ? await db.select({ id: formworkEntriesTable.id, projectId: formworkEntriesTable.projectId }).from(formworkEntriesTable).where(inArray(formworkEntriesTable.id, formworkIds))
        : [])(),
      (async () => pourIds.length
        ? await db.select({ id: pourEntriesTable.id, projectId: pourEntriesTable.projectId }).from(pourEntriesTable).where(inArray(pourEntriesTable.id, pourIds))
        : [])(),
      (async () => paymentIds.length
        ? await db.select({ id: paymentsTable.id, projectId: paymentsTable.projectId }).from(paymentsTable).where(inArray(paymentsTable.id, paymentIds))
        : [])(),
      (async () => supplierPaymentIds.length
        ? await db.select({ id: supplierPaymentsTable.id, projectId: supplierPaymentsTable.projectId }).from(supplierPaymentsTable).where(inArray(supplierPaymentsTable.id, supplierPaymentIds))
        : [])(),
      (async () => inquiryIds.length
        ? await db.select({ id: costInquiriesTable.id, projectId: costInquiriesTable.projectId, ownerId: costInquiriesTable.ownerId, costId: costInquiriesTable.costId }).from(costInquiriesTable).where(inArray(costInquiriesTable.id, inquiryIds))
        : [])(),
      (async () => inquiryCostIds.length
        ? await db.select({ id: costsTable.id, description: costsTable.description }).from(costsTable).where(inArray(costsTable.id, inquiryCostIds))
        : [])(),
    ]);
    const projectIdsByEntity = new Map<string, number>();
    rows
      .filter((row) => row.entityType === "project")
      .forEach((row) => projectIdsByEntity.set(`project:${row.entityId}`, row.entityId));
    costRows.forEach((row) => projectIdsByEntity.set(`cost:${row.id}`, row.projectId));
    formworkRows.forEach((row) => projectIdsByEntity.set(`formwork_entry:${row.id}`, row.projectId));
    pourRows.forEach((row) => projectIdsByEntity.set(`pour_entry:${row.id}`, row.projectId));
    paymentRows.forEach((row) => {
      if (row.projectId) projectIdsByEntity.set(`payment:${row.id}`, row.projectId);
    });
    supplierPaymentRows.forEach((row) => {
      if (row.projectId) projectIdsByEntity.set(`supplier_payment:${row.id}`, row.projectId);
    });
    inquiryRows.forEach((row) => projectIdsByEntity.set(`cost_inquiry:${row.id}`, row.projectId));
    const costDescriptionsById = new Map(inquiryCostRows.map((row) => [row.id, row.description]));
    const inquiryDetailsById = new Map(inquiryRows.map((row) => [
      row.id,
      {
        ownerName: names.users.get(row.ownerId) ?? null,
        costDescription: costDescriptionsById.get(row.costId) ?? null,
      },
    ]));
    res.json(rows.map((row) => toApiLog(row, names, projectIdsByEntity, inquiryDetailsById)));
  },
);

export default router;
