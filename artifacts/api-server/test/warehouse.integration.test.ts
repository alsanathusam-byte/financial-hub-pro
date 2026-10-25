import assert from "node:assert/strict";
import ExcelJS from "exceljs";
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
let independentReceiptId: number;
let keeperId: number;
let keeperToken: string;
const restockIds: number[] = [];

async function request(path: string, init: RequestInit = {}, requestToken = token) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${requestToken}`);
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
    const [keeper] = await db.insert(usersTable).values({
      username: `warehouse-keeper-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Warehouse integration keeper",
      role: "warehouse_keeper",
      active: true,
    }).returning({ id: usersTable.id });
    keeperId = keeper!.id;
    keeperToken = randomUUID();
    await db.insert(sessionsTable).values({ token: keeperToken, userId: keeperId });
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
    if (independentReceiptId) await db.delete(warehouseReceiptItemsTable).where(eq(warehouseReceiptItemsTable.receiptId, independentReceiptId));
    if (independentReceiptId) await db.delete(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, independentReceiptId));
    if (issueCostId) await db.delete(costsTable).where(eq(costsTable.id, issueCostId));
    for (const id of restockIds) {
      await db.delete(warehouseReceiptItemsTable).where(eq(warehouseReceiptItemsTable.receiptId, id));
      await db.delete(warehouseReceiptsTable).where(eq(warehouseReceiptsTable.id, id));
    }
    if (materialId) await db.delete(warehouseMaterialsTable).where(eq(warehouseMaterialsTable.id, materialId));
    await db.delete(costsTable).where(eq(costsTable.createdBy, managerId));
    await db.delete(logsTable).where(eq(logsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, keeperId));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await db.delete(usersTable).where(eq(usersTable.id, keeperId));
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

    assert.equal((await request(`/api/warehouse/materials/${materialId}`, { method: "DELETE" })).status, 409);
    assert.equal((await request(`/api/warehouse/materials/${materialId}`, { method: "DELETE" }, keeperToken)).status, 403);

    const independentReceipt = await request("/api/warehouse/receipts", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-21",
        items: [{ itemName: materialName, quantity: 10, unitPrice: 2 }],
        confirmed: true,
      }),
    });
    assert.equal(independentReceipt.status, 201);
    independentReceiptId = independentReceipt.body.id;
    assert.equal((await request(`/api/warehouse/receipts/${independentReceiptId}`, { method: "DELETE" })).status, 200);
    independentReceiptId = 0;
    const issueAfterReceiptDeletion = await db.select().from(warehouseIssueItemsTable)
      .where(eq(warehouseIssueItemsTable.issueId, issueId));
    const costAfterReceiptDeletion = await db.select().from(costsTable).where(eq(costsTable.id, issueCostId));
    assert.equal(issueAfterReceiptDeletion.length, 1);
    assert.equal(issueAfterReceiptDeletion[0]?.itemName, materialName);
    assert.equal(Number(issueAfterReceiptDeletion[0]?.unitPrice), 2);
    assert.equal(Number(costAfterReceiptDeletion[0]?.amount), 12);

    // Export actual stored lines, respecting material and destination filters.
    for (const reportType of ["warehouse_receipts", "warehouse_issues"]) {
      for (const format of ["xlsx", "pdf"]) {
        const exported = await request("/api/reports/export", {
          method: "POST",
          body: JSON.stringify({ reportType, format, materialSearch: materialName, projectId }),
        });
        assert.equal(exported.status, 200);
        const download = await fetch(exported.body.url);
        assert.equal(download.status, 200);
        const bytes = Buffer.from(await download.arrayBuffer());
        if (format === "pdf") {
          assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
        } else {
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(bytes as any);
          const rows: any[][] = [];
          workbook.worksheets[0]!.eachRow((row) => rows.push(row.values as any[]));
          const materialRows = rows.filter((row) => row.includes(materialName));
          assert.equal(materialRows.length, 1);
          assert(materialRows[0]!.includes(reportType === "warehouse_receipts" ? 10 : 6));
          assert(materialRows[0]!.includes(reportType === "warehouse_receipts" ? 20 : 12));
        }
      }
    }
    const emptyExport = await request("/api/reports/export", {
      method: "POST",
      body: JSON.stringify({ reportType: "warehouse_issues", format: "xlsx", materialSearch: materialName, projectId: -1 }),
    });
    assert.equal(emptyExport.status, 200);
    const emptyWorkbook = new ExcelJS.Workbook();
    await emptyWorkbook.xlsx.load(Buffer.from(await (await fetch(emptyExport.body.url)).arrayBuffer()) as any);
    emptyWorkbook.worksheets[0]!.eachRow((row) => {
      assert(!(row.values as any[]).includes(materialName));
    });

    const restock = await request("/api/warehouse/receipts", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-22", confirmed: true,
        items: [{ itemName: materialName, quantity: 5, unitPrice: 2 }],
      }),
    });
    assert.equal(restock.status, 201);
    restockIds.push(restock.body.id);
    try {
      const balance = await request("/api/warehouse/summary");
      const matches = balance.body.materials.filter((material: any) => material.name === materialName);
      assert.equal(matches.length, 1);
      assert.equal(matches[0].id, materialId);
      assert.equal(matches[0].totalReceived, 15);
      assert.equal(matches[0].available, 9);
      assert.equal(matches[0].unitPrice, 2);
      const original = await db.select().from(warehouseReceiptItemsTable)
        .where(eq(warehouseReceiptItemsTable.receiptId, receiptId));
      assert.equal(Number(original[0]!.quantity), 10);
      assert.equal(Number(original[0]!.unitPrice), 2);

      const newPriceKept = await request("/api/warehouse/receipts", {
        method: "POST",
        body: JSON.stringify({
          date: "2026-09-22", confirmed: true,
          items: [{ itemName: materialName, quantity: 3, unitPrice: 3, mergeIntoMaterialId: materialId, updateMaterialPrice: false }],
        }),
      });
      assert.equal(newPriceKept.status, 201);
      restockIds.push(newPriceKept.body.id);
      let current = await request("/api/warehouse/summary");
      let currentMaterial = current.body.materials.find((item: any) => item.id === materialId);
      assert.equal(currentMaterial.totalReceived, 18);
      assert.equal(currentMaterial.unitPrice, 2);

      const newPriceAccepted = await request("/api/warehouse/receipts", {
        method: "POST",
        body: JSON.stringify({
          date: "2026-09-22", confirmed: true,
          items: [{ itemName: `${materialName} similar`, quantity: 2, unitPrice: 4, mergeIntoMaterialId: materialId, updateMaterialPrice: true }],
        }),
      });
      assert.equal(newPriceAccepted.status, 201);
      restockIds.push(newPriceAccepted.body.id);
      current = await request("/api/warehouse/summary");
      currentMaterial = current.body.materials.find((item: any) => item.id === materialId);
      assert.equal(currentMaterial.totalReceived, 20);
      assert.equal(currentMaterial.unitPrice, 4);
      const originalAfterPriceChange = await db.select().from(warehouseReceiptItemsTable)
        .where(eq(warehouseReceiptItemsTable.receiptId, receiptId));
      assert.equal(Number(originalAfterPriceChange[0]!.unitPrice), 2);

      const keeperPriceChange = await request("/api/warehouse/receipts", {
        method: "POST",
        body: JSON.stringify({
          date: "2026-09-22", confirmed: true,
          items: [{ itemName: materialName, quantity: 1, unitPrice: 5, mergeIntoMaterialId: materialId, updateMaterialPrice: true }],
        }),
      }, keeperToken);
      assert.equal(keeperPriceChange.status, 403);
      const badMaterialId = await request("/api/warehouse/receipts", {
        method: "POST",
        body: JSON.stringify({
          date: "2026-09-22", confirmed: true,
          items: [{ itemName: materialName, quantity: 1, unitPrice: 5, mergeIntoMaterialId: 999999, updateMaterialPrice: false }],
        }),
      });
      assert.equal(badMaterialId.status, 400);
    } finally {
      for (const id of restockIds) {
        assert.equal((await request(`/api/warehouse/receipts/${id}`, { method: "DELETE" })).status, 200);
      }
      restockIds.length = 0;
    }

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

    const renamedReceipt = await request(`/api/warehouse/receipts/${receiptId}`, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-09-20",
        items: [{ itemName: materialName.toUpperCase(), quantity: 10, unitPrice: 9 }],
        confirmed: true,
      }),
    });
    assert.equal(renamedReceipt.status, 200);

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
    assert.equal(updatedIssue.body.items[0]?.itemName, materialName);
    assert.equal(updatedIssue.body.items[0]?.unitPrice, 2);
    const updatedCost = await db.select().from(costsTable).where(eq(costsTable.id, issueCostId));
    assert.equal(Number(updatedCost[0]!.amount), 8);
    const savedCostItems = JSON.parse(String(updatedCost[0]!.invoiceItems));
    assert.equal(savedCostItems[0]?.itemName, materialName);
    assert.equal(savedCostItems[0]?.unitPrice, 2);

    const finalIssue = await request(`/api/warehouse/issues/${issueId}`, {
      method: "PATCH",
      body: JSON.stringify({
        projectId,
        date: "2026-09-22",
        items: [{ materialId, quantity: 10 }],
      }),
    });
    assert.equal(finalIssue.status, 200);
    assert.equal(finalIssue.body.totalAmount, 20);
    const archived = await request(`/api/warehouse/materials/${materialId}`, { method: "DELETE" });
    assert.equal(archived.status, 200);
    const archivedSummary = await request("/api/warehouse/summary");
    assert.equal(archivedSummary.body.materials.some((material: any) => material.id === materialId), false);
    const issueMovement = archivedSummary.body.movements.find((movement: any) => movement.id === issueId);
    assert.equal(issueMovement.items[0]?.itemName, materialName);
    assert.equal(issueMovement.items[0]?.unitPrice, 2);
    assert.equal(issueMovement.amount, 20);
    const costAfterArchive = await db.select().from(costsTable).where(eq(costsTable.id, issueCostId));
    assert.equal(Number(costAfterArchive[0]!.amount), 20);
    assert.equal(JSON.parse(String(costAfterArchive[0]!.invoiceItems))[0]?.itemName, materialName);
    const unchangedArchivedIssue = await request(`/api/warehouse/issues/${issueId}`, {
      method: "PATCH",
      body: JSON.stringify({
        projectId,
        date: "2026-09-22",
        items: [{ materialId, quantity: 10 }],
      }),
    });
    assert.equal(unchangedArchivedIssue.status, 200);
    const changedArchivedIssue = await request(`/api/warehouse/issues/${issueId}`, {
      method: "PATCH",
      body: JSON.stringify({
        projectId,
        date: "2026-09-22",
        items: [{ materialId, quantity: 9 }],
      }),
    });
    assert.equal(changedArchivedIssue.status, 409);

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