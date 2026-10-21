import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import app from "../src/app.ts";
import {
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";

let server: Server;
let baseUrl: string;
let managerToken: string;
let supervisorToken: string;
let managerId = 0;
let supervisorId = 0;
let projectId = 0;

async function request(token: string, path: string, init: RequestInit = {}) {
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

describe("project archival", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `archive-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Archive manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [supervisor] = await db.insert(usersTable).values({
      username: `archive-supervisor-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Archive supervisor",
      role: "formwork_supervisor",
      active: true,
    }).returning({ id: usersTable.id });
    supervisorId = supervisor!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Archive test ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;
    await db.insert(userProjectsTable).values({ userId: supervisorId, projectId });

    managerToken = randomUUID();
    supervisorToken = randomUUID();
    await db.insert(sessionsTable).values([
      { token: managerToken, userId: managerId },
      { token: supervisorToken, userId: supervisorId },
    ]);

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
    await db.delete(logsTable).where(eq(logsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, supervisorId));
    await db.delete(userProjectsTable).where(eq(userProjectsTable.projectId, projectId));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await db.delete(usersTable).where(eq(usersTable.id, supervisorId));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("hides archived projects from work lists and lets the manager restore them", async () => {
    const archived = await request(managerToken, `/api/projects/${projectId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "archived" }),
    });
    assert.equal(archived.status, 200);
    assert(!Array.isArray(archived.body));
    assert.equal(archived.body.status, "archived");

    const managerList = await request(managerToken, "/api/projects");
    assert.equal(managerList.status, 200);
    assert(Array.isArray(managerList.body));
    assert(managerList.body.some((project) => project.id === projectId));

    const supervisorList = await request(supervisorToken, "/api/projects");
    assert.equal(supervisorList.status, 200);
    assert(Array.isArray(supervisorList.body));
    assert(!supervisorList.body.some((project) => project.id === projectId));

    const restored = await request(managerToken, `/api/projects/${projectId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "active" }),
    });
    assert.equal(restored.status, 200);

    const restoredSupervisorList = await request(supervisorToken, "/api/projects");
    assert(Array.isArray(restoredSupervisorList.body));
    assert(restoredSupervisorList.body.some((project) => project.id === projectId));
  });
});
