import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { and, eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import {
  costInquiryMessagesTable,
  costInquiriesTable,
  costsTable,
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";

type JsonBody = Record<string, any> | any[];

let server: Server;
let baseUrl: string;
let managerId: number;
let ownerId: number;
let outsiderOwnerId: number;
let projectId: number;
let costId: number;
let managerToken: string;
let ownerToken: string;
let outsiderToken: string;

async function requestAs(token: string, path: string, init: RequestInit = {}): Promise<{
  status: number;
  body: JsonBody | null;
}> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) as JsonBody : null,
  };
}

describe("owner cost inquiry lifecycle", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `inquiry-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Inquiry manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [owner] = await db.insert(usersTable).values({
      username: `inquiry-owner-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Inquiry owner",
      role: "owner",
      active: true,
    }).returning({ id: usersTable.id });
    ownerId = owner!.id;

    const [outsider] = await db.insert(usersTable).values({
      username: `inquiry-outsider-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Outsider owner",
      role: "owner",
      active: true,
    }).returning({ id: usersTable.id });
    outsiderOwnerId = outsider!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Inquiry lifecycle ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;

    await db.insert(userProjectsTable).values({ userId: ownerId, projectId });
    const [cost] = await db.insert(costsTable).values({
      date: "2026-09-18",
      projectId,
      amount: "125",
      description: "Inquiry test cost",
      category: "materials",
      createdBy: managerId,
    }).returning({ id: costsTable.id });
    costId = cost!.id;

    managerToken = randomUUID();
    ownerToken = randomUUID();
    outsiderToken = randomUUID();
    await db.insert(sessionsTable).values([
      { token: managerToken, userId: managerId },
      { token: ownerToken, userId: ownerId },
      { token: outsiderToken, userId: outsiderOwnerId },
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
    const inquiryRows = await db
      .select({ id: costInquiriesTable.id })
      .from(costInquiriesTable)
      .where(eq(costInquiriesTable.projectId, projectId));
    if (inquiryRows.length > 0) {
      await db.delete(costInquiryMessagesTable).where(inArray(costInquiryMessagesTable.inquiryId, inquiryRows.map((row) => row.id)));
      await db.delete(costInquiriesTable).where(inArray(costInquiriesTable.id, inquiryRows.map((row) => row.id)));
    }
    await db.delete(costsTable).where(eq(costsTable.id, costId));
    await db.delete(logsTable).where(inArray(logsTable.userId, [managerId, ownerId, outsiderOwnerId]));
    await db.delete(userProjectsTable).where(eq(userProjectsTable.projectId, projectId));
    await db.delete(sessionsTable).where(inArray(sessionsTable.userId, [managerId, ownerId, outsiderOwnerId]));
    await db.delete(usersTable).where(inArray(usersTable.id, [managerId, ownerId, outsiderOwnerId]));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("enforces owner/project access, records audit events, and deletes the full thread", async () => {
    const created = await requestAs(ownerToken, `/api/projects/${projectId}/cost-inquiries`, {
      method: "POST",
      body: JSON.stringify({ costId, message: "أحتاج توضيحًا عن المصروف" }),
    });
    assert.equal(created.status, 201);
    const inquiryId = (created.body as any).id as number;

    const replied = await requestAs(managerToken, `/api/cost-inquiries/${inquiryId}/messages`, {
      method: "POST",
      body: JSON.stringify({ message: "تمت مراجعة المصروف." }),
    });
    assert.equal(replied.status, 201);
    assert.equal((replied.body as any).messages.length, 2);

    const outsiderDelete = await requestAs(outsiderToken, `/api/cost-inquiries/${inquiryId}`, {
      method: "DELETE",
    });
    assert.equal(outsiderDelete.status, 403);

    const managerDelete = await requestAs(managerToken, `/api/cost-inquiries/${inquiryId}`, {
      method: "DELETE",
    });
    assert.equal(managerDelete.status, 403);

    const ownerView = await requestAs(ownerToken, `/api/projects/${projectId}/cost-inquiries`);
    assert.equal(ownerView.status, 200);
    assert.equal((ownerView.body as any[]).length, 1);
    assert.equal((ownerView.body as any[])[0].messages.length, 2);
    assert.equal((ownerView.body as any[])[0].unreadCount, 1);
    assert.equal((ownerView.body as any[])[0].messages[1].readAt, null);

    const outsiderRead = await requestAs(outsiderToken, `/api/cost-inquiries/${inquiryId}/read`, {
      method: "POST",
    });
    assert.equal(outsiderRead.status, 403);

    const markedRead = await requestAs(ownerToken, `/api/cost-inquiries/${inquiryId}/read`, {
      method: "POST",
    });
    assert.equal(markedRead.status, 204);

    const ownerAfterRead = await requestAs(ownerToken, `/api/projects/${projectId}/cost-inquiries`);
    assert.equal((ownerAfterRead.body as any[])[0].unreadCount, 0);
    assert.notEqual((ownerAfterRead.body as any[])[0].messages[1].readAt, null);

    const logs = await requestAs(managerToken, `/api/logs?projectId=${projectId}`);
    assert.equal(logs.status, 200);
    const inquiryLogs = (logs.body as any[]).filter((log) => log.entityType === "cost_inquiry");
    assert.equal(inquiryLogs.some((log) => log.action === "create" && log.projectId === projectId), true);
    assert.equal(inquiryLogs.some((log) => log.action === "update" && log.projectId === projectId), true);

    const deleted = await requestAs(ownerToken, `/api/cost-inquiries/${inquiryId}`, {
      method: "DELETE",
    });
    assert.equal(deleted.status, 204);

    const ownerAfterDelete = await requestAs(ownerToken, `/api/projects/${projectId}/cost-inquiries`);
    assert.equal(ownerAfterDelete.status, 200);
    assert.deepEqual(ownerAfterDelete.body, []);

    const logsAfterDelete = await requestAs(managerToken, `/api/logs?projectId=${projectId}`);
    const deletedLog = (logsAfterDelete.body as any[]).find(
      (log) => log.entityType === "cost_inquiry" && log.action === "delete",
    );
    assert.equal(deletedLog?.projectId, projectId);
    assert.match(deletedLog?.description ?? "", /حذف استفسار/);
  });
});