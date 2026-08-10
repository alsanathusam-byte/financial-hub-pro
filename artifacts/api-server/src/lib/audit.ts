import { db, logsTable } from "@workspace/db";

export async function addLog(
  userId: number,
  action: "create" | "update" | "delete",
  entityType: string,
  entityId: number,
  description: string,
): Promise<void> {
  await db.insert(logsTable).values({ userId, action, entityType, entityId, description });
}
