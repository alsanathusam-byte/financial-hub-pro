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
  paymentsTable,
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
let managerToken: string;
let accountantToken: string;
let managerId: number;
let accountantId: number;
let projectId: number;
let supplierId: number;

async function request(path: string, token: string, init: RequestInit = {}) {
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

function rows(body: JsonBody): any[] {
  assert(Array.isArray(body));
  return body;
}

describe("accountant project-only costs", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `project-cost-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Project cost manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    const [accountant] = await db.insert(usersTable).values({
      username: `project-cost-accountant-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Project cost accountant",
      role: "accountant",
      active: true,
    }).returning({ id: usersTable.id });
    const [project] = await db.insert(projectsTable).values({
      name: `Accountant project cost ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    const [supplier] = await db.insert(suppliersTable).values({
      name: `Project cost supplier ${randomUUID()}`,
    }).returning({ id: suppliersTable.id });

    managerId = manager!.id;
    accountantId = accountant!.id;
    projectId = project!.id;
    supplierId = supplier!.id;
    managerToken = randomUUID();
    accountantToken = randomUUID();
    await db.insert(sessionsTable).values([
      { token: managerToken, userId: managerId },
      { token: accountantToken, userId: accountantId },
    ]);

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
    await db.delete(costsTable).where(eq(costsTable.createdBy, accountantId));
    await db.delete(paymentsTable).where(eq(paymentsTable.createdBy, accountantId));
    await db.delete(supplierPaymentsTable).where(eq(supplierPaymentsTable.createdBy, accountantId));
    await db.delete(logsTable).where(eq(logsTable.userId, accountantId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, accountantId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
    await db.delete(suppliersTable).where(eq(suppliersTable.id, supplierId));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await db.delete(usersTable).where(eq(usersTable.id, accountantId));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await pool.end();
  });

  test("keeps project-only costs visible without reducing accountant balance", async () => {
    const created = await request("/api/costs", accountantToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        projectId,
        amount: 100,
        description: "مواد للمشروع خارج رصيد المحاسب",
        category: "materials",
        supplierId,
        affectsAccountBalance: false,
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(record(created.body).affectsAccountBalance, false);
    const costId = record(created.body).id as number;

    const report = await request("/api/reports/accountant", accountantToken);
    assert.equal(report.status, 200);
    const reportBody = record(report.body);
    assert.equal(reportBody.totalSpent, 0);
    assert.equal(reportBody.remaining, 0);
    assert.equal(rows(reportBody.costs).length, 1);
    assert.equal(rows(reportBody.costs)[0].affectsAccountBalance, false);

    const managerReport = await request("/api/reports/accountant", managerToken);
    assert.ok(Number(record(managerReport.body).totalSpent) >= 100);

    const projectSummary = await request(`/api/projects/${projectId}/summary`, managerToken);
    assert.equal(projectSummary.status, 200);
    assert.equal(rows(record(projectSummary.body).costs)[0].amount, 100);

    const supplierList = await request("/api/suppliers", accountantToken);
    assert.equal(supplierList.status, 200);
    const supplier = rows(supplierList.body).find((entry) => entry.id === supplierId);
    assert.equal(supplier?.balance, 100);

    const correctedToDeduct = await request(`/api/costs/${costId}`, accountantToken, {
      method: "PATCH",
      body: JSON.stringify({ affectsAccountBalance: true }),
    });
    assert.equal(correctedToDeduct.status, 200);
    assert.equal(record(correctedToDeduct.body).affectsAccountBalance, true);
    const correctedReport = await request("/api/reports/accountant", accountantToken);
    assert.equal(record(correctedReport.body).totalSpent, 100);
    assert.equal(record(correctedReport.body).remaining, -100);

    const correctedBackToProjectOnly = await request(`/api/costs/${costId}`, accountantToken, {
      method: "PATCH",
      body: JSON.stringify({ affectsAccountBalance: false }),
    });
    assert.equal(correctedBackToProjectOnly.status, 200);
    assert.equal(record(correctedBackToProjectOnly.body).affectsAccountBalance, false);
    const finalReport = await request("/api/reports/accountant", accountantToken);
    assert.equal(record(finalReport.body).totalSpent, 0);
  });

  test("preserves normal balance deductions and limits the exclusion option to accountants", async () => {
    const unauthorized = await request("/api/costs", managerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        projectId,
        amount: 50,
        description: "محاولة استثناء غير مصرح بها",
        category: "materials",
        affectsAccountBalance: false,
      }),
    });
    assert.equal(unauthorized.status, 403);

    const normalCost = await request("/api/costs", accountantToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        projectId,
        amount: 25,
        description: "مصروف عادي",
        category: "materials",
      }),
    });
    assert.equal(normalCost.status, 201);
    assert.equal(record(normalCost.body).affectsAccountBalance, true);
    const managerUpdate = await request(`/api/costs/${record(normalCost.body).id}`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ affectsAccountBalance: false }),
    });
    assert.equal(managerUpdate.status, 403);

    const report = await request("/api/reports/accountant", accountantToken);
    assert.equal(report.status, 200);
    const reportBody = record(report.body);
    assert.equal(reportBody.totalSpent, 25);
    assert.equal(reportBody.remaining, -25);
    assert.equal(rows(reportBody.costs).length, 2);

    const managerAccountantDetail = await request(`/api/reports/accountant?userId=${accountantId}`, managerToken);
    assert.equal(managerAccountantDetail.status, 200);
    assert.equal(record(managerAccountantDetail.body).totalSpent, 25);

    const managerGlobalReport = await request("/api/reports/accountant", managerToken);
    assert.equal(managerGlobalReport.status, 200);
    assert.ok(Number(record(managerGlobalReport.body).totalSpent) >= 125);
  });

  test("lets accountants record worker and supplier payments without reducing their balance", async () => {
    const baselineReport = await request("/api/reports/accountant", accountantToken);
    assert.equal(baselineReport.status, 200);
    const baselineSpent = Number(record(baselineReport.body).totalSpent);

    const workerPayment = await request("/api/payments", accountantToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        amount: 31,
        projectId,
        affectsAccountBalance: false,
        notes: "دفعة من مصدر آخر",
      }),
    });
    assert.equal(workerPayment.status, 201);
    assert.equal(record(workerPayment.body).affectsAccountBalance, false);
    assert.equal(record(workerPayment.body).projectId, projectId);

    const supplierPayment = await request(`/api/suppliers/${supplierId}/payments`, accountantToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        amount: 19,
        affectsAccountBalance: false,
      }),
    });
    assert.equal(supplierPayment.status, 201);
    assert.equal(record(supplierPayment.body).affectsAccountBalance, false);

    const withoutDeduction = await request("/api/reports/accountant", accountantToken);
    const noDeductionReport = record(withoutDeduction.body);
    assert.equal(Number(noDeductionReport.totalSpent), baselineSpent);
    assert.ok(rows(noDeductionReport.payments).some((payment) =>
      payment.id === record(workerPayment.body).id && payment.affectsAccountBalance === false,
    ));
    assert.ok(rows(noDeductionReport.supplierPayments).some((payment) =>
      payment.id === record(supplierPayment.body).id && payment.affectsAccountBalance === false,
    ));
    const projectSummary = await request(`/api/projects/${projectId}/summary`, managerToken);
    assert.ok(rows(record(projectSummary.body).payments).some((payment) =>
      payment.id === record(workerPayment.body).id,
    ));

    const normalPayment = await request("/api/payments", accountantToken, {
      method: "POST",
      body: JSON.stringify({ date: "2026-11-27", amount: 13 }),
    });
    assert.equal(normalPayment.status, 201);
    assert.equal(record(normalPayment.body).affectsAccountBalance, true);
    const afterNormalPayment = await request("/api/reports/accountant", accountantToken);
    assert.equal(Number(record(afterNormalPayment.body).totalSpent), baselineSpent + 13);

    const correctedPayment = await request(`/api/payments/${record(normalPayment.body).id}`, accountantToken, {
      method: "PATCH",
      body: JSON.stringify({ affectsAccountBalance: false }),
    });
    assert.equal(correctedPayment.status, 200);
    assert.equal(record(correctedPayment.body).affectsAccountBalance, false);
    const afterCorrection = await request("/api/reports/accountant", accountantToken);
    assert.equal(Number(record(afterCorrection.body).totalSpent), baselineSpent);

    const managerCannotSkipDeduction = await request("/api/payments", managerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        amount: 5,
        affectsAccountBalance: false,
      }),
    });
    assert.equal(managerCannotSkipDeduction.status, 403);
  });
});
