import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import app from "../src/app.ts";
import {
  costsTable,
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  supplierPaymentsTable,
  suppliersTable,
  usersTable,
} from "@workspace/db";

type JsonBody = Record<string, any> | any[];

let server: Server;
let baseUrl: string;
let authToken: string;
let managerId: number;
let supplierId: number;
let projectId: number;
let otherProjectId: number;

async function jsonRequest(path: string, init: RequestInit = {}): Promise<{
  status: number;
  body: JsonBody;
}> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${authToken}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  return {
    status: response.status,
    body: await response.json() as JsonBody,
  };
}

function record(body: JsonBody): Record<string, any> {
  assert(!Array.isArray(body));
  return body;
}

function rows(body: JsonBody): any[] {
  assert(Array.isArray(body));
  return body;
}

describe("supplier payment project totals", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `supplier-payment-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Supplier payment integration test",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [supplier] = await db.insert(suppliersTable).values({
      name: `Supplier payment test ${randomUUID()}`,
    }).returning({ id: suppliersTable.id });
    supplierId = supplier!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Supplier payment project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;

    const [otherProject] = await db.insert(projectsTable).values({
      name: `Supplier payment other project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    otherProjectId = otherProject!.id;

    await db.insert(costsTable).values([
      {
        date: "2026-09-08",
        projectId,
        amount: "100",
        description: "Supplier payment project materials",
        category: "materials",
        supplierId,
        createdBy: managerId,
      },
      {
        date: "2026-09-09",
        projectId: otherProjectId,
        amount: "70",
        description: "Supplier payment other project materials",
        category: "materials",
        supplierId,
        createdBy: managerId,
      },
    ]);

    authToken = randomUUID();
    await db.insert(sessionsTable).values({
      token: authToken,
      userId: managerId,
    });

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
    await db.delete(supplierPaymentsTable).where(eq(supplierPaymentsTable.supplierId, supplierId));
    await db.delete(costsTable).where(eq(costsTable.createdBy, managerId));
    await db.delete(logsTable).where(eq(logsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
    await db.delete(suppliersTable).where(eq(suppliersTable.id, supplierId));
    await db.delete(projectsTable).where(and(
      eq(projectsTable.id, projectId),
      eq(projectsTable.status, "active"),
    ));
    await db.delete(projectsTable).where(and(
      eq(projectsTable.id, otherProjectId),
      eq(projectsTable.status, "active"),
    ));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await pool.end();
  });

  test("keeps supplier and project totals accurate across create, move, filter, invalid project, and delete", async () => {
    const generalPayment = await jsonRequest(`/api/suppliers/${supplierId}/payments`, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-10",
        amount: 12,
        notes: "Existing general payment",
      }),
    });
    assert.equal(generalPayment.status, 201);
    const generalPaymentBody = record(generalPayment.body);
    assert.equal(generalPaymentBody.projectId, null);

    const projectPayment = await jsonRequest(`/api/suppliers/${supplierId}/payments`, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-11",
        amount: 30,
        projectId,
        notes: "Project payment",
      }),
    });
    assert.equal(projectPayment.status, 201);
    const projectPaymentBody = record(projectPayment.body);
    const projectPaymentId = projectPaymentBody.id;
    assert.equal(projectPaymentBody.projectId, projectId);
    assert.equal(projectPaymentBody.projectName, (await db
      .select({ name: projectsTable.name })
      .from(projectsTable)
      .where(eq(projectsTable.id, projectId)))[0]!.name);

    const supplierSummary = await jsonRequest(`/api/suppliers/${supplierId}`);
    assert.equal(supplierSummary.status, 200);
    const supplierSummaryBody = record(supplierSummary.body);
    assert.deepEqual(
      {
        purchaseTotal: supplierSummaryBody.purchaseTotal,
        paidTotal: supplierSummaryBody.paidTotal,
        balance: supplierSummaryBody.balance,
      },
      { purchaseTotal: 170, paidTotal: 42, balance: 128 },
    );
    assert.deepEqual(
      rows(supplierSummaryBody.payments).map((payment) => payment.amount).sort((a, b) => a - b),
      [12, 30],
    );

    const projectSupplierSummary = await jsonRequest(`/api/suppliers/${supplierId}?projectId=${projectId}`);
    assert.equal(projectSupplierSummary.status, 200);
    assert.deepEqual(
      {
        purchaseTotal: record(projectSupplierSummary.body).purchaseTotal,
        paidTotal: record(projectSupplierSummary.body).paidTotal,
        balance: record(projectSupplierSummary.body).balance,
      },
      { purchaseTotal: 100, paidTotal: 30, balance: 70 },
    );
    assert.deepEqual(rows(record(projectSupplierSummary.body).payments).map((payment) => payment.id), [projectPaymentId]);

    const otherProjectSupplierSummary = await jsonRequest(`/api/suppliers/${supplierId}?projectId=${otherProjectId}`);
    assert.equal(otherProjectSupplierSummary.status, 200);
    assert.deepEqual(
      {
        purchaseTotal: record(otherProjectSupplierSummary.body).purchaseTotal,
        paidTotal: record(otherProjectSupplierSummary.body).paidTotal,
        balance: record(otherProjectSupplierSummary.body).balance,
      },
      { purchaseTotal: 70, paidTotal: 0, balance: 70 },
    );
    assert.deepEqual(rows(record(otherProjectSupplierSummary.body).payments), []);

    const filteredPayments = await jsonRequest(`/api/suppliers/${supplierId}/payments?projectId=${projectId}`);
    assert.equal(filteredPayments.status, 200);
    assert.deepEqual(rows(filteredPayments.body).map((payment) => payment.id), [projectPaymentId]);

    const projectSummary = await jsonRequest(`/api/projects/${projectId}/summary`);
    assert.equal(projectSummary.status, 200);
    const projectSummaryBody = record(projectSummary.body);
    assert.deepEqual(
      rows(projectSummaryBody.supplierPayments).map((payment) => ({
        id: payment.id,
        amount: payment.amount,
        projectId: payment.projectId,
        supplierId: payment.supplierId,
      })),
      [{ id: projectPaymentId, amount: 30, projectId, supplierId }],
    );

    const invalidCreate = await jsonRequest(`/api/suppliers/${supplierId}/payments`, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-12",
        amount: 5,
        projectId: 999999999,
      }),
    });
    assert.equal(invalidCreate.status, 404);
    assert.equal(record(invalidCreate.body).message, "المشروع غير موجود");

    const invalidUpdate = await jsonRequest(`/api/supplier-payments/${projectPaymentId}`, {
      method: "PATCH",
      body: JSON.stringify({ projectId: 999999999 }),
    });
    assert.equal(invalidUpdate.status, 404);
    assert.equal(record(invalidUpdate.body).message, "المشروع غير موجود");

    const movedToGeneral = await jsonRequest(`/api/supplier-payments/${projectPaymentId}`, {
      method: "PATCH",
      body: JSON.stringify({ projectId: null }),
    });
    assert.equal(movedToGeneral.status, 200);
    assert.equal(record(movedToGeneral.body).projectId, null);

    const projectSummaryAfterMove = await jsonRequest(`/api/projects/${projectId}/summary`);
    assert.equal(projectSummaryAfterMove.status, 200);
    assert.deepEqual(rows(record(projectSummaryAfterMove.body).supplierPayments), []);

    const projectSupplierSummaryAfterMove = await jsonRequest(`/api/suppliers/${supplierId}?projectId=${projectId}`);
    assert.equal(projectSupplierSummaryAfterMove.status, 200);
    assert.deepEqual(
      {
        purchaseTotal: record(projectSupplierSummaryAfterMove.body).purchaseTotal,
        paidTotal: record(projectSupplierSummaryAfterMove.body).paidTotal,
        balance: record(projectSupplierSummaryAfterMove.body).balance,
      },
      { purchaseTotal: 100, paidTotal: 0, balance: 100 },
    );

    const supplierSummaryAfterMove = await jsonRequest(`/api/suppliers/${supplierId}`);
    assert.equal(supplierSummaryAfterMove.status, 200);
    assert.deepEqual(
      {
        purchaseTotal: record(supplierSummaryAfterMove.body).purchaseTotal,
        paidTotal: record(supplierSummaryAfterMove.body).paidTotal,
        balance: record(supplierSummaryAfterMove.body).balance,
      },
      { purchaseTotal: 170, paidTotal: 42, balance: 128 },
    );
    assert.deepEqual(
      rows(record(supplierSummaryAfterMove.body).payments)
        .map((payment) => ({ id: payment.id, amount: payment.amount, projectId: payment.projectId }))
        .sort((a, b) => a.id - b.id),
      [
        { id: generalPaymentBody.id, amount: 12, projectId: null },
        { id: projectPaymentId, amount: 30, projectId: null },
      ].sort((a, b) => a.id - b.id),
    );

    const deletePayment = await jsonRequest(`/api/supplier-payments/${projectPaymentId}`, {
      method: "DELETE",
    });
    assert.equal(deletePayment.status, 200);

    const supplierSummaryAfterDelete = await jsonRequest(`/api/suppliers/${supplierId}`);
    assert.equal(supplierSummaryAfterDelete.status, 200);
    assert.deepEqual(
      {
        purchaseTotal: record(supplierSummaryAfterDelete.body).purchaseTotal,
        paidTotal: record(supplierSummaryAfterDelete.body).paidTotal,
        balance: record(supplierSummaryAfterDelete.body).balance,
      },
      { purchaseTotal: 170, paidTotal: 12, balance: 158 },
    );
    assert.deepEqual(
      rows(record(supplierSummaryAfterDelete.body).payments).map((payment) => ({
        id: payment.id,
        amount: payment.amount,
        projectId: payment.projectId,
      })),
      [{ id: generalPaymentBody.id, amount: 12, projectId: null }],
    );
  });
});