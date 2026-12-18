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
  suppliersTable,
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
let supplierId = 0;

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
    if (supplierId) await db.delete(suppliersTable).where(eq(suppliersTable.id, supplierId));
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

    const bone = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-28",
        trade: "عظم",
        title: "عظم الطابق الأرضي",
        craftsmanId,
        items: [
          { name: "مساحة البناء شامل بيت الدرج", method: "area", length: 10, width: 10, unitPrice: 0 },
          { name: "مساحة بيت الدرج المكررة", method: "area", length: 4, width: 3, unitPrice: 0 },
          { name: "الترس المكشوف", method: "bone_terrace", length: 6, width: 3, unitPrice: 0 },
          { name: "درجات المدخل", method: "stair_steps", quantity: 12, length: 0.3, unitPrice: 0 },
        ],
      }),
    });
    assert.equal(bone.status, 201, JSON.stringify(bone.body));
    const boneBody = bone.body as Record<string, any>;
    assert.deepEqual(boneBody.items.map((item: any) => item.calculatedQuantity), [100, 12, 12, 3.6]);
    assert.deepEqual(boneBody.items.map((item: any) => item.unit), ["m2", "m2", "m2", "linear_meter"]);

    const pricedBone = await request(`/api/site-measurements/${boneBody.id}/pricing`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [10, 10, 5, 2] }),
    });
    assert.equal(pricedBone.status, 200, JSON.stringify(pricedBone.body));
    const pricedBoneBody = pricedBone.body as Record<string, any>;
    assert.equal(pricedBoneBody.total, 1187.2);
    const boneCostBeforeEdit = (await request(`/api/costs?projectId=${projectId}`, managerToken)).body as Array<Record<string, any>>;
    const linkedBoneCost = boneCostBeforeEdit.find((cost) => cost.transferSourceId === boneBody.id)!;
    assert.equal(linkedBoneCost.amount, 1187.2);

    const managerEditedBone = await request(`/api/site-measurements/${boneBody.id}/manager`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-11-29",
        trade: "عظم",
        title: "عظم الطابق الأرضي المعدل",
        craftsmanId,
        items: [
          { name: "مساحة البناء شامل بيت الدرج", method: "area", length: 11, width: 10, unitPrice: 10 },
          { name: "مساحة بيت الدرج المكررة", method: "area", length: 4, width: 3, unitPrice: 10 },
          { name: "الترس المكشوف", method: "bone_terrace", length: 6, width: 3, unitPrice: 5 },
          { name: "درجات المدخل", method: "stair_steps", quantity: 12, length: 0.3, unitPrice: 2 },
        ],
      }),
    });
    assert.equal(managerEditedBone.status, 200, JSON.stringify(managerEditedBone.body));
    const editedBoneBody = managerEditedBone.body as Record<string, any>;
    assert.equal(editedBoneBody.total, 1287.2);
    assert.equal(editedBoneBody.items[0].calculatedQuantity, 110);
    const boneCostAfterEdit = (await request(`/api/costs?projectId=${projectId}`, managerToken)).body as Array<Record<string, any>>;
    const updatedBoneCost = boneCostAfterEdit.find((cost) => cost.id === linkedBoneCost.id)!;
    assert.equal(updatedBoneCost.amount, 1287.2);
    assert.equal(updatedBoneCost.date, "2026-11-29");
    assert.equal(updatedBoneCost.description, "كيل عظم — عظم الطابق الأرضي المعدل");

    const engineerCannotEditPostedMeasurement = await request(`/api/site-measurements/${boneBody.id}/manager`, engineerToken, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-11-29",
        trade: "عظم",
        title: "محاولة تعديل",
        items: [{ name: "مساحة", method: "area", length: 1, width: 1, unitPrice: 10 }],
      }),
    });
    assert.equal(engineerCannotEditPostedMeasurement.status, 403);

    const noSilentPriceInheritance = await request(`/api/site-measurements/${boneBody.id}/manager`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-11-29",
        trade: "عظم",
        title: "سعر ناقص",
        items: [
          { name: "مساحة", method: "area", length: 10, width: 10, unitPrice: 10 },
          { name: "بند جديد بلا سعر", method: "area", length: 2, width: 2, unitPrice: 0 },
        ],
      }),
    });
    assert.equal(noSilentPriceInheritance.status, 400);
    const unchangedCostRows = (await request(`/api/costs?projectId=${projectId}`, managerToken)).body as Array<Record<string, any>>;
    assert.equal(unchangedCostRows.find((cost) => cost.id === linkedBoneCost.id)?.amount, 1287.2);

    const craftsmanAfterEdit = await request(`/api/reports/craftsman/${craftsmanId}`, managerToken);
    assert.equal(craftsmanAfterEdit.status, 200);
    assert.equal((craftsmanAfterEdit.body as Record<string, any>).totalEarned, 1368.2);

    const pendingMeasurement = await request(`/api/projects/${projectId}/site-measurements`, engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-11-30",
        trade: "بلاط",
        title: "بلاط غرفة قبل التسعير",
        items: [{ name: "غرفة النوم", method: "floor_skirting", length: 3, width: 4, unitPrice: 0 }],
      }),
    });
    assert.equal(pendingMeasurement.status, 201, JSON.stringify(pendingMeasurement.body));
    const pendingBody = pendingMeasurement.body as Record<string, any>;
    const managerEditedPending = await request(`/api/site-measurements/${pendingBody.id}/manager`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-11-30",
        trade: "بلاط",
        title: "بلاط غرفة قبل التسعير",
        craftsmanId,
        items: [{ name: "غرفة النوم", method: "floor_skirting", length: 4, width: 4, unitPrice: 0 }],
      }),
    });
    assert.equal(managerEditedPending.status, 200, JSON.stringify(managerEditedPending.body));
    const updatedPendingBody = managerEditedPending.body as Record<string, any>;
    assert.equal(updatedPendingBody.items[0].calculatedQuantity, 24);
    assert.equal(updatedPendingBody.items[0].unitPrice, 0);
    assert.equal(updatedPendingBody.costId, null);
    assert.equal(updatedPendingBody.craftsmanId, craftsmanId);

    const pricedPending = await request(`/api/site-measurements/${pendingBody.id}/pricing`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ unitPrices: [2] }),
    });
    assert.equal(pricedPending.status, 200, JSON.stringify(pricedPending.body));
    const pricedPendingBody = pricedPending.body as Record<string, any>;
    assert.equal(pricedPendingBody.craftsmanId, craftsmanId);
    assert.equal(pricedPendingBody.total, 48);
    const craftsmanReportWithMeasurement = await request(`/api/reports/craftsman/${craftsmanId}`, managerToken);
    assert.equal(craftsmanReportWithMeasurement.status, 200);
    const reportWithMeasurement = craftsmanReportWithMeasurement.body as Record<string, any>;
    assert.ok(reportWithMeasurement.costs.some((cost: Record<string, any>) => cost.id === pricedPendingBody.costId));
    assert.ok(reportWithMeasurement.totalEarned >= 48);
    const costsAfterPendingPricing = (await request(`/api/costs?projectId=${projectId}`, managerToken)).body as Array<Record<string, any>>;
    const pendingCraftsmanCost = costsAfterPendingPricing.find((cost) => cost.id === pricedPendingBody.costId);
    assert.equal(pendingCraftsmanCost?.craftsmanId, craftsmanId);
    assert.equal(pendingCraftsmanCost?.category, "other_craftsman");

    const removeCraftsman = await request(`/api/site-measurements/${pendingBody.id}/manager`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({
        date: "2026-11-30",
        trade: "بلاط",
        title: "بلاط غرفة قبل التسعير",
        craftsmanId: null,
        items: [{ name: "غرفة النوم", method: "floor_skirting", length: 4, width: 4, unitPrice: 2 }],
      }),
    });
    assert.equal(removeCraftsman.status, 200, JSON.stringify(removeCraftsman.body));
    assert.equal((removeCraftsman.body as Record<string, any>).craftsmanId, null);
    const costsAfterRemoval = (await request(`/api/costs?projectId=${projectId}`, managerToken)).body as Array<Record<string, any>>;
    const detachedCost = costsAfterRemoval.find((cost) => cost.id === pricedPendingBody.costId);
    assert.equal(detachedCost?.craftsmanId, null);
    assert.equal(detachedCost?.category, "other");
    const craftsmanReportAfterRemoval = await request(`/api/reports/craftsman/${craftsmanId}`, managerToken);
    assert.equal(craftsmanReportAfterRemoval.status, 200);
    assert.ok(!(craftsmanReportAfterRemoval.body as Record<string, any>).costs.some(
      (cost: Record<string, any>) => cost.id === pricedPendingBody.costId,
    ));

    const managerWage = await request("/api/costs", managerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-12-01",
        projectId,
        amount: 35,
        description: "أجرة قصارة",
        category: "other_craftsman",
        craftsmanId,
      }),
    });
    assert.equal(managerWage.status, 201, JSON.stringify(managerWage.body));
    const managerWageBody = managerWage.body as Record<string, any>;
    assert.equal(managerWageBody.craftsmanId, craftsmanId);
    const craftsmanReportWithManagerWage = await request(`/api/reports/craftsman/${craftsmanId}`, managerToken);
    assert.equal(craftsmanReportWithManagerWage.status, 200);
    const reportWithManagerWage = craftsmanReportWithManagerWage.body as Record<string, any>;
    assert.ok(reportWithManagerWage.costs.some((cost: Record<string, any>) => cost.id === managerWageBody.id));

    const totalBeforeLegacyCost = reportWithManagerWage.totalEarned as number;
    const [legacyCraftsmanCost] = await db.insert(costsTable).values({
      date: "2026-12-02",
      projectId,
      amount: "42",
      description: `${craftsman!.name} — أجرة صنايعي سابقة`,
      category: "other_craftsman",
      craftsmanId: null,
      createdBy: managerId,
    }).returning();
    const craftsmanReportWithLegacyCost = await request(`/api/reports/craftsman/${craftsmanId}`, managerToken);
    assert.equal(craftsmanReportWithLegacyCost.status, 200);
    const legacyReport = craftsmanReportWithLegacyCost.body as Record<string, any>;
    const legacyCostInReport = legacyReport.costs.find((cost: Record<string, any>) => cost.id === legacyCraftsmanCost!.id);
    assert.equal(legacyCostInReport?.craftsmanId, craftsmanId);
    assert.equal(legacyCostInReport?.craftsmanName, craftsman!.name);
    assert.equal(legacyReport.totalEarned, totalBeforeLegacyCost + 42);
  });

  test("lets an assigned engineer choose a supplier and save quantity-priced project costs", async () => {
    const [supplier] = await db.insert(suppliersTable).values({
      name: `Engineer supplier ${randomUUID()}`,
      active: true,
    }).returning();
    supplierId = supplier!.id;

    const supplierOptions = await request("/api/supplier-options", engineerToken);
    assert.equal(supplierOptions.status, 200);
    const options = supplierOptions.body as Array<Record<string, any>>;
    const selectedOption = options.find((option) => option.id === supplierId);
    assert.deepEqual(selectedOption, {
      id: supplierId,
      name: supplier!.name,
      phone: null,
      active: true,
    });
    assert.equal("balance" in (selectedOption ?? {}), false);

    const costResponse = await request("/api/costs", engineerToken, {
      method: "POST",
      body: JSON.stringify({
        date: "2026-12-18",
        projectId,
        amount: 25,
        description: "مواد تثبيت",
        category: "materials",
        supplierId,
        items: [{
          itemName: "مواد تثبيت",
          quantity: 5,
          unitPrice: 5,
          totalPrice: 25,
        }],
      }),
    });
    assert.equal(costResponse.status, 201, JSON.stringify(costResponse.body));
    const cost = costResponse.body as Record<string, any>;
    assert.equal(cost.amount, 25);
    assert.equal(cost.supplierId, supplierId);
    assert.equal(cost.supplierName, supplier!.name);
    assert.equal(cost.items[0].quantity, 5);
    assert.equal(cost.items[0].unitPrice, 5);
    assert.equal(cost.items[0].totalPrice, 25);
  });
});
