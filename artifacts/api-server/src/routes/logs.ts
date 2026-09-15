import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, gte, inArray, lte, or, type SQL } from "drizzle-orm";
import {
  costsTable,
  db,
  formworkEntriesTable,
  logsTable,
  paymentsTable,
  pourEntriesTable,
  supplierPaymentsTable,
} from "@workspace/db";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { lookupNames } from "./entries";

const router: IRouter = Router();

export function toApiLog(
  l: typeof logsTable.$inferSelect,
  names: Awaited<ReturnType<typeof lookupNames>>,
): Record<string, unknown> {
  return {
    id: l.id,
    userId: l.userId,
    userName: names.users.get(l.userId) ?? "",
    action: l.action,
    entityType: l.entityType,
    entityId: l.entityId,
    description: l.description,
    createdAt: l.createdAt.toISOString(),
  };
}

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
    const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
    if (from) conditions.push(gte(logsTable.createdAt, new Date(`${from}T00:00:00Z`)));
    if (to) conditions.push(lte(logsTable.createdAt, new Date(`${to}T23:59:59Z`)));
    if (entityType) conditions.push(eq(logsTable.entityType, entityType));
    if (userId) conditions.push(eq(logsTable.userId, userId));
    if (Number.isInteger(projectId)) {
      const [
        costRows,
        formworkRows,
        pourRows,
        paymentRows,
        supplierPaymentRows,
      ] = await Promise.all([
        db.select({ id: costsTable.id }).from(costsTable).where(eq(costsTable.projectId, projectId!)),
        db.select({ id: formworkEntriesTable.id }).from(formworkEntriesTable).where(eq(formworkEntriesTable.projectId, projectId!)),
        db.select({ id: pourEntriesTable.id }).from(pourEntriesTable).where(eq(pourEntriesTable.projectId, projectId!)),
        db.select({ id: paymentsTable.id }).from(paymentsTable).where(eq(paymentsTable.projectId, projectId!)),
        db.select({ id: supplierPaymentsTable.id }).from(supplierPaymentsTable).where(eq(supplierPaymentsTable.projectId, projectId!)),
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
      conditions.push(or(...projectLogConditions)!);
    }
    const rows = await db
      .select()
      .from(logsTable)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(logsTable.createdAt))
      .limit(500);
    const names = await lookupNames();
    res.json(rows.map((r) => toApiLog(r, names)));
  },
);

export default router;
