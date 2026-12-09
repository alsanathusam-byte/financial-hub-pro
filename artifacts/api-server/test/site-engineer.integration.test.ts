import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import {
  costsTable,
  craftsmenTable,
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
let craftsmanId = 0;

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
      await db.delete(costsTable).where(eq(costsTable.projectId, projectId));
      await db.delete(logsTable).where(eq(logsTable.userId, managerId));
      await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
      await db.delete(usersTable).where(eq(usersTable.id, managerId));
    }
    if (craftsmanId) await db.delete(craftsmenTable).where(eq(craftsmenTable.id, craftsmanId));
    const ids = [projectId, otherProjectId].filter((id) => id > 0);
    if (ids.length) await db.delete(projectsTable).where(inArray(projectsTable.id, ids));
    await pool.end();
  });

  test("limits the engineer to assigned projects, calculates each measuring method, and posts to the craftsman account", async () => {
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

    // Legacy records (one unit/price per measurement) must still be readable in the new item shape.
    const [legacy] = await db.insert(siteMeasurementsTable).values({
      projectId,
      date: "2026-11-01",
      trade: "بلاط",
      title: "قياس قديم",
      unit: "m2",
      unitPrice: "5",
      rooms: [{ roomName: "غرفة قديمة", length: 4, width: 3, quantity: null, calculatedQuantity: 12 }],
      extras: [],
      totalQuantity: "12",
      extrasTotal: "0",
      total: "60",
      createdBy: engineerId,
    }).returning();

    const tiles = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        trade: "بلاط",
        title: "بلاط الطابق الأول",
        items: [
          // Floor without wall tiles: 4 × 3 × 1.5 = 18 m²
          { name: "غرفة النوم", method: "floor_skirting", length: 4, width: 3, unitPrice: 5 },
          // Bathroom floor + walls: 2×2 + 2×(2+2)×2.5 = 24 m²
          { name: "الحمام", method: "wet_room", length: 2, width: 2, height: 2.5, unitPrice: 5 },
        ],
        extras: [{ description: "نقل مواد", amount: 3 }],
        addToProjectCosts: false,
      }),
    });
    assert.equal(tiles.status, 201, JSON.stringify(tiles.body));
    const tilesBody = tiles.body as Record<string, any>;
    assert.deepEqual(tilesBody.items.map((item: any) => item.calculatedQuantity), [18, 24]);
    assert.deepEqual(tilesBody.items.map((item: any) => item.unitPrice), [0, 0]);
    assert.equal(tilesBody.itemsTotal, 0);
    assert.equal(tilesBody.total, 3);
    assert.equal(tilesBody.costId, null);

    const invalid = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        trade: "كسارة",
        title: "ناقص الارتفاع",
        items: [{ name: "غرفة", method: "room_walls", length: 4, width: 3, unitPrice: 2 }],
      }),
    });
    assert.equal(invalid.status, 400);

    const costBeforeLink = await request(`/api/costs?projectId=${projectId}`, engineerToken);
    assert.equal(costBeforeLink.status, 200);
    assert.equal((costBeforeLink.body as unknown[]).length, 0);

    const engineerPriceAttempt = await request(`/api/site-measurements/${tilesBody.id}/pricing`, engineerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [5, 5] }),
    });
    assert.equal(engineerPriceAttempt.status, 403);

    const tilePrices = await request(`/api/site-measurements/${tilesBody.id}/pricing`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [5, 5] }),
    });
    assert.equal(tilePrices.status, 200, JSON.stringify(tilePrices.body));
    const pricedTiles = tilePrices.body as Record<string, any>;
    assert.deepEqual(pricedTiles.items.map((item: any) => item.amount), [90, 120]);
    assert.equal(pricedTiles.total, 213);
    assert.notEqual(pricedTiles.costId, null);

    const duplicatePricing = await request(`/api/site-measurements/${tilesBody.id}/pricing`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [5, 5] }),
    });
    assert.equal(duplicatePricing.status, 409);

    const [craftsman] = await db.insert(craftsmenTable).values({
      name: `Test craftsman ${randomUUID()}`,
      category: "كسارة",
    }).returning();
    craftsmanId = craftsman!.id;

    const crushing = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-27",
        trade: "كسارة",
        title: "كسارة جدران",
        items: [
          // Walls by perimeter: 2×(4+3)×3 = 42, minus 2 m² door = 40 m²
          { name: "الصالة", method: "room_walls", length: 4, width: 3, height: 3, deduction: 2, unitPrice: 1 },
          // Facade: 5 × 3 = 15 m²
          { name: "الواجهة الخلفية", method: "facade", length: 5, height: 3, unitPrice: 1 },
          // Footings: 1 × 1 × 0.5 × 4 = 2 m³
          { name: "قواعد", method: "volume", length: 1, width: 1, height: 0.5, repeat: 4, unitPrice: 10 },
          { name: "عدد قواعد", method: "count", quantity: 3, unitPrice: 2 },
        ],
        craftsmanId,
        addToProjectCosts: true,
      }),
    });
    assert.equal(crushing.status, 201, JSON.stringify(crushing.body));
    const crushingBody = crushing.body as Record<string, any>;
    assert.deepEqual(crushingBody.items.map((item: any) => item.calculatedQuantity), [40, 15, 2, 3]);
    assert.deepEqual(crushingBody.items.map((item: any) => item.unit), ["m2", "m2", "m3", "piece"]);
    assert.deepEqual(crushingBody.items.map((item: any) => item.unitPrice), [0, 0, 0, 0]);
    assert.equal(crushingBody.total, 0);
    assert.equal(crushingBody.craftsmanName, craftsman!.name);
    assert.equal(crushingBody.costId, null);

    const wrongPriceCount = await request(`/api/site-measurements/${crushingBody.id}/pricing`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [1] }),
    });
    assert.equal(wrongPriceCount.status, 400);

    const crushingPrices = await request(`/api/site-measurements/${crushingBody.id}/pricing`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [1, 1, 10, 2] }),
    });
    assert.equal(crushingPrices.status, 200, JSON.stringify(crushingPrices.body));
    const pricedCrushing = crushingPrices.body as Record<string, any>;
    assert.deepEqual(pricedCrushing.items.map((item: any) => item.amount), [40, 15, 20, 6]);
    assert.equal(pricedCrushing.total, 81);
    assert.notEqual(pricedCrushing.costId, null);

    const lockedEdit = await request(`/api/site-measurements/${crushingBody.id}`, engineerToken, {
      method: "DELETE",
    });
    assert.equal(lockedEdit.status, 409);

    const costs = await request(`/api/costs?projectId=${projectId}`, managerToken);
    assert.equal(costs.status, 200);
    const costRows = costs.body as Array<Record<string, any>>;
    assert.equal(costRows.length, 2);
    const crushingCost = costRows.find((cost) => cost.transferSourceId === crushingBody.id)!;
    assert.equal(crushingCost.amount, 81);
    assert.equal(crushingCost.craftsmanId, craftsmanId);
    assert.equal(crushingCost.category, "other_craftsman");
    const projectSummary = await request(`/api/projects/${projectId}/summary`, managerToken);
    assert.equal(projectSummary.status, 200);
    const summaryCosts = (projectSummary.body as Record<string, any>).costs as Array<Record<string, any>>;
    assert.ok(summaryCosts.some((cost) => cost.id === crushingCost.id && cost.amount === 81));

    const craftsmanReport = await request(`/api/reports/craftsman/${craftsmanId}`, managerToken);
    assert.equal(craftsmanReport.status, 200);
    assert.equal((craftsmanReport.body as Record<string, any>).totalEarned, 81);

    const managerMeasurements = await request(`/api/projects/${projectId}/site-measurements`, managerToken);
    assert.equal(managerMeasurements.status, 200);
    const managerRows = managerMeasurements.body as Array<Record<string, any>>;
    assert.equal(managerRows.length, 3);
    const legacyRow = managerRows.find((row) => row.id === legacy!.id)!;
    assert.equal(legacyRow.items[0].method, "area");
    assert.equal(legacyRow.items[0].amount, 60);
    assert.equal(legacyRow.total, 60);
  });
});
