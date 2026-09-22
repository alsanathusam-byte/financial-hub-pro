import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import app from "../src/app.ts";
import {
  costsTable,
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  usersTable,
  warehouseIssueItemsTable,
  warehouseIssuesTable,
  warehouseMaterialsTable,
  warehouseReceiptItemsTable,
  warehouseReceiptsTable,
} from "@workspace/db";

let server: Server;
let baseUrl: string;
let token: string;
let managerId: number;
let projectId: number;
let materialId: number;
let receiptId: number;
let issueId: number;
let issueCostId: number;

async function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  return { status: response.status, body: await response.json() as Record<string, any> };
}

describe("warehouse movement editing and deletion", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `warehouse-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Warehouse integration manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;
    const [project] = await db.insert(projectsTable).values({
      name: `Warehouse project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;
    token = randomUUID();
    await db.insert(sessionsTable).values({ token, userId: managerId });
    server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    if (server) {
      server.close();
      await once(server, "close");
    }
    if (issueId) await db.delete(warehouseIssueItemsTable).where(eq(warehouseIssueItemsTable.issueId, issueId));
    if (issueId) await db.delete(warehouseIssuesTable).where(eq(warehouseIssuesTable.id, issueId));
    if (receiptId) await db.delete(warehouseReceiptItemsTable).where(eq(warehouseReceiptItemsTable.receiptId, receiptId));
    if (receiptId) await db.delete(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, receiptId));
    if (issueCostId) await db.delete(costsTable).where(eq(costsTable.id, issueCostId));
    if (materialId) await db.delete(warehouseMaterialsTable).where(eq(warehouseMaterialsTable.id, materialId));
    await db.delete(costsTable).where(eq(costsTable.createdBy, managerId));
    await db.delete(logsTable).where(eq(logsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await pool.end();
  });

  test("updates atomically, protects stock, and removes linked costs", async () => {
    const materialName = `Cement ${randomUUID()}`;
    const createdReceipt = await request("/api/warehouse/receipts", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-20",
        items: [{ itemName: materialName, quantity: 10, unitPrice: 2 }],
        confirmed: true,
      }),
    });
    assert.equal(createdReceipt.status, 201);
    receiptId = createdReceipt.body.id;
    const receiptItem = await db.select({ materialId: warehouseReceiptItemsTable.materialId })
      .from(warehouseReceiptItemsTable)
      .where(eq(warehouseReceiptItemsTable.receiptId, receiptId));
    assert.equal(receiptItem[0]?.materialId !== undefined, true);
    materialId = receiptItem[0]!.materialId;

    const createdIssue = await request("/api/warehouse/issues", {
      method: "POST",
      body: JSON.stringify({
        projectId,
        date: "2026-09-21",
        items: [{ materialId, quantity: 6 }],
      }),
    });
    assert.equal(createdIssue.status, 201);
    issueId = createdIssue.body.id;
    issueCostId = createdIssue.body.costId;

    const rejectedReceiptEdit = await request(`/api/warehouse/receipts/${receiptId}`, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-09-20",
        items: [{ itemName: materialName, quantity: 5, unitPrice: 9 }],
        confirmed: true,
      }),
    });
    assert.equal(rejectedReceiptEdit.status, 409);
    const unchangedReceipt = await db.select().from(warehouseReceiptItemsTable)
      .where(eq(warehouseReceiptItemsTable.receiptId, receiptId));
    assert.equal(Number(unchangedReceipt[0]!.quantity), 10);
    assert.equal(Number(unchangedReceipt[0]!.unitPrice), 2);

    const updatedIssue = await request(`/api/warehouse/issues/${issueId}`, {
      method: "PATCH",
      body: JSON.stringify({
        projectId,
        date: "2026-09-22",
        items: [{ materialId, quantity: 4 }],
      }),
    });
    assert.equal(updatedIssue.status, 200);
    assert.equal(updatedIssue.body.totalAmount, 8);
    const updatedCost = await db.select().from(costsTable).where(eq(costsTable.id, issueCostId));
    assert.equal(Number(updatedCost[0]!.amount), 8);

    const deletedCost = await request(`/api/costs/${issueCostId}`, { method: "DELETE" });
    assert.equal(deletedCost.status, 200);
    assert.equal((await db.select().from(warehouseIssuesTable).where(eq(warehouseIssuesTable.id, issueId))).length, 0);
    assert.equal((await db.select().from(warehouseIssueItemsTable).where(eq(warehouseIssueItemsTable.issueId, issueId))).length, 0);
    assert.equal((await db.select().from(costsTable).where(eq(costsTable.id, issueCostId))).length, 0);

    const deletedReceipt = await request(`/api/warehouse/receipts/${receiptId}`, { method: "DELETE" });
    assert.equal(deletedReceipt.status, 200);
    assert.equal((await db.select().from(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, receiptId))).length, 0);
  });
});