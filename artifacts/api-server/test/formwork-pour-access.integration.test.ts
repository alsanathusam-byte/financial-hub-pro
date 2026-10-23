import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import app from "../src/app.ts";
import {
  db,
  costsTable,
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
let userId = 0;
let projectId = 0;
let entryId = 0;

async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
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

    const [project] = await db.insert(projectsTable).values({
      name: `Formwork pour access ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;
    await db.insert(userProjectsTable).values({ userId, projectId });

    token = randomUUID();
    await db.insert(sessionsTable).values({ token, userId });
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
    if (entryId) await db.delete(pourEntriesTable).where(eq(pourEntriesTable.id, entryId));
    await db.delete(logsTable).where(eq(logsTable.userId, userId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, userId));
    await db.delete(userProjectsTable).where(eq(userProjectsTable.userId, userId));
    await db.delete(usersTable).where(eq(usersTable.id, userId));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("can submit and view a pour cost without worker details", async () => {
    const assignedProjects = await request("/api/projects");
    assert.equal(assignedProjects.status, 200);
    assert(Array.isArray(assignedProjects.body));
    assert(assignedProjects.body.some((project) => project.id === projectId));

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
    const edited = await request(`/api/pour-entries/${entryId}`, {
      method: "PATCH",
      body: JSON.stringify({ description: "صب سقف الدور الأول - مراجعة" }),
    });
    assert.equal(edited.status, 200);

    const listed = await request("/api/pour-entries");
    assert.equal(listed.status, 200);
    assert(Array.isArray(listed.body));
    assert(listed.body.some((entry) => entry.id === entryId && entry.description === "صب سقف الدور الأول - مراجعة"));

    const report = await request("/api/reports/supervisor");
    assert.equal(report.status, 200);
    assert(!Array.isArray(report.body));
    assert(report.body.pourEntries.some((entry: { id: number }) => entry.id === entryId));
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
