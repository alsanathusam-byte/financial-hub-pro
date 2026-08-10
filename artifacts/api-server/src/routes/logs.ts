import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { db, logsTable } from "@workspace/db";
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
    if (from) conditions.push(gte(logsTable.createdAt, new Date(`${from}T00:00:00Z`)));
    if (to) conditions.push(lte(logsTable.createdAt, new Date(`${to}T23:59:59Z`)));
    if (entityType) conditions.push(eq(logsTable.entityType, entityType));
    if (userId) conditions.push(eq(logsTable.userId, userId));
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
