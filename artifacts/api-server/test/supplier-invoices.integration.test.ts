import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { and, eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import { deleteObject, getStoredObjectKey } from "../src/lib/storage.ts";
import {
  costsTable,
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  supplierInvoiceMessagesTable,
  supplierInvoiceNegotiationsTable,
  supplierInvoiceSubmissionsTable,
  suppliersTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";

type JsonBody = Record<string, any> | any[];

let server: Server;
let baseUrl: string;
let managerToken: string;
let supplierToken: string;
let otherSupplierToken: string;
let managerId = 0;
let supplierId = 0;
let otherSupplierId = 0;
let supplierUserId = 0;
let otherSupplierUserId = 0;
let projectId = 0;
let unassignedProjectId = 0;
let invoiceId = 0;
let uploadedPhotoKey: string | null = null;

async function request(token: string, path: string, init: RequestInit = {}): Promise<{
  status: number;
  body: JsonBody;
}> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  return { status: response.status, body: await response.json() as JsonBody };
}

function record(body: JsonBody): Record<string, any> {
  assert(!Array.isArray(body));
  return body;
}

function list(body: JsonBody): any[] {
  assert(Array.isArray(body));
  return body;
}

describe("supplier invoice portal and approval", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `supplier-invoice-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Supplier invoice manager test",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [supplier] = await db.insert(suppliersTable).values({
      name: `Supplier invoice test ${randomUUID()}`,
    }).returning({ id: suppliersTable.id });
    supplierId = supplier!.id;

    const [otherSupplier] = await db.insert(suppliersTable).values({
      name: `Other invoice supplier ${randomUUID()}`,
    }).returning({ id: suppliersTable.id });
    otherSupplierId = otherSupplier!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Supplier invoice assigned project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;

    const [unassignedProject] = await db.insert(projectsTable).values({
      name: `Supplier invoice unassigned project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    unassignedProjectId = unassignedProject!.id;

    managerToken = randomUUID();
    await db.insert(sessionsTable).values({ token: managerToken, userId: managerId });
    server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    if (server?.listening) {
      server.close();
      await once(server, "close");
    }
    if (uploadedPhotoKey) await deleteObject(uploadedPhotoKey);
    if (invoiceId) {
      const negotiationRows = await db.select({ id: supplierInvoiceNegotiationsTable.id })
        .from(supplierInvoiceNegotiationsTable)
        .where(eq(supplierInvoiceNegotiationsTable.submissionId, invoiceId));
      const negotiationIds = negotiationRows.map((row) => row.id);
      if (negotiationIds.length) {
        await db.delete(supplierInvoiceMessagesTable)
          .where(inArray(supplierInvoiceMessagesTable.negotiationId, negotiationIds));
      }
      await db.delete(supplierInvoiceNegotiationsTable)
        .where(eq(supplierInvoiceNegotiationsTable.submissionId, invoiceId));
      await db.delete(supplierInvoiceSubmissionsTable)
        .where(eq(supplierInvoiceSubmissionsTable.id, invoiceId));
    }
    if (supplierId) {
      await db.delete(costsTable).where(eq(costsTable.supplierId, supplierId));
    }
    const userIds = [managerId, supplierUserId, otherSupplierUserId].filter((id) => id > 0);
    if (userIds.length) {
      await db.delete(userProjectsTable).where(inArray(userProjectsTable.userId, userIds));
      await db.delete(sessionsTable).where(inArray(sessionsTable.userId, userIds));
      await db.delete(logsTable).where(inArray(logsTable.userId, userIds));
      await db.delete(usersTable).where(inArray(usersTable.id, userIds));
    }
    if (supplierId) await db.delete(suppliersTable).where(eq(suppliersTable.id, supplierId));
    if (otherSupplierId) await db.delete(suppliersTable).where(eq(suppliersTable.id, otherSupplierId));
    if (projectId) await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    if (unassignedProjectId) await db.delete(projectsTable).where(eq(projectsTable.id, unassignedProjectId));
    await pool.end();
  });

  test("restricts access, keeps submissions pending, negotiates prices, and posts one final cost", async () => {
    const accountSave = await request(managerToken, `/api/suppliers/${supplierId}/account`, {
      method: "PUT",
      body: JSON.stringify({
        username: `supplier-user-${randomUUID()}`,
        password: "supplier-test-pass",
        active: true,
        projectIds: [projectId],
      }),
    });
    assert.equal(accountSave.status, 201);
    assert.deepEqual(record(accountSave.body).projectIds, [projectId]);
    supplierUserId = record((await db.select({ id: usersTable.id }).from(usersTable)
      .where(eq(usersTable.supplierId, supplierId)))[0]!).id;
    supplierToken = randomUUID();
    await db.insert(sessionsTable).values({ token: supplierToken, userId: supplierUserId });

    const accountRead = await request(managerToken, `/api/suppliers/${supplierId}/account`);
    assert.equal(accountRead.status, 200);
    assert.equal(record(record(accountRead.body).account).username, record(accountSave.body).username);

    const imageBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLqkAAAAASUVORK5CYII=",
      "base64",
    );
    const uploaded = await request(supplierToken, "/api/uploads/invoice", {
      method: "POST",
      body: JSON.stringify({ imageBase64: imageBytes.toString("base64"), mimeType: "image/png" }),
    });
    assert.equal(uploaded.status, 201);
    const photoUrl = record(uploaded.body).url as string;
    assert.equal(typeof photoUrl, "string");
    uploadedPhotoKey = getStoredObjectKey(photoUrl);
    assert(uploadedPhotoKey);
    const storedPhoto = await fetch(photoUrl);
    assert.equal(storedPhoto.status, 200);
    assert.deepEqual(Buffer.from(await storedPhoto.arrayBuffer()), imageBytes);

    const otherUsername = `other-supplier-user-${randomUUID()}`;
    const [otherUser] = await db.insert(usersTable).values({
      username: otherUsername,
      passwordHash: "not-used-by-tests",
      name: "Other supplier test",
      role: "supplier",
      supplierId: otherSupplierId,
      active: true,
    }).returning({ id: usersTable.id });
    otherSupplierUserId = otherUser!.id;
    otherSupplierToken = randomUUID();
    await db.insert(sessionsTable).values({ token: otherSupplierToken, userId: otherSupplierUserId });

    const availableProjects = await request(supplierToken, "/api/supplier-portal/projects");
    assert.equal(availableProjects.status, 200);
    assert.deepEqual(list(availableProjects.body).map((project) => project.id), [projectId]);

    const unauthorizedProjectSubmit = await request(supplierToken, "/api/supplier-portal/invoices", {
      method: "POST",
      body: JSON.stringify({
        projectId: unassignedProjectId,
        date: "2026-10-01",
        description: "Unassigned project invoice",
        invoiceGroups: [{ items: [{ itemName: "Cement", quantity: 1, unitPrice: 2 }] }],
      }),
    });
    assert.equal(unauthorizedProjectSubmit.status, 403);

    const submitted = await request(supplierToken, "/api/supplier-portal/invoices", {
      method: "POST",
      body: JSON.stringify({
        projectId,
        date: "2026-10-02",
        description: "Cement and steel delivery",
        invoicePhotoUrls: [photoUrl],
        invoiceGroups: [{
          invoiceTotal: 80,
          items: [
            { itemName: "Cement", quantity: 2, unitPrice: 25, printedTotal: 50 },
            { itemName: "Steel", quantity: 2, unitPrice: 15, printedTotal: 30 },
          ],
        }],
      }),
    });
    assert.equal(submitted.status, 201);
    const submittedInvoice = record(submitted.body);
    invoiceId = submittedInvoice.id;
    assert.equal(submittedInvoice.status, "pending");
    assert.equal(submittedInvoice.amount, 80);
    assert.equal(submittedInvoice.managerActionCount, 1);
    assert.equal(submittedInvoice.supplierActionCount, 0);

    const supplierInvoiceList = await request(supplierToken, "/api/supplier-portal/invoices");
    assert.equal(supplierInvoiceList.status, 200);
    assert.equal(list(supplierInvoiceList.body)[0].id, invoiceId);
    const wrongSupplierRead = await request(otherSupplierToken, `/api/supplier-invoices/${invoiceId}`);
    assert.equal(wrongSupplierRead.status, 403);

    const projectPending = await request(managerToken, `/api/projects/${projectId}/supplier-invoices`);
    assert.equal(projectPending.status, 200);
    assert.deepEqual(list(projectPending.body).map((invoice) => invoice.id), [invoiceId]);
    const managerSupplierDetail = await request(managerToken, `/api/suppliers/${supplierId}`);
    assert.equal(managerSupplierDetail.status, 200);
    assert.deepEqual(list(record(managerSupplierDetail.body).pendingInvoices).map((invoice) => invoice.id), [invoiceId]);
    assert.equal(record(managerSupplierDetail.body).pendingInvoiceCount, 1);
    assert.equal(record(managerSupplierDetail.body).managerActionCount, 1);
    assert.equal(record(managerSupplierDetail.body).purchaseTotal, 0);
    const pendingCosts = await request(managerToken, `/api/costs?projectId=${projectId}`);
    assert.equal(pendingCosts.status, 200);
    assert.deepEqual(list(pendingCosts.body), []);

    const projectsBeforeApproval = await request(managerToken, "/api/projects");
    assert.equal(projectsBeforeApproval.status, 200);
    assert.equal(list(projectsBeforeApproval.body).find((project) => project.id === projectId).totalCosts, 0);
    const supplierCannotPostCost = await request(supplierToken, "/api/costs", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-10-02",
        projectId,
        amount: 80,
        description: "Direct supplier ledger write",
        category: "invoice",
      }),
    });
    assert.equal(supplierCannotPostCost.status, 403);

    const managerPriceRequest = await request(managerToken, `/api/supplier-invoices/${invoiceId}/negotiations`, {
      method: "POST",
      body: JSON.stringify({
        groupIndex: 0,
        itemIndex: 0,
        requestedUnitPrice: 20,
        message: "يرجى تعديل سعر الإسمنت إلى 20 دينارًا.",
      }),
    });
    assert.equal(managerPriceRequest.status, 200);
    assert.equal(record(managerPriceRequest.body).managerActionCount, 0);
    assert.equal(record(managerPriceRequest.body).supplierActionCount, 1);
    const firstNegotiationId = record(managerPriceRequest.body).negotiations[0].id;

    const supplierCounteroffer = await request(supplierToken, `/api/supplier-invoice-negotiations/${firstNegotiationId}/respond`, {
      method: "POST",
      body: JSON.stringify({
        action: "counteroffer",
        proposedUnitPrice: 22,
        message: "يمكنني تعديل السعر إلى 22 دينارًا.",
      }),
    });
    assert.equal(supplierCounteroffer.status, 200);
    assert.equal(record(supplierCounteroffer.body).negotiations[0].status, "awaiting_manager");
    assert.equal(record(supplierCounteroffer.body).managerActionCount, 1);
    assert.equal(record(supplierCounteroffer.body).supplierActionCount, 0);

    const managerAcceptsCounter = await request(managerToken, `/api/supplier-invoice-negotiations/${firstNegotiationId}/accept-counteroffer`, {
      method: "POST",
      body: JSON.stringify({ message: "تم قبول العرض البديل." }),
    });
    assert.equal(managerAcceptsCounter.status, 200);
    assert.equal(record(managerAcceptsCounter.body).negotiations[0].agreedUnitPrice, 22);
    assert.equal(record(managerAcceptsCounter.body).managerActionCount, 1);

    const secondPriceRequest = await request(managerToken, `/api/supplier-invoices/${invoiceId}/negotiations`, {
      method: "POST",
      body: JSON.stringify({
        groupIndex: 0,
        itemIndex: 1,
        requestedUnitPrice: 13,
        message: "يرجى تعديل سعر الحديد إلى 13 دينارًا.",
      }),
    });
    assert.equal(secondPriceRequest.status, 200);
    const secondNegotiation = record(secondPriceRequest.body).negotiations.find((entry: any) => entry.itemIndex === 1);
    const supplierAcceptsRequest = await request(supplierToken, `/api/supplier-invoice-negotiations/${secondNegotiation.id}/respond`, {
      method: "POST",
      body: JSON.stringify({
        action: "accept",
        message: "أوافق على السعر المطلوب.",
      }),
    });
    assert.equal(supplierAcceptsRequest.status, 200);
    assert.equal(record(supplierAcceptsRequest.body).negotiations.find((entry: any) => entry.itemIndex === 1).agreedUnitPrice, 13);
    assert.equal(record(supplierAcceptsRequest.body).managerActionCount, 1);
    assert.equal(record(supplierAcceptsRequest.body).supplierActionCount, 0);

    const detail = await request(supplierToken, `/api/supplier-invoices/${invoiceId}`);
    assert.equal(detail.status, 200);
    assert.deepEqual(record(detail.body).invoicePhotoUrls, [photoUrl]);
    assert.equal(list(record(detail.body).negotiations[0].messages).length, 3);
    assert.equal(list(record(detail.body).negotiations[1].messages).length, 2);

    const approvals = await Promise.all([
      request(managerToken, `/api/supplier-invoices/${invoiceId}`, { method: "POST" }),
      request(managerToken, `/api/supplier-invoices/${invoiceId}`, { method: "POST" }),
    ]);
    assert.deepEqual(approvals.map((response) => response.status).sort(), [200, 201]);
    const approved = record(approvals.find((response) => response.status === 201)!.body);
    const concurrentRetry = record(approvals.find((response) => response.status === 200)!.body);
    assert.equal(approved.status, "approved");
    assert.equal(approved.amount, 70);
    assert.equal(approved.invoiceGroups[0].invoiceTotal, 80);
    assert.equal(concurrentRetry.status, "approved");
    assert.equal(concurrentRetry.costId, approved.costId);
    const reopenedApprovedInvoice = await request(supplierToken, `/api/supplier-invoices/${invoiceId}`);
    assert.equal(reopenedApprovedInvoice.status, 200);
    assert.deepEqual(record(reopenedApprovedInvoice.body).invoicePhotoUrls, [photoUrl]);
    assert.equal(
      list(record(reopenedApprovedInvoice.body).negotiations[0].messages).length,
      3,
    );
    assert.equal(
      record(reopenedApprovedInvoice.body).negotiations[0].agreedUnitPrice,
      22,
    );
    assert.equal(approved.invoiceGroups[0].items[0].unitPrice, 25);
    assert.equal(approved.invoiceGroups[0].items[0].printedTotal, 50);
    assert.equal(approved.invoiceGroups[0].items[0].totalPrice, 50);
    assert.equal(approved.negotiations.find((entry: any) => entry.itemIndex === 0).agreedUnitPrice, 22);

    const costsAfterApproval = await request(managerToken, `/api/costs?projectId=${projectId}`);
    assert.equal(costsAfterApproval.status, 200);
    assert.equal(list(costsAfterApproval.body).length, 1);
    assert.equal(list(costsAfterApproval.body)[0].amount, 70);

    const supplierTotalsAfterApproval = await request(managerToken, `/api/suppliers/${supplierId}`);
    assert.equal(record(supplierTotalsAfterApproval.body).purchaseTotal, 70);
    const projectsAfterApproval = await request(managerToken, "/api/projects");
    assert.equal(list(projectsAfterApproval.body).find((project) => project.id === projectId).totalCosts, 70);
    const pendingAfterApproval = await request(managerToken, `/api/projects/${projectId}/supplier-invoices`);
    assert.deepEqual(list(pendingAfterApproval.body), []);

    const savedCost = await db.select().from(costsTable)
      .where(and(eq(costsTable.supplierId, supplierId), eq(costsTable.projectId, projectId)));
    assert.equal(savedCost.length, 1);
    const savedInvoice = await db.select().from(supplierInvoiceSubmissionsTable)
      .where(eq(supplierInvoiceSubmissionsTable.id, invoiceId));
    assert.equal(savedInvoice.length, 1);
    assert.equal(savedInvoice[0]!.status, "approved");
    assert.equal(savedInvoice[0]!.costId, savedCost[0]!.id);
    assert.equal(savedCost[0]!.createdBy, supplierUserId);
    const approvedCostGroups = JSON.parse(savedCost[0]!.invoiceGroups ?? "[]");
    assert.equal(approvedCostGroups[0].invoiceTotal, 80);
    assert.equal(approvedCostGroups[0].items[0].unitPrice, 22);
    assert.equal(approvedCostGroups[0].items[0].totalPrice, 44);
    assert.equal(approvedCostGroups[0].items[0].printedTotal, 50);
  });
});
