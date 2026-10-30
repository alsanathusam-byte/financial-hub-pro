import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import {
  db,
  costsTable,
  craftsmenTable,
  formworkEntriesTable,
  logsTable,
  pool,
  pourEntriesTable,
  projectsTable,
  sessionsTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";

let server: Server;
let baseUrl: string;
let token: string;
let pourToken: string;
let userId = 0;
let pourUserId = 0;
let projectId = 0;
let secondProjectId = 0;
let entryId = 0;
let secondEntryId = 0;
let thirdEntryId = 0;
let formworkEntryId = 0;
let craftsmanId = 0;

async function request(path: string, init: RequestInit = {}, authToken = token) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${authToken}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  return { status: response.status, body: await response.json() as Record<string, any> | any[] };
}

describe("formwork supervisor pour access", () => {
  before(async () => {
    const [user] = await db.insert(usersTable).values({
      username: `formwork-pour-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Formwork with pour access",
      role: "formwork_supervisor",
      active: true,
    }).returning({ id: usersTable.id });
    userId = user!.id;

    const [pourUser] = await db.insert(usersTable).values({
      username: `pour-supervisor-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Pour supervisor sharing access",
      role: "pour_supervisor",
      active: true,
    }).returning({ id: usersTable.id });
    pourUserId = pourUser!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Formwork pour access ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;
    const [secondProject] = await db.insert(projectsTable).values({
      name: `Second shared pour project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    secondProjectId = secondProject!.id;
    await db.insert(userProjectsTable).values([
      { userId, projectId },
      { userId, projectId: secondProjectId },
      { userId: pourUserId, projectId },
      { userId: pourUserId, projectId: secondProjectId },
    ]);

    const [craftsman] = await db.insert(craftsmenTable).values({
      name: `Formwork worker ${randomUUID()}`,
      category: "formwork_worker",
      active: true,
    }).returning({ id: craftsmenTable.id });
    craftsmanId = craftsman!.id;

    token = randomUUID();
    await db.insert(sessionsTable).values({ token, userId });
    pourToken = randomUUID();
    await db.insert(sessionsTable).values({ token: pourToken, userId: pourUserId });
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
    const pourEntryIds = [entryId, secondEntryId, thirdEntryId].filter((id) => id > 0);
    if (pourEntryIds.length) await db.delete(pourEntriesTable).where(inArray(pourEntriesTable.id, pourEntryIds));
    if (formworkEntryId) {
      await db.delete(formworkEntriesTable).where(eq(formworkEntriesTable.id, formworkEntryId));
    }
    if (craftsmanId) await db.delete(craftsmenTable).where(eq(craftsmenTable.id, craftsmanId));
    const userIds = [userId, pourUserId].filter((id) => id > 0);
    if (userIds.length) {
      await db.delete(logsTable).where(inArray(logsTable.userId, userIds));
      await db.delete(sessionsTable).where(inArray(sessionsTable.userId, userIds));
      await db.delete(userProjectsTable).where(inArray(userProjectsTable.userId, userIds));
      await db.delete(usersTable).where(inArray(usersTable.id, userIds));
    }
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    if (secondProjectId) await db.delete(projectsTable).where(eq(projectsTable.id, secondProjectId));
    await pool.end();
  });

  test("shares pour entries and reports across roles while keeping formwork entries separate", async () => {
    const assignedProjects = await request("/api/projects");
    assert.equal(assignedProjects.status, 200);
    assert(Array.isArray(assignedProjects.body));
    assert(assignedProjects.body.some((project) => project.id === projectId));
    assert(assignedProjects.body.some((project) => project.id === secondProjectId));

    const formworkRecord = await request("/api/formwork-entries", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-10-20",
        projectId,
        craftsmanId,
        days: 1,
        dailyWage: 8,
        notes: "Separate formwork diary",
        status: "submitted",
      }),
    });
    assert.equal(formworkRecord.status, 201);
    assert(!Array.isArray(formworkRecord.body));
    formworkEntryId = formworkRecord.body.id;

    const created = await request("/api/pour-entries", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-10-20",
        projectId,
        numDays: 1,
        numWorkers: 0,
        cost: 42.5,
        description: "صب سقف الدور الأول",
        status: "submitted",
      }),
    });
    assert.equal(created.status, 201);
    assert(!Array.isArray(created.body));
    entryId = created.body.id;
    assert.equal(created.body.cost, 42.5);
    assert.deepEqual(created.body.workers, []);

    const createdByPourSupervisor = await request("/api/pour-entries", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-10-20",
        projectId,
        numDays: 1,
        numWorkers: 0,
        cost: 22.5,
        description: "Pour supervisor shared entry",
        status: "submitted",
      }),
    }, pourToken);
    assert.equal(createdByPourSupervisor.status, 201);
    assert(!Array.isArray(createdByPourSupervisor.body));
    secondEntryId = createdByPourSupervisor.body.id;
    const pourOwnerEdit = await request(`/api/pour-entries/${secondEntryId}`, {
      method: "PATCH",
      body: JSON.stringify({ description: "Pour supervisor entry - edited" }),
    }, pourToken);
    assert.equal(pourOwnerEdit.status, 200);
    const otherRoleEdit = await request(`/api/pour-entries/${secondEntryId}`, {
      method: "PATCH",
      body: JSON.stringify({ description: "Unauthorized edit" }),
    });
    assert.equal(otherRoleEdit.status, 403);

    const secondProjectPour = await request("/api/pour-entries", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-10-21",
        projectId: secondProjectId,
        numDays: 1,
        numWorkers: 0,
        cost: 31.5,
        description: "Second project shared pour entry",
        status: "submitted",
      }),
    }, pourToken);
    assert.equal(secondProjectPour.status, 201);
    assert(!Array.isArray(secondProjectPour.body));
    thirdEntryId = secondProjectPour.body.id;

    const edited = await request(`/api/pour-entries/${entryId}`, {
      method: "PATCH",
      body: JSON.stringify({ description: "صب سقف الدور الأول - مراجعة" }),
    });
    assert.equal(edited.status, 200);

    for (const roleToken of [token, pourToken]) {
      const listed = await request("/api/pour-entries", {}, roleToken);
      assert.equal(listed.status, 200);
      assert(Array.isArray(listed.body));
      assert(listed.body.some((entry) => entry.id === entryId && entry.description === "صب سقف الدور الأول - مراجعة"));
      assert(listed.body.some((entry) =>
        entry.id === secondEntryId && entry.description === "Pour supervisor entry - edited"));
      assert(listed.body.some((entry) => entry.id === thirdEntryId));
      assert(!listed.body.some((entry) => entry.description === "Separate formwork diary"));

      const report = await request("/api/reports/supervisor", {}, roleToken);
      assert.equal(report.status, 200);
      assert(!Array.isArray(report.body));
      assert.deepEqual(
        report.body.pourEntries.map((entry: { id: number }) => entry.id).sort((a: number, b: number) => a - b),
        [entryId, secondEntryId, thirdEntryId].sort((a, b) => a - b),
      );
      assert(!report.body.pourEntries.some((entry: { description: string }) => entry.description === "Separate formwork diary"));

      const filteredReport = await request(
        `/api/reports/supervisor?projectId=${projectId}&from=2026-10-20&to=2026-10-20`,
        {},
        roleToken,
      );
      assert.equal(filteredReport.status, 200);
      assert(!Array.isArray(filteredReport.body));
      assert.deepEqual(
        filteredReport.body.pourEntries.map((entry: { id: number }) => entry.id).sort((a: number, b: number) => a - b),
        [entryId, secondEntryId].sort((a, b) => a - b),
      );
      assert.equal(filteredReport.body.totalEntries, roleToken === token ? 73 : 65);

    }

    const formworkOnly = await request("/api/reports/supervisor?workType=formwork", {}, token);
    assert.equal(formworkOnly.status, 200);
    assert.deepEqual(formworkOnly.body.formworkEntries.map((entry: { id: number }) => entry.id), [formworkEntryId]);
    assert.equal(formworkOnly.body.pourEntries.length, 0);
    assert.equal(formworkOnly.body.totalEntries, 8);

    const pourOnly = await request("/api/reports/supervisor?workType=pour", {}, token);
    assert.equal(pourOnly.status, 200);
    assert.equal(pourOnly.body.formworkEntries.length, 0);
    assert.deepEqual(
      pourOnly.body.pourEntries.map((entry: { id: number }) => entry.id).sort((a: number, b: number) => a - b),
      [entryId, secondEntryId, thirdEntryId].sort((a, b) => a - b),
    );
    assert.equal(pourOnly.body.totalEntries, 96.5);
    assert.equal(pourOnly.body.totalCosts, 0);
    assert.equal(pourOnly.body.costs.length, 0);

    const invalidWorkType = await request("/api/reports/supervisor?workType=other", {}, token);
    assert.equal(invalidWorkType.status, 400);

    const pourCannotReadFormwork = await request("/api/formwork-entries", {}, pourToken);
    assert.equal(pourCannotReadFormwork.status, 403);

    const formworkList = await request("/api/formwork-entries");
    assert.equal(formworkList.status, 200);
    assert(Array.isArray(formworkList.body));
    assert(formworkList.body.some((entry: { id: number; notes: string }) =>
      entry.id === formworkEntryId && entry.notes === "Separate formwork diary"));

    const secondProjectDateReport = await request(
      `/api/reports/supervisor?projectId=${secondProjectId}&from=2026-10-21&to=2026-10-21`,
      {},
      pourToken,
    );
    assert.equal(secondProjectDateReport.status, 200);
    assert(!Array.isArray(secondProjectDateReport.body));
    assert.deepEqual(secondProjectDateReport.body.pourEntries.map((entry: { id: number }) => entry.id), [thirdEntryId]);
    assert.equal(secondProjectDateReport.body.totalEntries, 31.5);
  });

  test("blocks unassigned projects without modifying saved entries", async () => {
    await db.delete(userProjectsTable).where(eq(userProjectsTable.userId, userId));
    try {
      const listed = await request("/api/pour-entries");
      assert.equal(listed.status, 200);
      assert(Array.isArray(listed.body));
      assert(!listed.body.some((entry) => entry.id === entryId));
      const created = await request("/api/pour-entries", {
        method: "POST",
        body: JSON.stringify({ date: "2026-10-20", projectId, numDays: 1, numWorkers: 0,
          cost: 10, description: "unauthorized", status: "submitted" }),
      });
      assert.equal(created.status, 403);
      assert.equal((await request(`/api/pour-entries/${entryId}`, { method: "DELETE" })).status, 403);
      const [saved] = await db.select().from(pourEntriesTable).where(eq(pourEntriesTable.id, entryId));
      assert(saved);
    } finally {
      await db.insert(userProjectsTable).values({ userId, projectId });
    }
  });

  test("day deletion preserves unrelated invoices created on the same date", async () => {
    const [cost] = await db.insert(costsTable).values({
      date: "2026-10-21", projectId, createdBy: userId,
      amount: "17.5", description: "preserve unrelated invoice", category: "invoice",
    }).returning();
    try {
      const result = await request("/api/formwork-entries/by-date/2026-10-21", { method: "DELETE" });
      assert.equal(result.status, 200);
      const [saved] = await db.select().from(costsTable).where(eq(costsTable.id, cost!.id));
      assert(saved);
      assert.equal(Number(saved.amount), 17.5);
    } finally {
      await db.delete(costsTable).where(eq(costsTable.id, cost!.id));
    }
  });
});
