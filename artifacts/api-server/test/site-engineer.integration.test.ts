import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import {
  costsTable,
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  siteMeasurementsTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";

let server: Server;
let baseUrl: string;
let managerToken: string;
let engineerToken: string;
let managerId = 0;
let engineerId = 0;
let projectId = 0;
let otherProjectId = 0;

async function request(path: string, token: string, init: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  let body: Record<string, any> | any[];
  try {
    body = await response.json() as Record<string, any> | any[];
  } catch {
    body = {};
  }
  return { status: response.status, body };
}

describe("site engineer role and measurements", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `site-manager-${randomUUID()}`,
      passwordHash: "test-hash",
      name: "Site test manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Site test project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;
    const [otherProject] = await db.insert(projectsTable).values({
      name: `Unassigned test project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    otherProjectId = otherProject!.id;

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
    if (engineerId) {
      await db.delete(siteMeasurementsTable).where(eq(siteMeasurementsTable.createdBy, engineerId));
      await db.delete(costsTable).where(eq(costsTable.createdBy, engineerId));
      await db.delete(logsTable).where(eq(logsTable.userId, engineerId));
      await db.delete(sessionsTable).where(eq(sessionsTable.userId, engineerId));
      await db.delete(userProjectsTable).where(eq(userProjectsTable.userId, engineerId));
      await db.delete(usersTable).where(eq(usersTable.id, engineerId));
    }
    if (managerId) {
      await db.delete(logsTable).where(eq(logsTable.userId, managerId));
      await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
      await db.delete(usersTable).where(eq(usersTable.id, managerId));
    }
    const ids = [projectId, otherProjectId].filter((id) => id > 0);
    if (ids.length) await db.delete(projectsTable).where(inArray(projectsTable.id, ids));
    await pool.end();
  });

  test("limits the engineer to manager-assigned projects and calculates room totals", async () => {
    const missingAssignment = await request("/api/users", managerToken, {
      method: "POST",
      body: JSON.stringify({
        username: `site-engineer-no-project-${randomUUID()}`,
        password: "secure-pass",
        name: "No project engineer",
        role: "site_engineer",
      }),
    });
    assert.equal(missingAssignment.status, 400);

    const createdUser = await request("/api/users", managerToken, {
      method: "POST",
      body: JSON.stringify({
        username: `site-engineer-${randomUUID()}`,
        password: "secure-pass",
        name: "Assigned site engineer",
        role: "site_engineer",
        projectIds: [projectId],
      }),
    });
    assert.equal(createdUser.status, 201);
    assert.equal((createdUser.body as Record<string, any>).role, "site_engineer");
    engineerId = (createdUser.body as Record<string, any>).id;
    engineerToken = randomUUID();
    await db.insert(sessionsTable).values({ token: engineerToken, userId: engineerId });

    const visibleProjects = await request("/api/projects", engineerToken);
    assert.equal(visibleProjects.status, 200);
    assert.deepEqual((visibleProjects.body as Array<Record<string, any>>).map((project) => project.id), [projectId]);

    const blockedProject = await request(`/api/projects/${otherProjectId}/site-measurements`, engineerToken);
    assert.equal(blockedProject.status, 403);

    const measurement = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        trade: "بلاط",
        title: "بلاط أرضيات الدور الأول",
        unit: "m2",
        unitPrice: 5,
        rooms: [
          { roomName: "غرفة النوم", length: 4, width: 3 },
          { roomName: "الصالة", length: 5, width: 2 },
        ],
        extras: [{ description: "نقل مواد", amount: 3 }],
        addToProjectCosts: false,
      }),
    });
    assert.equal(measurement.status, 201);
    assert.equal((measurement.body as Record<string, any>).totalQuantity, 22);
    assert.equal((measurement.body as Record<string, any>).total, 113);
    assert.equal((measurement.body as Record<string, any>).costId, null);

    const costBeforeLink = await request(`/api/costs?projectId=${projectId}`, engineerToken);
    assert.equal(costBeforeLink.status, 200);
    assert.equal((costBeforeLink.body as unknown[]).length, 0);

    const linkedMeasurement = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        trade: "تكسير",
        title: "تكسير جدار داخلي",
        unit: "m2",
        unitPrice: 2,
        rooms: [{ roomName: "المطبخ", length: 3, width: 2 }],
        addToProjectCosts: true,
      }),
    });
    assert.equal(linkedMeasurement.status, 201);
    assert.notEqual((linkedMeasurement.body as Record<string, any>).costId, null);

    const costs = await request(`/api/costs?projectId=${projectId}`, engineerToken);
    assert.equal(costs.status, 200);
    assert.equal((costs.body as Array<Record<string, any>>).length, 1);
    assert.equal((costs.body as Array<Record<string, any>>)[0]!.amount, 12);

    const managerMeasurements = await request(`/api/projects/${projectId}/site-measurements`, managerToken);
    assert.equal(managerMeasurements.status, 200);
    assert.equal((managerMeasurements.body as unknown[]).length, 2);

    const managerCosts = await request(`/api/costs?projectId=${projectId}`, managerToken);
    assert.equal(managerCosts.status, 200);
    assert.equal((managerCosts.body as unknown[]).length, 1);
  });
});
